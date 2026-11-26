// Панель summaryTable: HTML-таблица сводки по оси unit (не Konva).
// Колонки — из spec.columns, иначе первые обнаруженные метрики (нулевая конфигурация).
// Итоговая строка сводит метрики по всем unit: среднее взвешено числом samples.

import { useMemo } from 'react';
import { CHART_THEME, EmptyState } from '@/components/charts';
import { metricSpecFor, type MetricSpec, type PanelProps, type PanelSpec } from '@/types/config';
import type { AggregatedUnit, MetricStat } from '@/utils/aggregate';
import { orderedMetrics } from '@/utils/autoPanels';
import { formatInt, formatValue } from '@/utils/format';
import { successRateColor } from './SuccessRatePanel';

type Spec = Extract<PanelSpec, { type: 'summaryTable' }>;

const MAX_AUTO_COLUMNS = 6;
const DASH = '—';

function sortedUnits(map: unknown): AggregatedUnit[] {
  if (!(map instanceof Map)) return [];
  return (Array.from(map.values()) as AggregatedUnit[])
    .filter((u) => u && Number.isFinite(u.unit))
    .sort((a, b) => a.unit - b.unit);
}

/** Статистика ключа: сначала metrics, затем state_before. */
function statFor(unit: AggregatedUnit, key: string): MetricStat | null {
  const fromMetrics = unit.metrics ? unit.metrics[key] : undefined;
  if (fromMetrics && fromMetrics.samples > 0) return fromMetrics;
  const fromState = unit.stateBefore ? unit.stateBefore[key] : undefined;
  if (fromState && fromState.samples > 0) return fromState;
  return null;
}

/** Свёртка одной ячейки по режиму агрегации; null — данных по ключу нет. */
function cellValue(unit: AggregatedUnit, key: string, mode: MetricSpec['agg']): number | null {
  const stat = statFor(unit, key);
  if (!stat) return null;
  const v = mode === 'sum' ? stat.sum : mode === 'max' ? stat.max : mode === 'min' ? stat.min : stat.avg;
  return Number.isFinite(v) ? v : null;
}

/** Итог по колонке: avg взвешен по samples, sum/max/min сводятся напрямую. */
function totalValue(units: AggregatedUnit[], key: string, mode: MetricSpec['agg']): number | null {
  let sum = 0;
  let samples = 0;
  let max = -Infinity;
  let min = Infinity;
  for (const u of units) {
    const stat = statFor(u, key);
    if (!stat) continue;
    sum += Number.isFinite(stat.sum) ? stat.sum : 0;
    samples += stat.samples;
    if (stat.max > max) max = stat.max;
    if (stat.min < min) min = stat.min;
  }
  if (!samples) return null;
  if (mode === 'sum') return sum;
  if (mode === 'max') return Number.isFinite(max) ? max : null;
  if (mode === 'min') return Number.isFinite(min) ? min : null;
  return sum / samples;
}

export function SummaryTablePanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const units = useMemo(() => sortedUnits(agg.byUnit), [agg]);
  const columns = useMemo(() => {
    const fromSpec = (spec.columns ?? []).filter((c) => typeof c === 'string' && c.length > 0);
    if (fromSpec.length) return fromSpec;
    return orderedMetrics(agg, config).slice(0, MAX_AUTO_COLUMNS);
  }, [spec.columns, agg, config]);

  const title = spec.title ?? 'Summary';
  if (!units.length) return <EmptyState width={width} height={height} title={title} />;

  const axisLabel = config.axis?.label ?? 'Unit';
  const specs = columns.map((key) => ({ key, spec: metricSpecFor(config, key) }));

  const attempts = units.reduce((s, u) => s + u.attempts, 0);
  const successes = units.reduce((s, u) => s + u.successes, 0);
  const overall = attempts ? (successes / attempts) * 100 : 0;

  const headCell = 'px-2 py-1 text-right font-medium whitespace-nowrap';
  const bodyCell = 'px-2 py-1 text-right tabular-nums whitespace-nowrap';

  return (
    <div
      className="rounded-lg border overflow-auto"
      style={{
        width,
        maxHeight: height,
        background: CHART_THEME.frameBg,
        borderColor: CHART_THEME.frameBorder,
      }}
    >
      <div className="px-3 pt-2.5 pb-2">
        <div className="text-[13px] font-bold" style={{ color: CHART_THEME.title }}>
          {title}
        </div>
        <div className="text-[10px]" style={{ color: CHART_THEME.subtitle }}>
          {`${units.length} ${axisLabel.toLowerCase()}s · ${attempts} runs · overall ${overall.toFixed(0)}%`}
        </div>
      </div>

      <table className="w-full text-[11px] border-collapse">
        <thead>
          <tr style={{ color: CHART_THEME.subtitle, borderBottom: `1px solid ${CHART_THEME.frameBorder}` }}>
            <th className="px-2 py-1 text-left font-medium whitespace-nowrap">{axisLabel}</th>
            <th className={headCell}>Runs</th>
            <th className={headCell}>Success</th>
            {specs.map((c) => (
              <th key={c.key} className={headCell}>
                {c.spec.label ?? c.key}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {units.map((u) => (
            <tr
              key={u.unit}
              className="hover:bg-white/5"
              style={{ borderBottom: `1px solid ${CHART_THEME.grid}` }}
            >
              <td className="px-2 py-1 text-left font-bold whitespace-nowrap" style={{ color: CHART_THEME.title }}>
                {u.label || u.unit}
              </td>
              <td className={bodyCell} style={{ color: CHART_THEME.text }}>
                {formatInt(u.attempts)}
              </td>
              <td className={bodyCell} style={{ color: successRateColor(u.successRate) }}>
                {`${u.successRate.toFixed(0)}%`}
              </td>
              {specs.map((c) => {
                const value = cellValue(u, c.key, c.spec.agg);
                return (
                  <td key={c.key} className={bodyCell} style={{ color: value === null ? CHART_THEME.textMuted : CHART_THEME.text }}>
                    {value === null ? DASH : formatValue(value, c.spec.format)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr style={{ borderTop: `1px solid ${CHART_THEME.frameBorder}`, color: CHART_THEME.subtitle }}>
            <td className="px-2 py-1 text-left font-bold whitespace-nowrap">All</td>
            <td className={bodyCell}>{formatInt(attempts)}</td>
            <td className={bodyCell} style={{ color: successRateColor(overall) }}>
              {`${overall.toFixed(0)}%`}
            </td>
            {specs.map((c) => {
              const value = totalValue(units, c.key, c.spec.agg);
              return (
                <td key={c.key} className={bodyCell}>
                  {value === null ? DASH : formatValue(value, c.spec.format)}
                </td>
              );
            })}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
