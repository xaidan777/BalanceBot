// scatter: точечная диаграмма x/y по внешнему датасету.
// Общая шкала для обеих осей + диагональ y = x, чтобы отклонение читалось глазом.

import { useMemo } from 'react';
import { Circle, Group, Layer, Line, Stage, Text } from 'react-konva';
import { ChartAxes, ChartFrame, HoverTracker, makeLinearTicks, type HoverPoint } from '@/components/charts';
import { colorFor } from '@/utils/palette';
import type { PanelProps, PanelSpec } from '@/types/config';
import {
  EmptyState,
  UI,
  compact,
  ellipsize,
  rowFields,
  rowNum,
  rowText,
  useDataset,
  type DatasetRow,
} from './panelUtils';

type Spec = Extract<PanelSpec, { type: 'scatter' }>;

const PAD_L = 54;
const PAD_R = 22;
const PAD_T = 54;
const PAD_B = 46;
const MAX_STATIC_LABELS = 40;

interface Dot {
  label: string;
  x: number;
  y: number;
  row: DatasetRow;
}

export function ScatterPanel({ spec, config, width, height }: PanelProps<Spec>) {
  const title = spec.title ?? `${spec.yKey} vs ${spec.xKey}`;
  const { rows, ready } = useDataset(spec.dataset);

  const dots = useMemo<Dot[]>(() => {
    const out: Dot[] = [];
    rows.forEach((row, i) => {
      const x = rowNum(row, spec.xKey);
      const y = rowNum(row, spec.yKey);
      if (x === null || y === null) return;
      out.push({ label: rowText(row, spec.labelKey, i), x, y, row });
    });
    return out;
  }, [rows, spec.xKey, spec.yKey, spec.labelKey]);

  const w = width - PAD_L - PAD_R;
  const h = height - PAD_T - PAD_B;
  if (!ready) {
    return (
      <EmptyState
        width={width}
        height={Math.max(140, height)}
        title={title}
        message={`Loading dataset "${spec.dataset}"…`}
      />
    );
  }
  if (!dots.length || w <= 20 || h <= 20) {
    return (
      <EmptyState
        width={width}
        height={Math.max(140, height)}
        title={title}
        message={`No numeric pairs (${spec.xKey}, ${spec.yKey}) in "${spec.dataset}"`}
      />
    );
  }

  // Общий домен для обеих осей: только так диагональ y = x читается как эталон.
  const values = dots.flatMap((d) => [d.x, d.y]);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = Math.max(1e-9, rawMax - rawMin);
  const lo = rawMin > 0 && rawMin < span ? 0 : rawMin - span * 0.08;
  const hi = rawMax + span * 0.08;

  const xScale = (v: number) => ((v - lo) / Math.max(1e-9, hi - lo)) * w;
  const yScale = (v: number) => h - ((v - lo) / Math.max(1e-9, hi - lo)) * h;
  const showLabels = dots.length <= MAX_STATIC_LABELS;

  const hoverPoints: HoverPoint[] = dots.map((d) => ({
    x: PAD_L + xScale(d.x),
    y: PAD_T + yScale(d.y),
    radius: 14,
    label: [
      d.label,
      `${spec.xKey}: ${compact(d.x)}`,
      `${spec.yKey}: ${compact(d.y)}`,
      `delta: ${compact(d.y - d.x)}`,
      ...rowFields(d.row, 5),
    ].join('\n'),
  }));

  const ticks = makeLinearTicks(lo, hi, 5);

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
            subtitle={`${dots.length} points · dashed line = y equals x`}
          >
            <Group x={PAD_L} y={PAD_T}>
              <ChartAxes
                x={0}
                y={0}
                width={w}
                height={h}
                xTicks={ticks}
                yTicks={ticks}
                xMin={lo}
                xMax={hi}
                yMin={lo}
                yMax={hi}
                xLabel={spec.xKey}
                yLabel={spec.yKey}
                color={UI.axis}
                gridColor={UI.grid}
              />
              {/* Диагональ y = x */}
              <Line
                points={[xScale(lo), yScale(lo), xScale(hi), yScale(hi)]}
                stroke={UI.muted}
                strokeWidth={1}
                dash={[5, 4]}
              />
              {dots.map((d, i) => {
                const cx = xScale(d.x);
                const cy = yScale(d.y);
                return (
                  <Group key={`${d.label}-${i}`}>
                    <Circle
                      x={cx}
                      y={cy}
                      radius={4}
                      fill={colorFor(d.label, spec.dataset, config)}
                      stroke={UI.frameBg}
                      strokeWidth={0.5}
                    />
                    {showLabels && (
                      <Text
                        x={cx + 6}
                        y={cy - 5}
                        text={ellipsize(d.label, 14)}
                        fontSize={8}
                        fill={UI.muted}
                      />
                    )}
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
