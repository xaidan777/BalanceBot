// Панель metricLine: линия агрегированной метрики по оси unit + опциональная вторая метрика.
// Обобщение TearsChart: любой его вариант выражается спекой { metric, secondary }
// (minerals/enemies/kills/time -> metric, total+rewarded -> metric + secondary на правой оси).
// Значение берётся из metrics[key], а если такого ключа нет — из state_before[key].

import { useMemo } from 'react';
import { Circle, Group, Layer, Line, Stage, Text } from 'react-konva';
import {
  CHART_THEME,
  ChartAxes,
  ChartFrame,
  ChartLegend,
  EmptyState,
  HoverTracker,
  LEGEND_ROW_HEIGHT,
  computePlotBox,
  extent,
  legendRowCount,
  linearScale,
  makeIntegerTicks,
  makeLinearTicks,
  niceMax,
  verticalScale,
  type HoverPoint,
  type LegendItem,
} from '@/components/charts';
import { metricSpecFor, type MetricSpec, type PanelProps, type PanelSpec } from '@/types/config';
import type { AggregatedUnit, MetricStat } from '@/utils/aggregate';
import { formatValue } from '@/utils/format';
import { colorFor } from '@/utils/palette';

type Spec = Extract<PanelSpec, { type: 'metricLine' }>;

const LEGEND_GAP = 8;
const RIGHT_GUTTER = 46;
const HEADROOM = 1.12;

interface Point {
  unit: number;
  label: string;
  value: number;
  samples: number;
}

interface Series {
  key: string;
  spec: MetricSpec;
  color: string;
  points: Point[];
}

function sortedUnits(map: unknown): AggregatedUnit[] {
  if (!(map instanceof Map)) return [];
  return (Array.from(map.values()) as AggregatedUnit[])
    .filter((u) => u && Number.isFinite(u.unit))
    .sort((a, b) => a.unit - b.unit);
}

/** Свёртка MetricStat по режиму агрегации из спеки метрики. */
export function statValue(stat: MetricStat, mode: MetricSpec['agg']): number {
  const v = mode === 'sum' ? stat.sum : mode === 'max' ? stat.max : mode === 'min' ? stat.min : stat.avg;
  return Number.isFinite(v) ? v : 0;
}

/** Статистика ключа: сначала metrics, затем state_before (экономические ключи). */
function statFor(unit: AggregatedUnit, key: string): MetricStat | null {
  const fromMetrics = unit.metrics ? unit.metrics[key] : undefined;
  if (fromMetrics && fromMetrics.samples > 0) return fromMetrics;
  const fromState = unit.stateBefore ? unit.stateBefore[key] : undefined;
  if (fromState && fromState.samples > 0) return fromState;
  return null;
}

function buildSeries(units: AggregatedUnit[], key: string, config: PanelProps<Spec>['config']): Series {
  const spec = metricSpecFor(config, key);
  const points: Point[] = [];
  for (const u of units) {
    const stat = statFor(u, key);
    if (!stat) continue;
    points.push({
      unit: u.unit,
      label: u.label || String(u.unit),
      value: statValue(stat, spec.agg),
      samples: stat.samples,
    });
  }
  return {
    key,
    spec,
    color: spec.color ?? colorFor(key, 'metrics', config),
    points,
  };
}

/** Домен Y с запасом сверху; отрицательные значения раскрывают нижнюю границу. */
function domainFor(values: number[]): { min: number; max: number } {
  const ex = extent(values);
  const hi = Math.max(0, ex.max);
  const lo = Math.min(0, ex.min);
  return {
    min: lo < 0 ? -niceMax(-lo * HEADROOM, 4) : 0,
    max: hi > 0 ? niceMax(hi * HEADROOM, 4) : 1,
  };
}

export function MetricLinePanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const units = useMemo(() => sortedUnits(agg.byUnit), [agg]);
  const primary = useMemo(() => buildSeries(units, spec.metric, config), [units, spec.metric, config]);
  const secondary = useMemo(
    () => (spec.secondary ? buildSeries(units, spec.secondary, config) : null),
    [units, spec.secondary, config],
  );

  const title = spec.title ?? primary.spec.label ?? spec.metric;
  const first = units[0];
  const last = units[units.length - 1];
  if (!first || !last || !primary.points.length) {
    return <EmptyState width={width} height={height} title={title} />;
  }

  const hasSecondary = !!secondary && secondary.points.length > 0;
  const mode = primary.spec.agg ?? 'avg';
  const axisLabel = config.axis?.label ?? 'Unit';
  const subtitle = `${mode} per ${axisLabel.toLowerCase()} · ${primary.points.length} points`;

  const legendItems: LegendItem[] = hasSecondary && secondary
    ? [
        { key: primary.key, label: primary.spec.label ?? primary.key, color: primary.color },
        { key: secondary.key, label: `${secondary.spec.label ?? secondary.key} →`, color: secondary.color },
      ]
    : [];
  const legendW = Math.max(1, width - 28);
  const legendRows = legendItems.length ? legendRowCount(legendItems, legendW) : 0;

  const plot = computePlotBox(width, height, {
    title,
    subtitle,
    xLabel: axisLabel,
    legendRows,
    rightGutter: hasSecondary ? RIGHT_GUTTER : 0,
  });

  const xMin = first.unit - 0.5;
  const xMax = last.unit + 0.5;
  const xScale = linearScale(xMin, xMax, 0, plot.width);

  const dom = domainFor(primary.points.map((p) => p.value));
  const yScale = verticalScale(dom.min, dom.max, plot.height);

  const domSec = hasSecondary && secondary ? domainFor(secondary.points.map((p) => p.value)) : null;
  const yScaleSec = domSec ? verticalScale(domSec.min, domSec.max, plot.height) : null;

  const step = Math.max(1, Math.round(config.axis?.step ?? 1));
  const xTicks = makeIntegerTicks(first.unit, last.unit).filter((t) => (t.value - first.unit) % step === 0);
  const yTicks = makeLinearTicks(dom.min, dom.max, 5);
  const yTicksSec = domSec ? makeLinearTicks(domSec.min, domSec.max, 5) : [];

  const linePoints = (points: Point[], scale: (v: number) => number): number[] => {
    const out: number[] = [];
    for (const p of points) out.push(xScale(p.unit), scale(p.value));
    return out;
  };

  const fmt = (value: number, s: MetricSpec) => formatValue(value, s.format);

  const hoverPoints: HoverPoint[] = primary.points.map((p) => {
    const lines = [`${axisLabel} ${p.label}`, `${primary.spec.label ?? primary.key}: ${fmt(p.value, primary.spec)}`];
    if (secondary) {
      const match = secondary.points.find((s) => s.unit === p.unit);
      if (match) lines.push(`${secondary.spec.label ?? secondary.key}: ${fmt(match.value, secondary.spec)}`);
    }
    lines.push(`samples: ${p.samples}`);
    return {
      x: plot.x + xScale(p.unit),
      y: plot.y + yScale(p.value),
      radius: 22,
      label: lines.join('\n'),
    };
  });

  if (hasSecondary && secondary && yScaleSec) {
    for (const p of secondary.points) {
      hoverPoints.push({
        x: plot.x + xScale(p.unit),
        y: plot.y + yScaleSec(p.value),
        radius: 18,
        label: `${axisLabel} ${p.label}\n${secondary.spec.label ?? secondary.key}: ${fmt(p.value, secondary.spec)}`,
      });
    }
  }

  return (
    <HoverTracker width={width} height={height} points={hoverPoints}>
      <Stage width={width} height={height}>
        <Layer>
          <ChartFrame x={0} y={0} width={width} height={height} title={title} subtitle={subtitle}>
            {legendItems.length ? (
              <ChartLegend
                x={14}
                y={plot.y - LEGEND_GAP - legendRows * LEGEND_ROW_HEIGHT}
                width={legendW}
                items={legendItems}
              />
            ) : null}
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
                yMin={dom.min}
                yMax={dom.max}
                xLabel={axisLabel}
              />
              {hasSecondary && secondary && yScaleSec ? (
                <Group>
                  <Line
                    points={linePoints(secondary.points, yScaleSec)}
                    stroke={secondary.color}
                    strokeWidth={2}
                    tension={0.1}
                    dash={[6, 4]}
                    listening={false}
                  />
                  {secondary.points.map((p) => (
                    <Circle
                      key={`s-${p.unit}`}
                      x={xScale(p.unit)}
                      y={yScaleSec(p.value)}
                      radius={3}
                      fill={secondary.color}
                      listening={false}
                    />
                  ))}
                  {yTicksSec.map((t, i) => (
                    <Text
                      key={`st-${i}`}
                      x={plot.width + 6}
                      y={yScaleSec(t.value) - 6}
                      width={RIGHT_GUTTER - 8}
                      text={t.label}
                      fontSize={10}
                      fill={secondary.color}
                      listening={false}
                    />
                  ))}
                </Group>
              ) : null}
              <Line
                points={linePoints(primary.points, yScale)}
                stroke={primary.color}
                strokeWidth={2}
                tension={0.1}
                listening={false}
              />
              {primary.points.map((p) => (
                <Circle
                  key={`p-${p.unit}`}
                  x={xScale(p.unit)}
                  y={yScale(p.value)}
                  radius={3.5}
                  fill={primary.color}
                  stroke={CHART_THEME.frameBg}
                  strokeWidth={1}
                  listening={false}
                />
              ))}
            </Group>
          </ChartFrame>
        </Layer>
      </Stage>
    </HoverTracker>
  );
}
