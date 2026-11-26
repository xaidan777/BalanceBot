// Демо-сессия: синтетический BalanceLog v1, вшитый в бандл.
// Нужен, чтобы дашборд показывал живой интерфейс без единого лога и без игры.
// Данные детерминированы (seeded PRNG) — картинка одинакова при каждом запуске.

import { BALANCELOG_FORMAT, type RunRecord, type SessionFile } from '@/types/balancelog';

export const DEMO_SESSION_ID = 'demo-hexstorm';
export const DEMO_FILE_NAME = 'demo_hexstorm.json';

/** mulberry32: короткий детерминированный PRNG. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const UNITS = 12;
const ENEMIES = ['arrow', 'interceptor', 'bomber', 'fighter', 'jammer'] as const;
const POLICIES = ['Primal', 'Gunslinger'] as const;

// Врагов вводим постепенно: на ранних уровнях только первые типы.
const ENEMY_UNLOCK: Record<string, number> = {
  arrow: 1,
  interceptor: 2,
  bomber: 4,
  fighter: 6,
  jammer: 8,
};

const BONUSES = [
  'bonus_cannon',
  'bonus_hexstorm',
  'bonus_shield',
  'bonus_repair',
  'bonus_drone_swarm',
  'bonus_income',
];

const SKILLS = ['hull', 'generator', 'turret_damage', 'turret_rate', 'battery', 'drones'];
const BOOSTS = ['boost_repair', 'boost_shield', 'boost_overdrive'];

/** Базовый винрейт: лёгкий старт, провал на 7-8, частичное восстановление. */
function baseWinRate(unit: number): number {
  if (unit <= 2) return 0.97;
  if (unit <= 5) return 0.85 - (unit - 3) * 0.05;
  if (unit <= 8) return 0.5 - (unit - 6) * 0.08;
  return 0.55 - (unit - 9) * 0.04;
}

function waveCount(unit: number): number {
  return Math.min(14, 4 + Math.floor(unit * 0.9));
}

function activeEnemies(unit: number): string[] {
  return ENEMIES.filter((e) => unit >= (ENEMY_UNLOCK[e] ?? 1));
}

function makeRun(unit: number, attempt: number, policy: string, win: boolean, r: () => number, startedAt: number): RunRecord {
  const waves = waveCount(unit);
  const jitter = (base: number, spread = 0.18) => base * (1 - spread + r() * spread * 2);

  // Экономика растёт с уровнем; поражение обрывает прогон раньше — доход ниже.
  const cut = win ? 1 : 0.55 + r() * 0.2;
  const fromBuildings = Math.round(jitter(120 + unit * 46) * cut);
  const fromEnemies = Math.round(jitter(70 + unit * 38) * cut);
  const total = fromBuildings + fromEnemies;
  const kills = Math.round(jitter(18 + unit * 9) * cut);
  const durationSec = Math.round(jitter(95 + unit * 22) * (win ? 1 : 0.7));
  const reward = win ? Math.round(jitter(140 + unit * 70)) : 0;

  const enemies = activeEnemies(unit);

  // Убийства по типам врагов.
  const killsByEnemy: Record<string, number> = {};
  let left = kills;
  enemies.forEach((e, i) => {
    const share = i === enemies.length - 1 ? left : Math.round(kills * (0.42 / (i + 1)) * (0.8 + r() * 0.4));
    const v = Math.max(0, Math.min(left, share));
    killsByEnemy[e] = v;
    left -= v;
  });

  // Урон по волнам: растёт к концу прогона, у поражений — резкий всплеск на последних волнах.
  const damageByWave: Record<string, Record<string, number>> = {};
  const lastWave = win ? waves : Math.max(2, Math.round(waves * (0.55 + r() * 0.3)));
  for (let w = 1; w <= lastWave; w++) {
    const row: Record<string, number> = {};
    const ramp = 1 + (w / waves) * 1.8;
    const panic = !win && w >= lastWave - 1 ? 2.2 : 1;
    enemies.forEach((e, i) => {
      const weight = [1, 0.75, 1.35, 1.6, 0.5][i] ?? 1;
      const v = Math.round(jitter(6 + unit * 1.9) * ramp * weight * panic);
      if (v > 0) row[e] = v;
    });
    damageByWave[String(w)] = row;
  }

  // Выборы бонусов внутри прогона.
  const choiceCount = 1 + Math.floor(r() * 3);
  const choices = Array.from({ length: choiceCount }, (_, i) => {
    const key = BONUSES[Math.floor(r() * BONUSES.length)];
    return {
      group: 'bonus',
      key,
      label: key.replace('bonus_', '').replace(/_/g, ' '),
      at_ms: Math.round((durationSec * 1000 * (i + 1)) / (choiceCount + 1)),
      cost: 0,
    };
  });

  // Выбор бустера — отдельная группа, её ждёт профиль match-3.
  if (r() < 0.5) {
    const key = ['booster_hammer', 'booster_shuffle', 'booster_bomb'][Math.floor(r() * 3)];
    choices.push({
      group: 'booster',
      key,
      label: key.replace('booster_', ''),
      at_ms: Math.round(durationSec * 400),
      cost: 0,
    });
  }

  // Покупки перед прогоном: чем дальше по кампании, тем чаще.
  const spend: RunRecord['spend'] = [];
  if (attempt === 0 && unit > 1 && r() < 0.75) {
    const key = SKILLS[Math.floor(r() * SKILLS.length)];
    const rank = 1 + Math.floor(r() * 3);
    spend.push({ group: 'skill', key, label: key.replace(/_/g, ' '), rank, cost: 200 * rank });
  }
  if (attempt === 0 && unit >= 5 && r() < 0.35) {
    const key = BOOSTS[Math.floor(r() * BOOSTS.length)];
    spend.push({ group: 'boost', key, label: key.replace('boost_', ''), cost: 1000 + Math.floor(r() * 3000) });
  }

  const spent = spend.reduce((s, p) => s + (p.cost || 0), 0);
  const currency = Math.round(jitter(300 + unit * 320));
  const needed = Math.round(jitter(500 + unit * 480));

  // Жанровые псевдонимы: демо-сессия одна, а профили ждут разные имена метрик.
  // Значения выводятся из тех же базовых чисел, поэтому графики остаются осмысленными.
  const bestLap = Math.round(jitter(58 + unit * 2.4) * 10) / 10;
  const genreMetrics: Record<string, number> = {
    depth: win ? unit : Math.max(1, unit - 1),
    damage_taken: Math.round(jitter(40 + unit * 26) * (win ? 0.7 : 1.4)),
    moves_used: Math.round(jitter(22 + unit * 2.2)),
    moves_left: win ? Math.max(0, Math.round(jitter(9 - unit * 0.4))) : 0,
    damage_dealt: Math.round(jitter(180 + unit * 95) * cut),
    board_power: Math.round(jitter(20 + unit * 14)),
    best_lap_sec: bestLap,
    avg_lap_sec: Math.round((bestLap + jitter(2.4, 0.5)) * 10) / 10,
    income_rate: Math.round(jitter(8 + unit * 6.5) * 10) / 10,
  };

  // Матрицы под другие жанры: те же бакеты, другие категории.
  const sectors = ['s1', 's2', 's3'];
  const timeBySector: Record<string, Record<string, number>> = {};
  for (let lap = 1; lap <= Math.min(6, lastWave); lap++) {
    const row: Record<string, number> = {};
    sectors.forEach((s, i) => {
      row[s] = Math.round(jitter(bestLap / 3 + i * 1.4, 0.08) * 10) / 10;
    });
    timeBySector[String(lap)] = row;
  }

  const progressByMove: Record<string, Record<string, number>> = {};
  const moveBuckets = Math.min(10, Math.max(4, Math.round(genreMetrics.moves_used / 4)));
  for (let m = 1; m <= moveBuckets; m++) {
    progressByMove[String(m)] = {
      objective: Math.round(jitter((m / moveBuckets) * 100, 0.12)),
      blockers: Math.round(jitter(Math.max(0, 60 - (m / moveBuckets) * 55), 0.2)),
    };
  }

  const archetypes = ['frontline', 'ranged', 'support'];
  const damageByUnit: Record<string, number> = {};
  archetypes.forEach((a, i) => {
    damageByUnit[a] = Math.round(jitter(genreMetrics.damage_dealt * [0.5, 0.34, 0.16][i]));
  });

  return {
    run_id: `demo-u${unit}-a${attempt}`,
    unit,
    unit_label: `L${unit}`,
    outcome: win ? 'win' : 'loss',
    policy,
    duration_ms: durationSec * 1000,
    dimensions: {
      chapter: unit <= 6 ? 1 : 2,
      difficulty: 'normal',
      mode: 'story',
    },
    metrics: {
      kills,
      income_total: total,
      income_from_buildings: fromBuildings,
      income_from_enemies: fromEnemies,
      reward,
      duration_sec: durationSec,
      waves_survived: lastWave,
      spent_before: spent,
      ...genreMetrics,
    },
    breakdowns: {
      income_by_source: { buildings: fromBuildings, enemies: fromEnemies },
      kills_by_enemy: killsByEnemy,
      damage_by_unit: damageByUnit,
    },
    matrices: {
      damage_by_wave: damageByWave,
      time_by_sector: timeBySector,
      progress_by_move: progressByMove,
    },
    choices,
    spend,
    state_before: {
      currency,
      needed_total: needed,
      deficit: Math.max(0, needed - currency),
      surplus: Math.max(0, currency - needed),
    },
    recorded_at: new Date(startedAt).toISOString(),
  };
}

/** Собирает демо-сессию: прогоны по возрастанию unit, с повторами после поражений. */
export function buildDemoSession(): SessionFile {
  const r = rng(20260818);
  const runs: RunRecord[] = [];
  const events: SessionFile['events'] = [];
  const start = Date.parse('2026-08-18T09:00:00.000Z');
  let clock = start;

  events.push({ t: clock, type: 'session_started', mode: 'story', policy: 'Primal' });

  for (let unit = 1; unit <= UNITS; unit++) {
    const policy = POLICIES[unit % 2 === 0 ? 1 : 0];
    const wr = baseWinRate(unit);
    let attempt = 0;
    let won = false;

    // До 3 попыток на уровень: поражения копятся, пока не будет победы.
    while (attempt < 3 && !won) {
      won = r() < wr;
      const run = makeRun(unit, attempt, policy, won, r, clock);
      runs.push(run);
      clock += (run.duration_ms ?? 120000) + 25000;
      events.push({ t: clock, type: 'run_finished', unit, outcome: run.outcome });
      attempt += 1;
    }
  }

  events.push({ t: clock, type: 'session_ended', runs: runs.length });

  return {
    format: BALANCELOG_FORMAT,
    session_id: DEMO_SESSION_ID,
    started_at: new Date(start).toISOString(),
    ended_at: new Date(clock).toISOString(),
    project: { name: 'HEXSTORM (demo)', version: '0.20.39', engine: 'phaser4' },
    meta: { mode: 'story', policy: 'Primal', speed: 5 },
    events,
    runs,
  };
}

/** Внешний датасет для панелей leaderboard/scatter: измеренная и проектная опасность врагов. */
export const DEMO_DATASET_NAME = 'enemy_danger';

export const DEMO_DATASET = [
  { key: 'arrow', label: 'Arrow', measured: 1.1, designed: 1.0 },
  { key: 'interceptor', label: 'Interceptor', measured: 1.9, designed: 1.7 },
  { key: 'bomber', label: 'Bomber', measured: 2.2, designed: 2.51 },
  { key: 'jammer', label: 'Jammer', measured: 3.4, designed: 2.8 },
  { key: 'fighter', label: 'Fighter', measured: 5.6, designed: 4.7 },
  { key: 'gasmant', label: 'Gasmant', measured: 4.9, designed: 5.4 },
];
