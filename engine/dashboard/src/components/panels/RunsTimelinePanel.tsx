// runsTimeline: кривые прогресса прогонов. X = % пройденного цикла кампании,
// Y = значение метрики. Одна линия = один цикл прохождения (agg.runsTimeline).

import { useMemo } from 'react';
import { Circle, Group, Layer, Line, Stage, Text } from 'react-konva';
import { ChartAxes, ChartFrame, HoverTracker, makeLinearTicks, type HoverPoint } from '@/components/charts';
import { formatValue } from '@/utils/palette';
import { metricSpecFor, type PanelProps, type PanelSpec } from '@/types/config';
import type { RunPoint } from '@/utils/aggregate';
import { EmptyState, UI } from './panelUtils';

type Spec = Extract<PanelSpec, { type: 'runsTimeline' }>;

const PAD_L = 58;
const PAD_R = 20;
const PAD_T = 48;
const PAD_B = 44;

/** Цвет цикла: детерминированный разброс по кругу оттенков. */
function cycleColor(index: number, total: number): string {
  const hue = Math.round((index * 360) / Math.max(1, total));
  return `hsl(${hue}, 52%, 62%)`;
}

export function RunsTimelinePanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const mSpec = metricSpecFor(config, spec.metric);
  const metricLabel = mSpec.label ?? spec.metric;
  const title = spec.title ?? `${metricLabel} progress`;

  // Значение точки берём из сырого прогона по (unit + recorded_at); фолбэк — value самой точки.
  const byRun = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of agg.rawRuns ?? []) {
      const v = r.metrics?.[spec.metric];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      map.set(`${r.unit}|${r.recorded_at ?? ''}`, v);
    }
    return map;
  }, [agg.rawRuns, spec.metric]);

  const cycles = useMemo(() => {
    const valueOf = (p: RunPoint) => byRun.get(`${p.unit}|${p.recordedAt ?? ''}`) ?? p.value ?? 0;
    return (agg.runsTimeline ?? [])
      .map((run) =>
        [...run]
          .sort((a, b) => a.progressPercent - b.progressPercent)
          .map((p) => ({ ...p, v: valueOf(p) })),
      )
      .filter((run) => run.length > 0);
  }, [agg.runsTimeline, byRun]);

  const w = width - PAD_L - PAD_R;
  const h = height - PAD_T - PAD_B;
  if (!cycles.length || w <= 20 || h <= 20) {
    return <EmptyState width={width} height={Math.max(140, height)} title={title} message="No complete cycles" />;
  }

  const maxY = Math.max(1, ...cycles.flatMap((run) => run.map((p) => p.v)));
  const xScale = (v: number) => (Math.max(0, Math.min(100, v)) / 100) * w;
  const yScale = (v: number) => h - (v / maxY) * h;
  const fmt = (v: number) => formatValue(v, mSpec.format);

  const hoverPoints: HoverPoint[] = [];
  cycles.forEach((run, ci) => {
    run.forEach((p) => {
      hoverPoints.push({
        x: PAD_L + xScale(p.progressPercent),
        y: PAD_T + yScale(p.v),
        radius: 20,
        label: [
          `cycle #${ci + 1} · ${config.axis.label} ${p.unit}`,
          `progress: ${p.progressPercent.toFixed(0)}%`,
          `${metricLabel}: ${fmt(p.v)}`,
        ].join('\n'),
      });
    });
  });

  return (
    <HoverTracker width={width} height={height} points={hoverPoints}>
      <Stage width={width} height={height}>
        <Layer>
          <ChartFrame
            x={0}
            y={0}
            width={width}
            height={height}
            title={title}
            subtitle={`X = % of a full cycle · ${cycles.length} cycle${cycles.length === 1 ? '' : 's'}`}
          >
            <Group x={PAD_L} y={PAD_T}>
              <ChartAxes
                x={0}
                y={0}
                width={w}
                height={h}
                xTicks={[0, 25, 50, 75, 100].map((v) => ({ value: v, label: `${v}%` }))}
                yTicks={makeLinearTicks(0, maxY, 5)}
                xMin={0}
                xMax={100}
                yMin={0}
                yMax={maxY}
                xLabel="Cycle progress"
                yLabel={metricLabel}
                color={UI.axis}
                gridColor={UI.grid}
              />
              {cycles.map((run, ci) => {
                const color = cycleColor(ci, cycles.length);
                const pts: number[] = [];
                run.forEach((p) => pts.push(xScale(p.progressPercent), yScale(p.v)));
                return (
                  <Group key={ci}>
                    {pts.length >= 4 && <Line points={pts} stroke={color} strokeWidth={2} tension={0.1} />}
                    {run.map((p, i) => (
                      <Circle
                        key={i}
                        x={xScale(p.progressPercent)}
                        y={yScale(p.v)}
                        radius={3}
                        fill={color}
                        stroke={UI.frameBg}
                        strokeWidth={0.5}
                      />
                    ))}
                  </Group>
                );
              })}
            </Group>

            {/* Легенда циклов — компактной строкой */}
            <Group x={PAD_L} y={height - 18}>
              {cycles.slice(0, 8).map((run, ci) => (
                <Group key={ci} x={ci * 78}>
                  <Line points={[0, 5, 12, 5]} stroke={cycleColor(ci, cycles.length)} strokeWidth={2} />
                  <Text x={16} y={0} text={`#${ci + 1} (${run.length})`} fontSize={9} fill={UI.muted} />
                </Group>
              ))}
              {cycles.length > 8 && (
                <Text x={8 * 78} y={0} text={`+${cycles.length - 8}`} fontSize={9} fill={UI.muted} />
              )}
            </Group>
          </ChartFrame>
        </Layer>
      </Stage>
    </HoverTracker>
  );
}
