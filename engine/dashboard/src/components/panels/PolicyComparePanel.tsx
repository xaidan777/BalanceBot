// Панель policyCompare: сравнение политик бота по одной метрике.
// Обобщение StrategyChart: столбец среднего + усы std + подпись n, плюс колонка successRate
// на правой оси. Считается по rawRuns (метрика задаётся спекой), agg.policyStats — фолбэк.

import { useMemo } from 'react';
import { Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import {
  CHART_THEME,
  ChartAxes,
  ChartFrame,
  EmptyState,
  HoverTracker,
  computePlotBox,
  makeLinearTicks,
  niceMax,
  verticalScale,
  type HoverPoint,
} from '@/components/charts';
import { classifyOutcome, metricSpecFor, type DashboardConfig, type PanelProps, type PanelSpec } from '@/types/config';
import type { RunRecord } from '@/types/balancelog';
import { UNKNOWN_POLICY, type Aggregated } from '@/utils/aggregate';
import { formatValue } from '@/utils/format';
import { colorFor } from '@/utils/palette';

type Spec = Extract<PanelSpec, { type: 'policyCompare' }>;

const RATE_COLOR = '#bab0ac';
const RIGHT_GUTTER = 44;
const HEADROOM = 1.12;
const MAX_GROUP_W = 76;

interface Row {
  policy: string;
  /** Сколько прогонов дали значение метрики (основание для avg/std). */
  count: number;
  /** Сколько прогонов политики учтено в winrate (ignore-исходы исключены). */
  attempts: number;
  avg: number;
  std: number;
  successRate: number;
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function deviation(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / values.length);
}

/** Сводка по политикам из сырых прогонов: avg/std метрики + доля успеха. */
function rowsFromRuns(runs: RunRecord[], metric: string, config: DashboardConfig): Row[] {
  const acc = new Map<string, { values: number[]; attempts: number; successes: number }>();
  for (const run of runs) {
    if (!run) continue;
    const outcome = classifyOutcome(config, run.outcome);
    if (outcome === 'ignore') continue;
    const key = run.policy || UNKNOWN_POLICY;
    let bucket = acc.get(key);
    if (!bucket) {
      bucket = { values: [], attempts: 0, successes: 0 };
      acc.set(key, bucket);
    }
    bucket.attempts += 1;
    if (outcome === 'success') bucket.successes += 1;
    const raw = run.metrics ? run.metrics[metric] : undefined;
    if (typeof raw === 'number' && Number.isFinite(raw)) bucket.values.push(raw);
  }

  return Array.from(acc.entries()).map(([policy, b]) => ({
    policy,
    count: b.values.length,
    attempts: b.attempts,
    avg: mean(b.values),
    std: deviation(b.values),
    successRate: b.attempts ? (b.successes / b.attempts) * 100 : 0,
  }));
}

function buildRows(agg: Aggregated, metric: string, config: DashboardConfig): Row[] {
  const runs = Array.isArray(agg.rawRuns) ? agg.rawRuns : [];
  const rows = runs.length ? rowsFromRuns(runs, metric, config) : [];
  const source: Row[] = rows.length
    ? rows
    : (agg.policyStats ?? []).map((s) => ({
        policy: s.policy,
        count: s.count,
        attempts: s.count,
        avg: s.avg,
        std: s.std,
        successRate: s.successRate,
      }));
  return source
    .filter((r) => r.attempts > 0 || r.count > 0)
    .sort((a, b) => b.avg - a.avg || b.count - a.count || a.policy.localeCompare(b.policy));
}

export function PolicyComparePanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const rows = useMemo(() => buildRows(agg, spec.metric, config), [agg, spec.metric, config]);
  const metricSpec = metricSpecFor(config, spec.metric);

  const title = spec.title ?? `Policies by ${(metricSpec.label ?? spec.metric).toLowerCase()}`;
  if (!rows.length) return <EmptyState width={width} height={height} title={title} />;

  const totalRuns = rows.reduce((s, r) => s + r.attempts, 0);
  const subtitle = `${rows.length} policies · ${totalRuns} runs · whiskers = std, gray = success %`;

  const plot = computePlotBox(width, height, {
    title,
    subtitle,
    rightGutter: RIGHT_GUTTER,
  });

  let hi = 0;
  let lo = 0;
  for (const r of rows) {
    if (r.avg + r.std > hi) hi = r.avg + r.std;
    if (r.avg - r.std < lo) lo = r.avg - r.std;
  }
  const yMax = hi > 0 ? niceMax(hi * HEADROOM, 4) : 1;
  const yMin = lo < 0 ? -niceMax(-lo * HEADROOM, 4) : 0;
  const yScale = verticalScale(yMin, yMax, plot.height);
  const yScaleRate = verticalScale(0, 100, plot.height);
  const base = yScale(Math.max(yMin, 0));

  const yTicks = makeLinearTicks(yMin, yMax, 5);
  const rateTicks = makeLinearTicks(0, 100, 4);

  const slotW = plot.width / rows.length;
  const groupW = Math.min(MAX_GROUP_W, slotW * 0.6);
  const barW = Math.max(4, groupW / 2 - 3);

  const centerFor = (i: number) => i * slotW + slotW / 2;

  const hoverPoints: HoverPoint[] = rows.map((r, i) => ({
    x: plot.x + centerFor(i),
    y: plot.y + yScale(r.avg),
    radius: Math.max(groupW, 30),
    label: [
      r.policy,
      `${metricSpec.label ?? spec.metric}: ${formatValue(r.avg, metricSpec.format)}`,
      `std: ${formatValue(r.std, metricSpec.format)}`,
      `samples: ${r.count}`,
      `success: ${r.successRate.toFixed(1)}% of ${r.attempts}`,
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
                xTicks={[]}
                yTicks={yTicks}
                xMin={0}
                xMax={1}
                yMin={yMin}
                yMax={yMax}
              />
              {rateTicks.map((t, i) => (
                <Text
                  key={`rt-${i}`}
                  x={plot.width + 6}
                  y={yScaleRate(t.value) - 6}
                  width={RIGHT_GUTTER - 8}
                  text={`${t.label}%`}
                  fontSize={10}
                  fill={RATE_COLOR}
                  listening={false}
                />
              ))}
              {rows.map((r, i) => {
                const cx = centerFor(i);
                const color = colorFor(r.policy, 'policies', config);
                const metricX = cx - barW - 2;
                const rateX = cx + 2;
                const top = yScale(r.avg);
                const topRate = yScaleRate(r.successRate);
                const whiskerX = metricX + barW / 2;
                return (
                  <Group key={r.policy} listening={false}>
                    <Rect
                      x={metricX}
                      y={Math.min(top, base)}
                      width={barW}
                      height={Math.max(1, Math.abs(base - top))}
                      fill={color}
                      opacity={0.85}
                      cornerRadius={3}
                    />
                    <Rect
                      x={rateX}
                      y={topRate}
                      width={barW}
                      height={Math.max(1, plot.height - topRate)}
                      fill={RATE_COLOR}
                      opacity={0.4}
                      cornerRadius={3}
                    />
                    {r.std > 0 ? (
                      <Group>
                        <Line
                          points={[whiskerX, yScale(r.avg - r.std), whiskerX, yScale(r.avg + r.std)]}
                          stroke={CHART_THEME.text}
                          strokeWidth={1.2}
                        />
                        <Line
                          points={[whiskerX - 5, yScale(r.avg + r.std), whiskerX + 5, yScale(r.avg + r.std)]}
                          stroke={CHART_THEME.text}
                          strokeWidth={1.2}
                        />
                        <Line
                          points={[whiskerX - 5, yScale(r.avg - r.std), whiskerX + 5, yScale(r.avg - r.std)]}
                          stroke={CHART_THEME.text}
                          strokeWidth={1.2}
                        />
                      </Group>
                    ) : null}
                    <Text
                      x={cx - slotW / 2}
                      y={Math.min(top, topRate) - 26}
                      width={slotW}
                      align="center"
                      text={formatValue(r.avg, metricSpec.format)}
                      fontSize={11}
                      fontStyle="bold"
                      fill={CHART_THEME.title}
                    />
                    <Text
                      x={cx - slotW / 2}
                      y={Math.min(top, topRate) - 13}
                      width={slotW}
                      align="center"
                      text={`n=${r.count} · ${Math.round(r.successRate)}%`}
                      fontSize={9}
                      fill={CHART_THEME.textMuted}
                    />
                    <Text
                      x={cx - slotW / 2}
                      y={plot.height + 4}
                      width={slotW}
                      align="center"
                      text={r.policy}
                      fontSize={11}
                      fill={color}
                      wrap="none"
                      ellipsis
                    />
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
