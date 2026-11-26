// Типы формата BalanceLog v1 + нормализация входных логов (см. _utils/BalanceBot/SPEC.md).
// normalizeSession() принимает и v1, и legacy-лог HEXSTORM AutoBot (levels[] вместо runs[]).
// Неизвестные поля не теряются: у всех структур открытая индексная сигнатура.
//
// Карта legacy-маппинга (HEXSTORM AutoBot -> BalanceLog v1):
//   level                             -> unit (+ unit_label "L<level>")
//   result (victory|defeat)           -> outcome
//   strategy                          -> policy;  meta.strategy -> meta.policy
//   session_time_ms                   -> duration_ms, metrics.duration_sec
//   enemies_killed                    -> metrics.kills
//   tears.from_buildings              -> metrics.income_from_buildings, breakdowns.income_by_source.buildings
//   tears.from_enemies                -> metrics.income_from_enemies,   breakdowns.income_by_source.enemies
//   tears.total                       -> metrics.income_total
//   tears.from_enemies_by_type        -> breakdowns.income_by_enemy
//   rewarded_tears                    -> metrics.reward
//   damage_by_wave                    -> matrices.damage_by_wave
//   depot_bonuses[{type,gameTimeMs}]  -> choices[{group:'bonus', key:type, at_ms:gameTimeMs}]
//   upgrades_purchased_before_level   -> spend[{group:'skill', key, rank:newLevel|new_level, cost}] + metrics.spend_skill_total
//   boosts_purchased_before_level     -> spend[{group:'boost', key, cost}] + metrics.spend_boost_total
//   meta_phase_snapshot.meta_currency -> state_before.currency (прочие поля переносятся одноимённо)
//   meta_upgrades.upgrades            -> breakdowns.meta_upgrades
//   challenge_id / isChallenge        -> dimensions.challenge_id / dimensions.mode='challenge'
//   wave_reached                      -> metrics.wave_reached (и фолбэк для unit, если нет level)
//   recorded_at                       -> recorded_at;  levels[] -> runs[]

export const BALANCELOG_FORMAT = 'balancelog/1';

export type DimensionValue = string | number | boolean | null;

export interface ProjectInfo {
  name: string;
  version: string;
  engine: string;
  [key: string]: unknown;
}

export interface SessionMeta {
  mode?: string;
  policy?: string;
  seed?: string | number | null;
  speed?: number;
  [key: string]: unknown;
}

export interface SessionEvent {
  t: number;
  type: string;
  [key: string]: unknown;
}

/** Выбор, сделанный ботом ВНУТРИ прогона (бонус, перк, карта). */
export interface ChoiceEntry {
  group: string;
  key: string;
  at_ms?: number;
  cost?: number;
  label?: string;
  [key: string]: unknown;
}

/** Покупка, сделанная ботом ПЕРЕД прогоном (мета-прокачка). */
export interface SpendEntry {
  group: string;
  key: string;
  rank?: number;
  cost?: number;
  label?: string;
  [key: string]: unknown;
}

export interface RunRecord {
  run_id: string;
  unit: number;
  unit_label?: string;
  outcome: string;
  policy?: string;
  duration_ms?: number;
  dimensions: Record<string, DimensionValue>;
  metrics: Record<string, number>;
  breakdowns: Record<string, Record<string, number>>;
  matrices: Record<string, Record<string, Record<string, number>>>;
  choices: ChoiceEntry[];
  spend: SpendEntry[];
  state_before: Record<string, number>;
  recorded_at?: string;
  [key: string]: unknown;
}

export interface SessionFile {
  format: typeof BALANCELOG_FORMAT;
  session_id: string;
  started_at: string;
  ended_at?: string;
  project: ProjectInfo;
  meta: SessionMeta;
  events: SessionEvent[];
  runs: RunRecord[];
  [key: string]: unknown;
}

/** Отчёт адаптера о прогоне: подмножество RunRecord без choices/spend (их ведёт сам бот). */
export interface RunReport {
  unit: number;
  unit_label?: string;
  outcome: string;
  duration_ms?: number;
  dimensions?: Record<string, DimensionValue>;
  metrics?: Record<string, number>;
  breakdowns?: Record<string, Record<string, number>>;
  matrices?: Record<string, Record<string, Record<string, number>>>;
  state_before?: Record<string, number>;
}

// ===== Примитивы разбора =====

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isArray(v: unknown): v is unknown[] {
  return Array.isArray(v);
}

/** Конечное число или undefined (NaN/Infinity/строки-мусор отбрасываются). */
function toNum(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function num(v: unknown, fallback = 0): number {
  const n = toNum(v);
  return n === undefined ? fallback : n;
}

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return fallback;
}

/** Плоская карта string -> number; нечисловые значения отбрасываются. */
function numberMap(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObject(v)) return out;
  for (const [k, raw] of Object.entries(v)) {
    const n = toNum(raw);
    if (n !== undefined) out[k] = n;
  }
  return out;
}

/** breakdowns: имя разреза -> категория -> число. */
function breakdownMap(v: unknown): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  if (!isObject(v)) return out;
  for (const [k, raw] of Object.entries(v)) {
    if (!isObject(raw)) continue;
    out[k] = numberMap(raw);
  }
  return out;
}

/** matrices: имя матрицы -> bucket -> категория -> число. */
function matrixMap(v: unknown): Record<string, Record<string, Record<string, number>>> {
  const out: Record<string, Record<string, Record<string, number>>> = {};
  if (!isObject(v)) return out;
  for (const [name, buckets] of Object.entries(v)) {
    if (!isObject(buckets)) continue;
    const rows: Record<string, Record<string, number>> = {};
    for (const [bucket, row] of Object.entries(buckets)) {
      if (!isObject(row)) continue;
      rows[String(bucket)] = numberMap(row);
    }
    out[name] = rows;
  }
  return out;
}

function dimensionMap(v: unknown): Record<string, DimensionValue> {
  const out: Record<string, DimensionValue> = {};
  if (!isObject(v)) return out;
  for (const [k, raw] of Object.entries(v)) {
    if (raw === null) out[k] = null;
    else if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') out[k] = raw;
  }
  return out;
}

/** Копирует в dst все ключи src, которых нет в known — неизвестные поля не теряются. */
function copyExtras(src: Record<string, unknown>, dst: Record<string, unknown>, known: Set<string>): void {
  for (const [k, v] of Object.entries(src)) {
    if (known.has(k)) continue;
    dst[k] = v;
  }
}

// ===== Нормализация v1 =====

const RUN_KNOWN = new Set([
  'run_id', 'unit', 'unit_label', 'outcome', 'policy', 'duration_ms',
  'dimensions', 'metrics', 'breakdowns', 'matrices',
  'choices', 'spend', 'state_before', 'recorded_at',
]);

const SESSION_KNOWN = new Set([
  'format', 'session_id', 'started_at', 'ended_at', 'project', 'meta', 'events', 'runs', 'levels',
]);

const CHOICE_KNOWN = new Set(['group', 'key', 'at_ms', 'cost', 'label']);
const SPEND_KNOWN = new Set(['group', 'key', 'rank', 'cost', 'label']);

function normalizeChoice(raw: unknown, defaultGroup: string): ChoiceEntry | null {
  if (!isObject(raw)) return null;
  const key = str(raw.key ?? raw.type ?? raw.id);
  if (!key) return null;
  const out: ChoiceEntry = {
    group: str(raw.group, defaultGroup) || defaultGroup,
    key,
  };
  const at = toNum(raw.at_ms ?? raw.gameTimeMs);
  if (at !== undefined) out.at_ms = at;
  const cost = toNum(raw.cost);
  if (cost !== undefined) out.cost = cost;
  const label = str(raw.label);
  if (label) out.label = label;
  copyExtras(raw, out as Record<string, unknown>, CHOICE_KNOWN);
  return out;
}

function normalizeSpend(raw: unknown, defaultGroup: string): SpendEntry | null {
  if (!isObject(raw)) return null;
  const key = str(raw.key ?? raw.upgrade ?? raw.name ?? raw.id);
  if (!key) return null;
  const out: SpendEntry = {
    group: str(raw.group, defaultGroup) || defaultGroup,
    key,
  };
  const rank = toNum(raw.rank ?? raw.newLevel ?? raw.new_level);
  if (rank !== undefined) out.rank = rank;
  const cost = toNum(raw.cost);
  if (cost !== undefined) out.cost = cost;
  const label = str(raw.label ?? raw.name);
  if (label) out.label = label;
  copyExtras(raw, out as Record<string, unknown>, SPEND_KNOWN);
  return out;
}

function normalizeEvent(raw: unknown): SessionEvent | null {
  if (!isObject(raw)) return null;
  const type = str(raw.type);
  if (!type) return null;
  const out: SessionEvent = { t: num(raw.t, 0), type };
  copyExtras(raw, out as Record<string, unknown>, new Set(['t', 'type']));
  return out;
}

/** Нормализация записи прогона формата v1. Возвращает null, если нет числового unit. */
function normalizeV1Run(raw: unknown, sessionId: string, index: number): RunRecord | null {
  if (!isObject(raw)) return null;
  const unit = toNum(raw.unit);
  if (unit === undefined) return null;

  const run: RunRecord = {
    run_id: str(raw.run_id) || `${sessionId}#${index}`,
    unit,
    outcome: str(raw.outcome) || 'unknown',
    dimensions: dimensionMap(raw.dimensions),
    metrics: numberMap(raw.metrics),
    breakdowns: breakdownMap(raw.breakdowns),
    matrices: matrixMap(raw.matrices),
    choices: isArray(raw.choices)
      ? raw.choices.map((c) => normalizeChoice(c, 'choice')).filter((c): c is ChoiceEntry => c !== null)
      : [],
    spend: isArray(raw.spend)
      ? raw.spend.map((s) => normalizeSpend(s, 'spend')).filter((s): s is SpendEntry => s !== null)
      : [],
    state_before: numberMap(raw.state_before),
  };

  const label = str(raw.unit_label);
  run.unit_label = label || String(unit);
  const policy = str(raw.policy);
  if (policy) run.policy = policy;
  const duration = toNum(raw.duration_ms);
  if (duration !== undefined) run.duration_ms = duration;
  const recordedAt = str(raw.recorded_at);
  if (recordedAt) run.recorded_at = recordedAt;

  copyExtras(raw, run as Record<string, unknown>, RUN_KNOWN);
  return run;
}

// ===== Нормализация legacy (HEXSTORM AutoBot) =====

const LEGACY_KNOWN = new Set([
  'level', 'unit', 'result', 'outcome', 'strategy', 'policy',
  'session_time_ms', 'duration_ms', 'enemies_killed', 'tears', 'damage_by_wave',
  'depot_bonuses', 'meta_upgrades', 'rewarded_tears',
  'upgrades_purchased_before_level', 'boosts_purchased_before_level',
  'meta_phase_snapshot', 'recorded_at', 'unit_label',
  'challenge_id', 'isChallenge', 'wave_reached',
]);

/** Legacy-блок покупок: массив или { purchases, total_spent }. Возвращает список и сумму. */
function readPurchaseBlock(raw: unknown): { list: unknown[]; total: number } {
  if (isArray(raw)) {
    const total = raw.reduce<number>((s, p) => s + (isObject(p) ? num(p.cost, 0) : 0), 0);
    return { list: raw, total };
  }
  if (isObject(raw)) {
    const list = isArray(raw.purchases) ? raw.purchases : [];
    const declared = toNum(raw.total_spent);
    const total = declared !== undefined
      ? declared
      : list.reduce<number>((s, p) => s + (isObject(p) ? num(p.cost, 0) : 0), 0);
    return { list, total };
  }
  return { list: [], total: 0 };
}

/**
 * Приводит legacy-запись HEXSTORM (levels[]) к RunRecord.
 * Возвращает null, если ось прогрессии не восстанавливается (нет level/unit/wave_reached).
 */
export function adaptLegacyRun(raw: unknown, sessionId: string, index: number): RunRecord | null {
  if (!isObject(raw)) return null;

  const isChallenge = raw.isChallenge === true || typeof raw.challenge_id === 'string';
  // Ось X: level (сюжет) -> unit -> wave_reached (challenge-запись без уровня).
  const unit = toNum(raw.level) ?? toNum(raw.unit) ?? toNum(raw.wave_reached);
  if (unit === undefined) return null;

  const outcome = str(raw.outcome) || str(raw.result) || (isChallenge ? 'challenge_end' : 'unknown');

  const metrics: Record<string, number> = {};
  const breakdowns: Record<string, Record<string, number>> = {};
  const choices: ChoiceEntry[] = [];
  const spend: SpendEntry[] = [];

  const durationMs = toNum(raw.session_time_ms) ?? toNum(raw.duration_ms);
  if (durationMs !== undefined) metrics.duration_sec = durationMs / 1000;

  const kills = toNum(raw.enemies_killed);
  if (kills !== undefined) metrics.kills = kills;

  const reward = toNum(raw.rewarded_tears);
  if (reward !== undefined) metrics.reward = reward;

  const waveReached = toNum(raw.wave_reached);
  if (waveReached !== undefined) metrics.wave_reached = waveReached;

  // tears -> метрики дохода + разрез income_by_source / income_by_enemy
  if (isObject(raw.tears)) {
    const t = raw.tears;
    const fromBuildings = toNum(t.from_buildings);
    const fromEnemies = toNum(t.from_enemies);
    const total = toNum(t.total);
    const bySource: Record<string, number> = {};
    if (fromBuildings !== undefined) {
      metrics.income_from_buildings = fromBuildings;
      bySource.buildings = fromBuildings;
    }
    if (fromEnemies !== undefined) {
      metrics.income_from_enemies = fromEnemies;
      bySource.enemies = fromEnemies;
    }
    if (total !== undefined) metrics.income_total = total;
    if (Object.keys(bySource).length) breakdowns.income_by_source = bySource;

    const byEnemy = numberMap(t.from_enemies_by_type);
    if (Object.keys(byEnemy).length) breakdowns.income_by_enemy = byEnemy;
  }

  // meta_upgrades.upgrades -> разрез рангов мета-прокачки
  if (isObject(raw.meta_upgrades)) {
    const upgrades = numberMap(raw.meta_upgrades.upgrades);
    if (Object.keys(upgrades).length) breakdowns.meta_upgrades = upgrades;
  }

  const matrices = matrixMap({ damage_by_wave: raw.damage_by_wave });

  // depot_bonuses -> choices(group='bonus')
  if (isArray(raw.depot_bonuses)) {
    for (const b of raw.depot_bonuses) {
      if (!isObject(b)) continue;
      const key = str(b.type ?? b.key);
      if (!key) continue;
      const entry: ChoiceEntry = { group: 'bonus', key, label: key.replace(/^depot_bonus_/, '') };
      const at = toNum(b.at_ms ?? b.gameTimeMs);
      if (at !== undefined) entry.at_ms = at;
      const cost = toNum(b.cost);
      if (cost !== undefined) entry.cost = cost;
      copyExtras(b, entry as Record<string, unknown>, new Set(['type', 'key', 'gameTimeMs', 'at_ms', 'cost', 'label', 'group']));
      choices.push(entry);
    }
  }

  // upgrades_purchased_before_level -> spend(group='skill')
  {
    const { list, total } = readPurchaseBlock(raw.upgrades_purchased_before_level);
    if (raw.upgrades_purchased_before_level != null) metrics.spend_skill_total = total;
    for (const p of list) {
      if (!isObject(p)) continue;
      const key = str(p.upgrade ?? p.key ?? p.name);
      if (!key) continue;
      const entry: SpendEntry = { group: 'skill', key, label: str(p.name) || key };
      const rank = toNum(p.newLevel ?? p.new_level ?? p.rank);
      if (rank !== undefined) entry.rank = rank;
      entry.cost = num(p.cost, 0);
      spend.push(entry);
    }
  }

  // boosts_purchased_before_level -> spend(group='boost')
  {
    const { list, total } = readPurchaseBlock(raw.boosts_purchased_before_level);
    if (raw.boosts_purchased_before_level != null) metrics.spend_boost_total = total;
    for (const p of list) {
      if (!isObject(p)) continue;
      const key = str(p.key ?? p.name);
      if (!key) continue;
      const entry: SpendEntry = { group: 'boost', key, label: key.replace(/^depot_bonus_/, '') };
      entry.cost = num(p.cost, 0);
      const slot = toNum(p.slot);
      if (slot !== undefined) entry.slot = slot;
      if (p.replaced != null) entry.replaced = p.replaced;
      spend.push(entry);
    }
  }

  // meta_phase_snapshot -> state_before (meta_currency переименовывается в currency)
  const stateBefore: Record<string, number> = {};
  if (isObject(raw.meta_phase_snapshot)) {
    const snap = numberMap(raw.meta_phase_snapshot);
    for (const [k, v] of Object.entries(snap)) {
      if (k === 'level') continue; // дублирует unit
      stateBefore[k === 'meta_currency' ? 'currency' : k] = v;
    }
  }

  const dimensions: Record<string, DimensionValue> = {};
  if (isChallenge) {
    dimensions.mode = 'challenge';
    const cid = str(raw.challenge_id);
    if (cid) dimensions.challenge_id = cid;
  }

  const run: RunRecord = {
    run_id: `${sessionId}#${index}`,
    unit,
    unit_label: str(raw.unit_label) || `L${unit}`,
    outcome,
    dimensions,
    metrics,
    breakdowns,
    matrices,
    choices,
    spend,
    state_before: stateBefore,
  };

  const policy = str(raw.strategy) || str(raw.policy);
  if (policy) run.policy = policy;
  if (durationMs !== undefined) run.duration_ms = durationMs;
  const recordedAt = str(raw.recorded_at);
  if (recordedAt) run.recorded_at = recordedAt;

  copyExtras(raw, run as Record<string, unknown>, LEGACY_KNOWN);
  return run;
}

// ===== Точка входа =====

function emptySession(): SessionFile {
  return {
    format: BALANCELOG_FORMAT,
    session_id: 'unknown',
    started_at: '',
    project: { name: '', version: '', engine: '' },
    meta: {},
    events: [],
    runs: [],
  };
}

function normalizeProject(raw: unknown): ProjectInfo {
  const out: ProjectInfo = { name: '', version: '', engine: '' };
  if (!isObject(raw)) return out;
  out.name = str(raw.name);
  out.version = str(raw.version);
  out.engine = str(raw.engine);
  copyExtras(raw, out as Record<string, unknown>, new Set(['name', 'version', 'engine']));
  return out;
}

function normalizeMeta(raw: unknown): SessionMeta {
  const out: SessionMeta = {};
  if (!isObject(raw)) return out;
  const mode = str(raw.mode);
  if (mode) out.mode = mode;
  // legacy: meta.strategy -> meta.policy
  const policy = str(raw.policy) || str(raw.strategy);
  if (policy) out.policy = policy;
  if (raw.seed === null) out.seed = null;
  else if (typeof raw.seed === 'string' || typeof raw.seed === 'number') out.seed = raw.seed;
  const speed = toNum(raw.speed ?? raw.timeScale);
  if (speed !== undefined) out.speed = speed;
  copyExtras(raw, out as Record<string, unknown>, new Set(['mode', 'policy', 'strategy', 'seed', 'speed', 'timeScale']));
  return out;
}

/**
 * Приводит любой входной лог к SessionFile формата v1.
 * v1 распознаётся по format === 'balancelog/1'; всё остальное идёт через adaptLegacyRun().
 * Битые записи пропускаются, сессия не роняется.
 */
export function normalizeSession(raw: unknown): SessionFile {
  if (!isObject(raw)) return emptySession();

  const sessionId = str(raw.session_id) || str(raw.id) || 'unknown';
  const isV1 = str(raw.format) === BALANCELOG_FORMAT;

  const session: SessionFile = {
    format: BALANCELOG_FORMAT,
    session_id: sessionId,
    started_at: str(raw.started_at),
    project: normalizeProject(raw.project),
    meta: normalizeMeta(raw.meta),
    events: isArray(raw.events)
      ? raw.events.map(normalizeEvent).filter((e): e is SessionEvent => e !== null)
      : [],
    runs: [],
  };

  const endedAt = str(raw.ended_at);
  if (endedAt) session.ended_at = endedAt;

  const source = isArray(raw.runs) ? raw.runs : isArray(raw.levels) ? raw.levels : [];
  const runs: RunRecord[] = [];
  source.forEach((entry, i) => {
    const run = isV1
      ? normalizeV1Run(entry, sessionId, i)
      : adaptLegacyRun(entry, sessionId, i);
    if (run) runs.push(run);
  });
  session.runs = runs;

  // Политика сессии как фолбэк для прогонов без своей.
  const sessionPolicy = session.meta.policy;
  if (sessionPolicy) {
    for (const run of session.runs) {
      if (!run.policy) run.policy = sessionPolicy;
    }
  }

  copyExtras(raw, session as Record<string, unknown>, SESSION_KNOWN);
  return session;
}

/** Разбор массива сырых логов с сортировкой по started_at. */
export function normalizeSessions(rawList: unknown[]): SessionFile[] {
  return rawList
    .map(normalizeSession)
    .sort((a, b) => a.started_at.localeCompare(b.started_at));
}
