// Конфиг дашборда BalanceBot: подписи, палитры, форматы, состав панелей.
// Конфиг НЕОБЯЗАТЕЛЕН: mergeConfig({}) даёт рабочий DEFAULT_CONFIG, а недостающие
// ключи метрик/категорий/матриц дашборд берёт из Aggregated.discovered (нулевая конфигурация).
// Домен игры в этот файл не зашивается — только оформление того, что нашлось в логах.

import type { Aggregated } from '@/utils/aggregate';

export interface MetricSpec {
  key: string;
  label?: string;
  color?: string;
  format?: 'int' | 'float' | 'percent' | 'duration' | 'compact';
  agg?: 'avg' | 'sum' | 'max' | 'min';
}

export interface CategorySpec {
  label?: string;
  order?: string[];
  colors?: Record<string, string>;
}

export type PanelSpec =
  | { type: 'successRate'; title?: string; height?: number }
  | { type: 'summaryTable'; title?: string; columns?: string[] }
  | { type: 'metricLine'; title?: string; metric: string; secondary?: string; height?: number }
  | { type: 'breakdownLines'; title?: string; source: string; palette?: string; height?: number }
  | { type: 'matrixRows'; title?: string; source: string; palette?: string; outcome?: 'success' | 'failure' }
  | { type: 'matrixHeatmap'; title?: string; source: string; height?: number }
  | { type: 'choiceTimeline'; title?: string; group: string; height?: number }
  | { type: 'spendTable'; title?: string; groups?: string[]; height?: number }
  | { type: 'economyBalance'; title?: string; have: string; need: string; height?: number }
  | { type: 'policyCompare'; title?: string; metric: string; height?: number }
  | { type: 'runsTimeline'; title?: string; metric: string; height?: number }
  | { type: 'leaderboard'; title?: string; dataset: string; valueKey: string; labelKey?: string; height?: number }
  | { type: 'scatter'; title?: string; dataset: string; xKey: string; yKey: string; labelKey?: string; height?: number };

export type PanelType = PanelSpec['type'];

export interface DashboardConfig {
  title: string;
  axis: { label: string; min?: number; max?: number; step?: number };
  outcomes?: { success?: string[]; failure?: string[]; ignore?: string[] };
  repeat?: { mode: 'none' | 'watermark' | 'all' };
  metrics?: MetricSpec[];
  categories?: Record<string, CategorySpec>;
  groups?: Record<string, { label: string; color?: string }>;
  panels?: PanelSpec[];
  sources?: { datasets?: Record<string, string> };
}

/** Пропсы любой панели. Панель сама рендерит Stage и сама рисует "No data". */
export interface PanelProps<S = PanelSpec> {
  spec: S;
  agg: Aggregated;
  config: DashboardConfig;
  width: number;
  height: number;
}

/** Исходы, считающиеся успехом, когда конфиг молчит. */
export const DEFAULT_SUCCESS_OUTCOMES: string[] = ['win', 'victory', 'success'];

/**
 * Минимальный рабочий конфиг для нулевой конфигурации.
 * panels здесь — только ключенезависимое ядро; остальные панели достраивает buildAutoPanels().
 */
export const DEFAULT_CONFIG: DashboardConfig = {
  title: 'BalanceBot',
  axis: { label: 'Unit', step: 1 },
  outcomes: { success: DEFAULT_SUCCESS_OUTCOMES, failure: [], ignore: [] },
  repeat: { mode: 'watermark' },
  metrics: [],
  categories: {},
  groups: {},
  panels: [
    { type: 'successRate', height: 260 },
    { type: 'summaryTable' },
  ],
  sources: { datasets: {} },
};

/**
 * Сливает пользовательский конфиг с дефолтным.
 * Скаляры и массивы замещаются целиком, словари (categories/groups/datasets) — по ключам.
 */
export function mergeConfig(user: Partial<DashboardConfig>): DashboardConfig {
  const src: Partial<DashboardConfig> = user || {};
  const defOutcomes = DEFAULT_CONFIG.outcomes ?? {};
  const defRepeat = DEFAULT_CONFIG.repeat ?? { mode: 'watermark' as const };

  return {
    title: src.title ?? DEFAULT_CONFIG.title,
    axis: { ...DEFAULT_CONFIG.axis, ...(src.axis ?? {}) },
    outcomes: {
      success: src.outcomes?.success ?? defOutcomes.success ?? DEFAULT_SUCCESS_OUTCOMES,
      failure: src.outcomes?.failure ?? defOutcomes.failure ?? [],
      ignore: src.outcomes?.ignore ?? defOutcomes.ignore ?? [],
    },
    repeat: { mode: src.repeat?.mode ?? defRepeat.mode },
    metrics: src.metrics ? [...src.metrics] : [...(DEFAULT_CONFIG.metrics ?? [])],
    categories: { ...(DEFAULT_CONFIG.categories ?? {}), ...(src.categories ?? {}) },
    groups: { ...(DEFAULT_CONFIG.groups ?? {}), ...(src.groups ?? {}) },
    panels: src.panels && src.panels.length ? [...src.panels] : [...(DEFAULT_CONFIG.panels ?? [])],
    sources: {
      datasets: {
        ...(DEFAULT_CONFIG.sources?.datasets ?? {}),
        ...(src.sources?.datasets ?? {}),
      },
    },
  };
}

/** Спека метрики из конфига либо синтетическая по ключу (zero-config). */
export function metricSpecFor(config: DashboardConfig, key: string): MetricSpec {
  const found = (config.metrics ?? []).find((m) => m.key === key);
  if (found) return found;
  return { key, label: humanize(key), format: 'compact', agg: 'avg' };
}

/** Подпись группы choices/spend из конфига либо сам ключ группы. */
export function groupLabel(config: DashboardConfig, group: string): string {
  return config.groups?.[group]?.label ?? humanize(group);
}

/** Подпись категории палитры из конфига либо очеловеченный ключ. */
export function categoryLabel(config: DashboardConfig, palette: string): string {
  return config.categories?.[palette]?.label ?? humanize(palette);
}

/** Классификация исхода по конфигу. ignore -> запись выбрасывается целиком. */
export function classifyOutcome(config: DashboardConfig, outcome: string): 'success' | 'failure' | 'ignore' {
  const o = config.outcomes ?? {};
  const key = String(outcome || '').toLowerCase();
  if ((o.ignore ?? []).some((v) => v.toLowerCase() === key)) return 'ignore';
  if ((o.success ?? DEFAULT_SUCCESS_OUTCOMES).some((v) => v.toLowerCase() === key)) return 'success';
  return 'failure';
}

// snake_case / camelCase -> "Snake case"
function humanize(key: string): string {
  const spaced = String(key)
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const MAX_AUTO_METRIC_PANELS = 8;
const HAVE_KEY_HINTS = ['currency', 'meta_currency', 'gold', 'money', 'balance'];
const NEED_KEY_HINTS = ['needed_total', 'need_total', 'need', 'required', 'cost_total'];

/**
 * Достраивает панели по обнаруженным ключам — то, что делает нулевую конфигурацию рабочей.
 * Вызывается приложением, когда config.panels остался дефолтным.
 */
export function buildAutoPanels(discovered: Aggregated['discovered']): PanelSpec[] {
  const panels: PanelSpec[] = [];
  const metrics = discovered.metrics ?? [];
  const primary = metrics[0];

  // summaryTable уже есть в ядре DEFAULT_CONFIG.panels — колонки она подбирает сама из discovered.
  for (const metric of metrics.slice(0, MAX_AUTO_METRIC_PANELS)) {
    panels.push({ type: 'metricLine', metric, title: humanize(metric), height: 240 });
  }

  for (const source of discovered.breakdowns ?? []) {
    panels.push({ type: 'breakdownLines', source, palette: source, title: humanize(source), height: 280 });
  }

  for (const source of discovered.matrices ?? []) {
    panels.push({ type: 'matrixHeatmap', source, title: `${humanize(source)} (heatmap)`, height: 320 });
    panels.push({ type: 'matrixRows', source, palette: source, title: humanize(source) });
  }

  for (const group of discovered.choiceGroups ?? []) {
    panels.push({ type: 'choiceTimeline', group, title: humanize(group), height: 260 });
  }

  const spendGroups = discovered.spendGroups ?? [];
  if (spendGroups.length) {
    panels.push({ type: 'spendTable', groups: [...spendGroups], height: 380 });
  }

  const stateKeys = discovered.stateKeys ?? [];
  const have = HAVE_KEY_HINTS.find((k) => stateKeys.includes(k));
  const need = NEED_KEY_HINTS.find((k) => stateKeys.includes(k));
  if (have && need) {
    panels.push({ type: 'economyBalance', have, need, title: 'Economy', height: 280 });
  }

  if (primary) {
    if ((discovered.policies ?? []).length > 1) {
      panels.push({ type: 'policyCompare', metric: primary, height: 260 });
    }
    panels.push({ type: 'runsTimeline', metric: primary, height: 260 });
  }

  return panels;
}

/** Полный список панелей: ядро из конфига + авто-панели, если конфиг не задавал свои. */
export function resolvePanels(config: DashboardConfig, discovered: Aggregated['discovered'], userDefined: boolean): PanelSpec[] {
  const base = config.panels ?? [];
  if (userDefined) return base;
  return [...base, ...buildAutoPanels(discovered)];
}
