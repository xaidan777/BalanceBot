// Панель breakdownLines: по линии на каждую категорию разреза breakdowns[source].
// Обобщение EnemyBreakdownChart: категории и их порядок не зашиты в код —
// берутся из данных, а config.categories[palette] лишь уточняет порядок и цвета.

import { useMemo } from 'react';
import { Circle, Group, Layer, Line, Stage } from 'react-konva';
import {
  CHART_THEME,
  ChartAxes,
  ChartFrame,
  ChartLegend,
  EmptyState,
  HoverTracker,
  LEGEND_ROW_HEIGHT,
  computePlotBox,
  legendRowCount,
  linearScale,
  makeIntegerTicks,
  makeLinearTicks,
  niceMax,
  verticalScale,
  type HoverPoint,
  type LegendItem,
} from '@/components/charts';
import type { DashboardConfig, PanelProps, PanelSpec } from '@/types/config';
import type { AggregatedUnit } from '@/utils/aggregate';
import { formatValue, humanizeKey } from '@/utils/format';
import { colorFor } from '@/utils/palette';

type Spec = Extract<PanelSpec, { type: 'breakdownLines' }>;

const LEGEND_GAP = 8;
const MAX_LINES = 12;
const HEADROOM = 1.12;
const HOVER_ROWS = 8;

interface Category {
  key: string;
  label: string;
  color: string;
  total: number;
}

function sortedUnits(map: unknown): AggregatedUnit[] {
  if (!(map instanceof Map)) return [];
  return (Array.from(map.values()) as AggregatedUnit[])
    .filter((u) => u && Number.isFinite(u.unit))
    .sort((a, b) => a.unit - b.unit);
}

/** Значение категории у юнита; отсутствие категории в разрезе = 0. */
function valueAt(unit: AggregatedUnit, source: string, category: string): number {
  const row = unit.breakdowns ? unit.breakdowns[source] : undefined;
  const v = row ? row[category] : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * Категории разреза: сначала порядок из конфига, затем остальные по убыванию суммы.
 * Список режется до MAX_LINES, чтобы легенда и полотно оставались читаемыми.
 */
function collectCategories(
  units: AggregatedUnit[],
  source: string,
  paletteKey: string,
  config: DashboardConfig,
): { visible: Category[]; hidden: number } {
  const totals = new Map<string, number>();
  for (const u of units) {
    const row = u.breakdowns ? u.breakdowns[source] : undefined;
    if (!row) continue;
    for (const [key, raw] of Object.entries(row)) {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
      totals.set(key, (totals.get(key) ?? 0) + raw);
    }
  }
  if (!totals.size) return { visible: [], hidden: 0 };

  const configured = config.categories?.[paletteKey]?.order ?? config.categories?.[source]?.order ?? [];
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const key of configured) {
    if (totals.has(key) && !seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }
  const rest = Array.from(totals.keys())
    .filter((k) => !seen.has(k))
    .sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0));
  ordered.push(...rest);

  const visible = ordered.slice(0, MAX_LINES).map((key) => ({
    key,
    label: humanizeKey(key),
    color: colorFor(key, paletteKey, config),
    total: totals.get(key) ?? 0,
  }));
  return { visible, hidden: Math.max(0, ordered.length - visible.length) };
}

export function BreakdownLinesPanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const units = useMemo(() => sortedUnits(agg.byUnit), [agg]);
  const paletteKey = spec.palette ?? spec.source;
  const { visible, hidden } = useMemo(
    () => collectCategories(units, spec.source, paletteKey, config),
    [units, spec.source, paletteKey, config],
  );

  const title = spec.title ?? humanizeKey(spec.source);
  const first = units[0];
  const last = units[units.length - 1];
  if (!first || !last || !visible.length) {
    return <EmptyState width={width} height={height} title={title} />;
  }

  const axisLabel = config.axis?.label ?? 'Unit';
  const subtitle = hidden
    ? `${visible.length} of ${visible.length + hidden} categories · avg per ${axisLabel.toLowerCase()}`
    : `${visible.length} categories · avg per ${axisLabel.toLowerCase()}`;

  const legendItems: LegendItem[] = visible.map((c) => ({ key: c.key, label: c.label, color: c.color }));
  if (hidden > 0) legendItems.push({ key: '__more', label: `+${hidden} more`, color: CHART_THEME.textMuted });
  const legendW = Math.max(1, width - 28);
  const legendRows = legendRowCount(legendItems, legendW);

  const plot = computePlotBox(width, height, {
    title,
    subtitle,
    xLabel: axisLabel,
    legendRows,
  });

  const xMin = first.unit - 0.5;
  const xMax = last.unit + 0.5;
  const xScale = linearScale(xMin, xMax, 0, plot.width);

  let peak = 0;
  for (const u of units) {
    for (const c of visible) {
      const v = valueAt(u, spec.source, c.key);
      if (v > peak) peak = v;
    }
  }
  const yMax = peak > 0 ? niceMax(peak * HEADROOM, 4) : 1;
  const yScale = verticalScale(0, yMax, plot.height);

  const step = Math.max(1, Math.round(config.axis?.step ?? 1));
  const xTicks = makeIntegerTicks(first.unit, last.unit).filter((t) => (t.value - first.unit) % step === 0);
  const yTicks = makeLinearTicks(0, yMax, 5);

  // Один hover-узел на unit: список ненулевых категорий по убыванию.
  const hoverPoints: HoverPoint[] = units.map((u) => {
    const rows = visible
      .map((c) => ({ label: c.label, value: valueAt(u, spec.source, c.key) }))
      .filter((r) => r.value !== 0)
      .sort((a, b) => b.value - a.value);
    const shown = rows.slice(0, HOVER_ROWS).map((r) => `${r.label}: ${formatValue(r.value)}`);
    if (rows.length > HOVER_ROWS) shown.push(`… +${rows.length - HOVER_ROWS}`);
    const top = rows.length ? rows[0]!.value : 0;
    return {
      x: plot.x + xScale(u.unit),
      y: plot.y + yScale(top),
      radius: Math.max(26, plot.width / units.length / 1.2),
      label: [`${axisLabel} ${u.label || u.unit}`, ...(shown.length ? shown : ['—'])].join('\n'),
    };
  });

  return (
    <HoverTracker width={width} height={height} points={hoverPoints}>
      <Stage width={width} height={height}>
        <Layer>
          <ChartFrame x={0} y={0} width={width} height={height} title={title} subtitle={subtitle}>
            <ChartLegend
              x={14}
              y={plot.y - LEGEND_GAP - legendRows * LEGEND_ROW_HEIGHT}
              width={legendW}
              items={legendItems}
            />
            <Group x={plot.x} y={plot.y}>
              <ChartAxes
                x={0}
                y={0}
                width={plot.width}
                height={plot.height}
                xTicks={xTicks}
                yTicks={yTicks}
                xMin={xMin}
                xMax={xMax}
                yMin={0}
                yMax={yMax}
                xLabel={axisLabel}
              />
              {visible.map((c) => {
                const points: number[] = [];
                for (const u of units) points.push(xScale(u.unit), yScale(valueAt(u, spec.source, c.key)));
                return (
                  <Group key={c.key} listening={false}>
                    <Line points={points} stroke={c.color} strokeWidth={1.8} tension={0.1} />
                    {units.map((u) => (
                      <Circle
                        key={`${c.key}-${u.unit}`}
                        x={xScale(u.unit)}
                        y={yScale(valueAt(u, spec.source, c.key))}
                        radius={2.5}
                        fill={c.color}
                      />
                    ))}
                  </Group>
                );
              })}
            </Group>
          </ChartFrame>
        </Layer>
      </Stage>
    </HoverTracker>
  );
}
