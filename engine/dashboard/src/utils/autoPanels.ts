// Автопостроение состава панелей по обнаруженным в логах ключам.
// Используется, когда пользователь не задал свой config.panels (нулевая конфигурация):
// набор выводится из Aggregated.discovered, а config влияет только на подписи, порядок и палитры.
// Доменных словарей здесь нет — любые ключи приходят из BalanceLog.

import type { Aggregated } from '@/utils/aggregate';
import type { DashboardConfig, PanelSpec } from '@/types/config';
import { categoryLabel, groupLabel, metricSpecFor } from '@/types/config';

const MAX_METRIC_PANELS = 8;
const MAX_SUMMARY_COLUMNS = 6;

// Подсказки для economyBalance: чем платим (have) и сколько нужно (need).
const HAVE_KEY_HINTS = ['currency', 'meta_currency', 'gold', 'money', 'balance', 'have'];
const NEED_KEY_HINTS = ['needed_total', 'need_total', 'needed', 'required', 'cost_total', 'need'];

/** Метрики в порядке конфига, затем все прочие обнаруженные. */
export function orderedMetrics(agg: Aggregated, config: DashboardConfig): string[] {
  const discovered = agg.discovered?.metrics ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const spec of config.metrics ?? []) {
    if (!seen.has(spec.key) && discovered.includes(spec.key)) {
      seen.add(spec.key);
      out.push(spec.key);
    }
  }
  for (const key of discovered) {
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/** Подпись метрики: из конфига либо очеловеченный ключ. */
function metricLabel(config: DashboardConfig, key: string): string {
  return metricSpecFor(config, key).label ?? key;
}

/** Первый ключ state_before, попавший в список подсказок. */
function pickStateKey(stateKeys: string[], hints: string[]): string | undefined {
  return hints.find((h) => stateKeys.includes(h));
}

/**
 * Дефолтный набор панелей по обнаруженным ключам.
 * Порядок: исходы -> сводка -> метрики -> разрезы -> матрицы -> выборы -> покупки -> экономика -> политики -> прогресс.
 */
export function autoPanels(agg: Aggregated, config: DashboardConfig): PanelSpec[] {
  const discovered = agg.discovered;
  const axisLabel = config.axis?.label ?? 'Unit';
  const metrics = orderedMetrics(agg, config);
  const panels: PanelSpec[] = [];

  panels.push({ type: 'successRate', title: `Success rate by ${axisLabel.toLowerCase()}`, height: 260 });
  panels.push({
    type: 'summaryTable',
    title: 'Summary',
    columns: metrics.slice(0, MAX_SUMMARY_COLUMNS),
  });

  for (const metric of metrics.slice(0, MAX_METRIC_PANELS)) {
    panels.push({ type: 'metricLine', metric, title: metricLabel(config, metric), height: 240 });
  }

  for (const source of discovered?.breakdowns ?? []) {
    panels.push({
      type: 'breakdownLines',
      source,
      palette: source,
      title: categoryLabel(config, source),
      height: 280,
    });
  }

  for (const source of discovered?.matrices ?? []) {
    const label = categoryLabel(config, source);
    panels.push({ type: 'matrixHeatmap', source, title: `${label} (heatmap)`, height: 320 });
    panels.push({ type: 'matrixRows', source, palette: source, title: label });
  }

  for (const group of discovered?.choiceGroups ?? []) {
    panels.push({ type: 'choiceTimeline', group, title: groupLabel(config, group), height: 260 });
  }

  const spendGroups = discovered?.spendGroups ?? [];
  if (spendGroups.length) {
    panels.push({ type: 'spendTable', title: 'Spend before run', groups: [...spendGroups], height: 380 });
  }

  const stateKeys = discovered?.stateKeys ?? [];
  const have = pickStateKey(stateKeys, HAVE_KEY_HINTS);
  const need = pickStateKey(stateKeys, NEED_KEY_HINTS);
  if (have && need) {
    panels.push({ type: 'economyBalance', have, need, title: 'Economy balance', height: 280 });
  }

  const primary = metrics[0];
  if (primary) {
    if ((discovered?.policies ?? []).length > 1) {
      panels.push({
        type: 'policyCompare',
        metric: primary,
        title: `Policies by ${metricLabel(config, primary).toLowerCase()}`,
        height: 260,
      });
    }
    panels.push({
      type: 'runsTimeline',
      metric: primary,
      title: `${metricLabel(config, primary)} over run progress`,
      height: 260,
    });
  }

  return panels;
}
