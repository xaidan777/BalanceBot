// Агрегация прогонов BalanceLog v1 по оси unit (см. SPEC.md §5).
// Порядок: сессии -> хронология прогонов -> фильтры -> markRepeats -> накопители -> свёртка.
// attempts/successes/failures считаются ДО фильтра repeat, остальные накопители — после.
// discovered даёт нулевую конфигурацию: ключи метрик/разрезов/матриц берутся из самих логов.

import type { ChoiceEntry, RunRecord, SessionFile, SpendEntry } from '@/types/balancelog';
import type { DashboardConfig } from '@/types/config';
import { classifyOutcome } from '@/types/config';

export interface MetricStat {
  avg: number;
  sum: number;
  min: number;
  max: number;
  std: number;
  samples: number;
}

/** Свёрнутая запись choices/spend: cost — цена одной покупки, count — в скольких прогонах встречалась. */
export interface AggregatedEntry {
  group: string;
  key: string;
  label: string;
  count: number;
  cost: number;
  rank?: number;
  avgAtMs?: number;
}

export interface AggregatedUnit {
  unit: number;
  label: string;
  attempts: number;
  successes: number;
  failures: number;
  successRate: number;
  metrics: Record<string, MetricStat>;
  breakdowns: Record<string, Record<string, number>>;
  matrices: Record<string, Record<string, Record<string, number>>>;
  matricesByOutcome: {
    success: Record<string, Record<string, Record<string, number>>>;
    failure: Record<string, Record<string, Record<string, number>>>;
  };
  stateBefore: Record<string, MetricStat>;
  choices: AggregatedEntry[];
  spend: AggregatedEntry[];
  samples: number;
}

export interface PolicyStat {
  policy: string;
  count: number;
  avg: number;
  std: number;
  successRate: number;
}

export interface RunPoint {
  progressPercent: number;
  value: number;
  unit: number;
  recordedAt: string;
}

export interface Discovered {
  metrics: string[];
  breakdowns: string[];
  matrices: string[];
  choiceGroups: string[];
  spendGroups: string[];
  stateKeys: string[];
  categories: Record<string, string[]>;
  policies: string[];
  outcomes: string[];
}

export interface Aggregated {
  byUnit: Map<number, AggregatedUnit>;
  units: number[];
  range: { min: number; max: number };
  runsTimeline: RunPoint[][];
  policyStats: PolicyStat[];
  rawRuns: RunRecord[];
  sessions: SessionFile[];
  discovered: Discovered;
}

export interface AggregateOptions {
  unitFrom: number;
  unitTo: number;
  includeRepeats: boolean;
  policies?: string[] | null;
  dimensions?: Record<string, string | number> | null;
}

export const UNKNOWN_POLICY = 'Unknown';

// ===== Числовые помощники =====

function emptyStat(): MetricStat {
  return { avg: 0, sum: 0, min: 0, max: 0, std: 0, samples: 0 };
}

/** avg/sum/min/max/std по выборке; std — популяционное (как в статистике HEXSTORM). */
export function statOf(values: number[]): MetricStat {
  if (!values.length) return emptyStat();
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const avg = sum / values.length;
  let acc = 0;
  for (const v of values) acc += (v - avg) ** 2;
  const std = values.length > 1 ? Math.sqrt(acc / values.length) : 0;
  return { avg, sum, min, max, std, samples: values.length };
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

// ===== Накопители =====

type NumLists = Map<string, number[]>;
type BreakdownAcc = Map<string, NumLists>;
type MatrixAcc = Map<string, Map<string, NumLists>>;

interface EntryAcc {
  group: string;
  key: string;
  label: string;
  count: number;
  cost: number;
  rank?: number;
  atMs: number[];
}

interface UnitAcc {
  unit: number;
  label: string;
  attempts: number;
  successes: number;
  failures: number;
  samples: number;
  metrics: NumLists;
  breakdowns: BreakdownAcc;
  matrices: MatrixAcc;
  matricesSuccess: MatrixAcc;
  matricesFailure: MatrixAcc;
  stateBefore: NumLists;
  choices: Map<string, EntryAcc>;
  spend: Map<string, EntryAcc>;
}

function newUnitAcc(unit: number, label: string): UnitAcc {
  return {
    unit,
    label,
    attempts: 0,
    successes: 0,
    failures: 0,
    samples: 0,
    metrics: new Map(),
    breakdowns: new Map(),
    matrices: new Map(),
    matricesSuccess: new Map(),
    matricesFailure: new Map(),
    stateBefore: new Map(),
    choices: new Map(),
    spend: new Map(),
  };
}

function pushNum(target: NumLists, key: string, value: number): void {
  const list = target.get(key);
  if (list) list.push(value);
  else target.set(key, [value]);
}

function pushBreakdown(target: BreakdownAcc, source: string, category: string, value: number): void {
  let row = target.get(source);
  if (!row) {
    row = new Map();
    target.set(source, row);
  }
  pushNum(row, category, value);
}

function pushMatrix(target: MatrixAcc, name: string, bucket: string, category: string, value: number): void {
  let buckets = target.get(name);
  if (!buckets) {
    buckets = new Map();
    target.set(name, buckets);
  }
  let row = buckets.get(bucket);
  if (!row) {
    row = new Map();
    buckets.set(bucket, row);
  }
  pushNum(row, category, value);
}

function foldNumLists(source: NumLists): Record<string, number> {
  const out: Record<string, number> = {};
  source.forEach((values, key) => {
    out[key] = mean(values);
  });
  return out;
}

function foldStats(source: NumLists): Record<string, MetricStat> {
  const out: Record<string, MetricStat> = {};
  source.forEach((values, key) => {
    out[key] = statOf(values);
  });
  return out;
}

function foldBreakdowns(source: BreakdownAcc): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  source.forEach((row, name) => {
    out[name] = foldNumLists(row);
  });
  return out;
}

function foldMatrices(source: MatrixAcc): Record<string, Record<string, Record<string, number>>> {
  const out: Record<string, Record<string, Record<string, number>>> = {};
  source.forEach((buckets, name) => {
    const rows: Record<string, Record<string, number>> = {};
    // Числовые ключи объекта JS сами итерируются по возрастанию — bucket-ось не ломается.
    Array.from(buckets.keys())
      .sort(compareBuckets)
      .forEach((bucket) => {
        rows[bucket] = foldNumLists(buckets.get(bucket)!);
      });
    out[name] = rows;
  });
  return out;
}

/** Сортировка bucket-ключей: числовые — численно, прочие — лексикографически. */
function compareBuckets(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  const aNum = Number.isFinite(na);
  const bNum = Number.isFinite(nb);
  if (aNum && bNum) return na - nb;
  if (aNum) return -1;
  if (bNum) return 1;
  return a.localeCompare(b);
}

function foldEntries(source: Map<string, EntryAcc>): AggregatedEntry[] {
  return Array.from(source.values())
    .map((e) => {
      const entry: AggregatedEntry = {
        group: e.group,
        key: e.key,
        label: e.label,
        count: e.count,
        cost: e.cost,
      };
      if (e.rank !== undefined) entry.rank = e.rank;
      if (e.atMs.length) entry.avgAtMs = mean(e.atMs);
      return entry;
    })
    .sort((a, b) => b.count - a.count || b.cost - a.cost || a.key.localeCompare(b.key));
}

function accumulateEntry(
  target: Map<string, EntryAcc>,
  compoundKey: string,
  group: string,
  key: string,
  label: string,
  cost: number,
  rank: number | undefined,
  atMs: number | undefined,
): void {
  let entry = target.get(compoundKey);
  if (!entry) {
    entry = { group, key, label, count: 0, cost, rank, atMs: [] };
    target.set(compoundKey, entry);
  }
  entry.count += 1;
  if (cost) entry.cost = cost;
  if (atMs !== undefined) entry.atMs.push(atMs);
}

// ===== Фильтры и repeat =====

/** Прогон проходит фильтры политики и произвольных срезов dimensions. */
export function matchesFilters(run: RunRecord, opts: AggregateOptions): boolean {
  const policies = opts.policies;
  if (policies && policies.length) {
    if (!policies.includes(run.policy || UNKNOWN_POLICY)) return false;
  }
  const dims = opts.dimensions;
  if (dims) {
    for (const [key, value] of Object.entries(dims)) {
      if (value === undefined || value === null || value === '') continue;
      if (String(run.dimensions?.[key] ?? '') !== String(value)) return false;
    }
  }
  return true;
}

/**
 * Помечает перепрохождения (обобщение markFarm из статистики HEXSTORM).
 * 1) unit вне [unitFrom, unitTo] — repeat; 2) успех на unit <= watermark — repeat;
 * 3) успех выше watermark поднимает watermark; 4) падение unit сбрасывает watermark (новый цикл);
 * 5) провалы никогда не repeat; 6) includeRepeats / repeat.mode='none' выключают фильтр.
 * repeat.mode='all' оставляет только правило 1.
 */
export function markRepeats(runs: RunRecord[], opts: AggregateOptions, config: DashboardConfig): boolean[] {
  const flags = new Array<boolean>(runs.length).fill(false);
  const mode = config.repeat?.mode ?? 'watermark';
  if (opts.includeRepeats || mode === 'none') return flags;

  const from = opts.unitFrom;
  const to = opts.unitTo;
  let watermark = from - 1;
  let prevUnit = -Infinity;

  runs.forEach((run, idx) => {
    const unit = run.unit;
    if (unit < from || unit > to) {
      flags[idx] = true;
      return;
    }
    if (mode === 'all') {
      flags[idx] = false;
      return;
    }
    // Падение unit ниже предыдущего = бот начал новый цикл прохождения.
    if (unit < prevUnit) watermark = from - 1;
    prevUnit = unit;

    if (classifyOutcome(config, run.outcome) !== 'success') {
      flags[idx] = false;
      return;
    }
    if (unit <= watermark) {
      flags[idx] = true;
    } else {
      flags[idx] = false;
      watermark = unit;
    }
  });

  return flags;
}

// ===== Обнаружение ключей =====

function pushUnique(list: string[], seen: Set<string>, key: string): void {
  if (!key || seen.has(key)) return;
  seen.add(key);
  list.push(key);
}

/** Автообнаружение ключей по прогонам — основа нулевой конфигурации. */
export function discoverKeys(runs: RunRecord[]): Discovered {
  const metrics: string[] = [];
  const breakdowns: string[] = [];
  const matrices: string[] = [];
  const choiceGroups: string[] = [];
  const spendGroups: string[] = [];
  const stateKeys: string[] = [];
  const policies: string[] = [];
  const outcomes: string[] = [];

  const seenMetrics = new Set<string>();
  const seenBreakdowns = new Set<string>();
  const seenMatrices = new Set<string>();
  const seenChoiceGroups = new Set<string>();
  const seenSpendGroups = new Set<string>();
  const seenStateKeys = new Set<string>();
  const seenPolicies = new Set<string>();
  const seenOutcomes = new Set<string>();

  const categoryAcc = new Map<string, { list: string[]; seen: Set<string> }>();
  const addCategory = (source: string, category: string): void => {
    let bag = categoryAcc.get(source);
    if (!bag) {
      bag = { list: [], seen: new Set() };
      categoryAcc.set(source, bag);
    }
    pushUnique(bag.list, bag.seen, category);
  };

  for (const run of runs) {
    for (const key of Object.keys(run.metrics ?? {})) pushUnique(metrics, seenMetrics, key);
    for (const [source, row] of Object.entries(run.breakdowns ?? {})) {
      pushUnique(breakdowns, seenBreakdowns, source);
      for (const category of Object.keys(row ?? {})) addCategory(source, category);
    }
    for (const [name, buckets] of Object.entries(run.matrices ?? {})) {
      pushUnique(matrices, seenMatrices, name);
      for (const row of Object.values(buckets ?? {})) {
        for (const category of Object.keys(row ?? {})) addCategory(name, category);
      }
    }
    for (const choice of run.choices ?? []) pushUnique(choiceGroups, seenChoiceGroups, choice.group);
    for (const item of run.spend ?? []) pushUnique(spendGroups, seenSpendGroups, item.group);
    for (const key of Object.keys(run.state_before ?? {})) pushUnique(stateKeys, seenStateKeys, key);
    pushUnique(policies, seenPolicies, run.policy || UNKNOWN_POLICY);
    pushUnique(outcomes, seenOutcomes, run.outcome);
  }

  const categories: Record<string, string[]> = {};
  categoryAcc.forEach((bag, source) => {
    categories[source] = bag.list;
  });

  return { metrics, breakdowns, matrices, choiceGroups, spendGroups, stateKeys, categories, policies, outcomes };
}

// ===== Таймлайн циклов прохождения =====

/**
 * Разбивает успешные прогоны на циклы прохождения (unit растёт; падение = новый цикл)
 * и раскладывает их по %-шкале времени. value — значение выбранной метрики.
 */
export function buildRunsTimeline(
  runs: RunRecord[],
  repeats: boolean[],
  opts: AggregateOptions,
  config: DashboardConfig,
  metricKey: string | undefined,
): RunPoint[][] {
  if (!metricKey) return [];
  const cycles: RunRecord[][] = [];
  let current: RunRecord[] = [];
  let prevUnit = -Infinity;

  runs.forEach((run, idx) => {
    if (repeats[idx]) return;
    if (run.unit < opts.unitFrom || run.unit > opts.unitTo) return;
    if (classifyOutcome(config, run.outcome) !== 'success') return;
    if (!current.length || run.unit <= prevUnit) {
      if (current.length > 1) cycles.push(current);
      current = [run];
    } else {
      current.push(run);
    }
    prevUnit = run.unit;
  });
  if (current.length > 1) cycles.push(current);

  return cycles.map((cycle) => {
    const startMs = Date.parse(cycle[0].recorded_at || '') || 0;
    const endMs = Date.parse(cycle[cycle.length - 1].recorded_at || '') || startMs;
    const span = endMs - startMs;
    return cycle.map((run, i) => {
      const t = Date.parse(run.recorded_at || '') || startMs;
      // Без валидных таймстампов раскладываем точки равномерно по индексу.
      const percent = span > 0 ? ((t - startMs) / span) * 100 : (i / Math.max(1, cycle.length - 1)) * 100;
      return {
        progressPercent: percent,
        value: run.metrics?.[metricKey] ?? 0,
        unit: run.unit,
        recordedAt: run.recorded_at || '',
      };
    });
  });
}

// ===== Основная агрегация =====

/** Хронологический список прогонов всех сессий (recorded_at, при отсутствии — started_at сессии). */
function orderRuns(sessions: SessionFile[]): RunRecord[] {
  const seq: Array<{ run: RunRecord; key: string; idx: number }> = [];
  const ordered = [...sessions].sort((a, b) => String(a.started_at || '').localeCompare(String(b.started_at || '')));
  ordered.forEach((session, si) => {
    (session.runs ?? []).forEach((run, ri) => {
      seq.push({ run, key: String(run.recorded_at || session.started_at || ''), idx: si * 1e6 + ri });
    });
  });
  seq.sort((a, b) => a.key.localeCompare(b.key) || a.idx - b.idx);
  return seq.map((x) => x.run);
}

/** Метрика по умолчанию для policyStats и runsTimeline: из конфига либо первая обнаруженная. */
function primaryMetric(config: DashboardConfig, discovered: Discovered): string | undefined {
  return config.metrics?.[0]?.key ?? discovered.metrics[0];
}

export function aggregateSessions(
  sessions: SessionFile[],
  opts: AggregateOptions,
  config: DashboardConfig,
): Aggregated {
  const chronological = orderRuns(sessions);
  const runs = chronological.filter(
    (run) => matchesFilters(run, opts) && classifyOutcome(config, run.outcome) !== 'ignore',
  );

  const repeats = markRepeats(runs, opts, config);
  const discovered = discoverKeys(runs);
  const byUnitAcc = new Map<number, UnitAcc>();
  const policyAcc = new Map<string, { values: number[]; successes: number; count: number }>();
  const metricForPolicy = primaryMetric(config, discovered);

  runs.forEach((run, idx) => {
    const unit = run.unit;
    let acc = byUnitAcc.get(unit);
    if (!acc) {
      acc = newUnitAcc(unit, run.unit_label || String(unit));
      byUnitAcc.set(unit, acc);
    }
    if (!acc.label && run.unit_label) acc.label = run.unit_label;

    const kind = classifyOutcome(config, run.outcome);

    // Попытки считаются ДО фильтра repeat, иначе winrate вырождается в repeat-режиме.
    acc.attempts += 1;
    if (kind === 'success') acc.successes += 1;
    else acc.failures += 1;

    // Политики собираются по всем попыткам — это сравнение стратегий, а не средние по unit.
    const policyKey = run.policy || UNKNOWN_POLICY;
    let pol = policyAcc.get(policyKey);
    if (!pol) {
      pol = { values: [], successes: 0, count: 0 };
      policyAcc.set(policyKey, pol);
    }
    pol.count += 1;
    if (kind === 'success') pol.successes += 1;
    if (metricForPolicy) {
      const v = run.metrics?.[metricForPolicy];
      if (isFiniteNumber(v)) pol.values.push(v);
    }

    if (repeats[idx]) return;
    acc.samples += 1;

    for (const [key, value] of Object.entries(run.metrics ?? {})) {
      if (isFiniteNumber(value)) pushNum(acc.metrics, key, value);
    }

    for (const [source, row] of Object.entries(run.breakdowns ?? {})) {
      for (const [category, value] of Object.entries(row ?? {})) {
        if (isFiniteNumber(value)) pushBreakdown(acc.breakdowns, source, category, value);
      }
    }

    const outcomeMatrix = kind === 'success' ? acc.matricesSuccess : acc.matricesFailure;
    for (const [name, buckets] of Object.entries(run.matrices ?? {})) {
      for (const [bucket, row] of Object.entries(buckets ?? {})) {
        for (const [category, value] of Object.entries(row ?? {})) {
          if (!isFiniteNumber(value)) continue;
          pushMatrix(acc.matrices, name, bucket, category, value);
          pushMatrix(outcomeMatrix, name, bucket, category, value);
        }
      }
    }

    for (const [key, value] of Object.entries(run.state_before ?? {})) {
      if (isFiniteNumber(value)) pushNum(acc.stateBefore, key, value);
    }

    for (const choice of run.choices ?? []) accumulateChoice(acc, choice);
    for (const item of run.spend ?? []) accumulateSpend(acc, item);
  });

  // Свёртка накопителей
  const byUnit = new Map<number, AggregatedUnit>();
  byUnitAcc.forEach((acc, unit) => {
    byUnit.set(unit, {
      unit,
      label: acc.label || String(unit),
      attempts: acc.attempts,
      successes: acc.successes,
      failures: acc.failures,
      successRate: acc.attempts ? (acc.successes / acc.attempts) * 100 : 0,
      metrics: foldStats(acc.metrics),
      breakdowns: foldBreakdowns(acc.breakdowns),
      matrices: foldMatrices(acc.matrices),
      matricesByOutcome: {
        success: foldMatrices(acc.matricesSuccess),
        failure: foldMatrices(acc.matricesFailure),
      },
      stateBefore: foldStats(acc.stateBefore),
      choices: foldEntries(acc.choices),
      spend: foldEntries(acc.spend),
      samples: acc.samples,
    });
  });

  const units = Array.from(byUnit.keys()).sort((a, b) => a - b);
  const range = units.length
    ? { min: units[0], max: units[units.length - 1] }
    : { min: opts.unitFrom, max: opts.unitTo };

  const policyStats: PolicyStat[] = Array.from(policyAcc.entries())
    .map(([policy, data]) => {
      const stat = statOf(data.values);
      return {
        policy,
        count: data.count,
        avg: stat.avg,
        std: stat.std,
        successRate: data.count ? (data.successes / data.count) * 100 : 0,
      };
    })
    .filter((p) => p.count > 0)
    .sort((a, b) => b.count - a.count || a.policy.localeCompare(b.policy));

  return {
    byUnit,
    units,
    range,
    runsTimeline: buildRunsTimeline(runs, repeats, opts, config, metricForPolicy),
    policyStats,
    rawRuns: runs,
    sessions,
    discovered,
  };
}

function accumulateChoice(acc: UnitAcc, choice: ChoiceEntry): void {
  const key = String(choice.key ?? '');
  if (!key) return;
  const group = String(choice.group ?? 'choice');
  accumulateEntry(
    acc.choices,
    `${group}#${key}`,
    group,
    key,
    choice.label || key,
    isFiniteNumber(choice.cost) ? choice.cost : 0,
    undefined,
    isFiniteNumber(choice.at_ms) ? choice.at_ms : undefined,
  );
}

function accumulateSpend(acc: UnitAcc, item: SpendEntry): void {
  const key = String(item.key ?? '');
  if (!key) return;
  const group = String(item.group ?? 'spend');
  // Ранги одного ключа агрегируются раздельно: hull R1 и hull R2 — разные строки.
  const rank = isFiniteNumber(item.rank) ? item.rank : undefined;
  accumulateEntry(
    acc.spend,
    `${group}#${key}#${rank ?? ''}`,
    group,
    key,
    item.label || key,
    isFiniteNumber(item.cost) ? item.cost : 0,
    rank,
    undefined,
  );
}

/** Пустой агрегат: панели рисуют "No data" вместо падения. */
export function emptyAggregated(opts: AggregateOptions, sessions: SessionFile[] = []): Aggregated {
  return {
    byUnit: new Map(),
    units: [],
    range: { min: opts.unitFrom, max: opts.unitTo },
    runsTimeline: [],
    policyStats: [],
    rawRuns: [],
    sessions,
    discovered: {
      metrics: [],
      breakdowns: [],
      matrices: [],
      choiceGroups: [],
      spendGroups: [],
      stateKeys: [],
      categories: {},
      policies: [],
      outcomes: [],
    },
  };
}
