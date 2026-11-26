// Панель successRate: доля успешных прогонов по оси unit.
// Обобщение WinRateChart: столбец на unit, цвет по порогам 70/40, подпись числа попыток.
// attempts/successes приходят из агрегата уже посчитанными ДО фильтра repeat.

import { useMemo } from 'react';
import { Group, Layer, Rect, Stage, Text } from 'react-konva';
import {
  CHART_THEME,
  ChartAxes,
  ChartFrame,
  EmptyState,
  HoverTracker,
  computePlotBox,
  linearScale,
  makeIntegerTicks,
  makeLinearTicks,
  verticalScale,
  type HoverPoint,
} from '@/components/charts';
import type { PanelProps, PanelSpec } from '@/types/config';
import type { AggregatedUnit } from '@/utils/aggregate';

type Spec = Extract<PanelSpec, { type: 'successRate' }>;

// Пороговые цвета доли успеха (совпадают с tailwind success/warning/failure каркаса).
const RATE_HIGH = '#59a14f';
const RATE_MID = '#edc948';
const RATE_LOW = '#e15759';

const MAX_BAR_W = 28;
const MIN_BAR_W = 3;

/** Цвет столбца по порогам: >=70 успех, >=40 предупреждение, ниже провал. */
export function successRateColor(rate: number): string {
  if (rate >= 70) return RATE_HIGH;
  if (rate >= 40) return RATE_MID;
  return RATE_LOW;
}

/** Юниты агрегата в порядке возрастания unit; только те, где были попытки. */
function sortedUnits(map: unknown): AggregatedUnit[] {
  if (!(map instanceof Map)) return [];
  return (Array.from(map.values()) as AggregatedUnit[])
    .filter((u) => u && Number.isFinite(u.unit) && u.attempts > 0)
    .sort((a, b) => a.unit - b.unit);
}

export function SuccessRatePanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const units = useMemo(() => sortedUnits(agg.byUnit), [agg]);

  const title = spec.title ?? 'Success rate';
  const first = units[0];
  const last = units[units.length - 1];
  if (!first || !last) return <EmptyState width={width} height={height} title={title} />;

  const attempts = units.reduce((s, u) => s + u.attempts, 0);
  const successes = units.reduce((s, u) => s + u.successes, 0);
  const overall = attempts ? (successes / attempts) * 100 : 0;
  const subtitle = `${successes}/${attempts} runs · overall ${overall.toFixed(0)}%`;

  const axisLabel = config.axis?.label ?? 'Unit';
  const plot = computePlotBox(width, height, {
    title,
    subtitle,
    xLabel: axisLabel,
    yTickChars: 4,
  });

  const xMin = first.unit - 0.5;
  const xMax = last.unit + 0.5;
  const xScale = linearScale(xMin, xMax, 0, plot.width);
  const yScale = verticalScale(0, 100, plot.height);

  // Шаг тиков оси берём из конфига, прореживание внутри makeIntegerTicks.
  const step = Math.max(1, Math.round(config.axis?.step ?? 1));
  const xTicks = makeIntegerTicks(first.unit, last.unit).filter((t) => (t.value - first.unit) % step === 0);
  const yTicks = makeLinearTicks(0, 100, 5);

  const slot = plot.width / units.length;
  const barW = Math.max(MIN_BAR_W, Math.min(MAX_BAR_W, slot * 0.7));
  const showCounts = barW >= 16;

  const hoverPoints: HoverPoint[] = units.map((u) => ({
    x: plot.x + xScale(u.unit),
    y: plot.y + yScale(u.successRate / 2),
    radius: Math.max(barW, 22),
    label: [
      `${axisLabel} ${u.label || u.unit}`,
      `success: ${u.successes} / ${u.attempts}`,
      `failure: ${u.failures}`,
      `rate: ${u.successRate.toFixed(1)}%`,
    ].join('\n'),
  }));

  return (
    <HoverTracker width={width} height={height} points={hoverPoints}>
      <Stage width={width} height={height}>
        <Layer>
          <ChartFrame x={0} y={0} width={width} height={height} title={title} subtitle={subtitle}>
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
                yMax={100}
                xLabel={axisLabel}
              />
              {units.map((u) => {
                const top = yScale(u.successRate);
                const x = xScale(u.unit) - barW / 2;
                return (
                  <Group key={u.unit}>
                    <Rect
                      x={x}
                      y={top}
                      width={barW}
                      height={Math.max(0, plot.height - top)}
                      fill={successRateColor(u.successRate)}
                      opacity={0.85}
                      cornerRadius={2}
                    />
                    <Text
                      x={x - 10}
                      y={top - 13}
                      width={barW + 20}
                      align="center"
                      text={`${Math.round(u.successRate)}%`}
                      fontSize={9}
                      fill={CHART_THEME.text}
                    />
                    {showCounts ? (
                      <Text
                        x={x - 10}
                        y={top - 24}
                        width={barW + 20}
                        align="center"
                        text={`n=${u.attempts}`}
                        fontSize={8}
                        fill={CHART_THEME.textMuted}
                      />
                    ) : null}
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
