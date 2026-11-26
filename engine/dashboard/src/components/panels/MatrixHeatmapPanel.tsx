// matrixHeatmap: теплокарта bucket × unit по сумме значений матрицы.
// Градиент + шкала легенды, тултип с разбивкой по категориям.

import { useMemo } from 'react';
import { Group, Layer, Rect, Stage, Text } from 'react-konva';
import { ChartFrame, HoverTracker, type HoverPoint } from '@/components/charts';
import { categoryLabel, type PanelProps, type PanelSpec } from '@/types/config';
import {
  EmptyState,
  UI,
  compact,
  ellipsize,
  heatColor,
  heatGradientStops,
  heatTextColor,
  labelStep,
  sortBuckets,
  unitLabel,
  unitsOf,
} from './panelUtils';

type Spec = Extract<PanelSpec, { type: 'matrixHeatmap' }>;

const PAD_L = 52;
const PAD_R = 18;
const PAD_T = 60;
const PAD_B = 34;
const MIN_ROW_H = 12;
const LEGEND_W = 130;

interface Row {
  unit: number;
  label: string;
  cells: Record<string, number>;
  parts: Record<string, Record<string, number>>;
  total: number;
}

export function MatrixHeatmapPanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const title = spec.title ?? `${categoryLabel(config, spec.source)} (heatmap)`;

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const u of unitsOf(agg)) {
      const matrix = u.matrices?.[spec.source] ?? {};
      const cells: Record<string, number> = {};
      const parts: Record<string, Record<string, number>> = {};
      let total = 0;
      for (const [bucket, cell] of Object.entries(matrix)) {
        let sum = 0;
        for (const v of Object.values(cell)) sum += Number(v) || 0;
        cells[bucket] = sum;
        parts[bucket] = cell;
        total += sum;
      }
      if (!Object.keys(cells).length) continue;
      out.push({ unit: u.unit, label: unitLabel(u), cells, parts, total });
    }
    return out;
  }, [agg, spec.source]);

  const buckets = useMemo(() => sortBuckets(rows.flatMap((r) => Object.keys(r.cells))), [rows]);

  const maxVal = useMemo(() => {
    let m = 0;
    for (const r of rows) for (const v of Object.values(r.cells)) m = Math.max(m, v);
    return m;
  }, [rows]);

  const innerW = width - PAD_L - PAD_R;
  if (!rows.length || !buckets.length || innerW <= 20 || maxVal <= 0) {
    return <EmptyState width={width} height={Math.max(140, height)} title={title} />;
  }

  const totalH = Math.max(height, PAD_T + PAD_B + rows.length * MIN_ROW_H);
  const innerH = totalH - PAD_T - PAD_B;
  const rowH = innerH / rows.length;
  const cellW = innerW / buckets.length;
  const showValues = cellW >= 24 && rowH >= 15;
  const step = labelStep(buckets.length, innerW);

  const has = (r: Row, bucket: string) => Object.prototype.hasOwnProperty.call(r.cells, bucket);
  const cellOf = (r: Row, bucket: string) => Number(r.cells[bucket] ?? 0) || 0;

  const hoverPoints: HoverPoint[] = [];
  rows.forEach((r, ri) => {
    buckets.forEach((bucket, bi) => {
      if (!has(r, bucket)) return;
      const v = cellOf(r, bucket);
      const parts = Object.entries(r.parts[bucket] ?? {})
        .filter(([, pv]) => Number(pv) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 8);
      const lines = [`${r.label} · ${bucket}`, `total: ${compact(v)}`];
      parts.forEach(([c, pv]) => lines.push(`  ${c}: ${compact(Number(pv))}`));
      hoverPoints.push({
        x: PAD_L + bi * cellW + cellW / 2,
        y: PAD_T + ri * rowH + rowH / 2,
        radius: Math.max(cellW, rowH) * 0.7,
        label: lines.join('\n'),
      });
    });
  });

  return (
    <HoverTracker width={width} height={totalH} points={hoverPoints}>
      <Stage width={width} height={totalH}>
        <Layer>
          <ChartFrame
            x={0}
            y={0}
            width={width}
            height={totalH}
            title={title}
            subtitle={`sum across categories · ${buckets.length} buckets × ${rows.length} ${config.axis.label.toLowerCase()}s`}
          >
            {/* Шкала градиента */}
            <Group x={Math.max(PAD_L, width - PAD_R - LEGEND_W - 44)} y={26}>
              <Text x={-24} y={0} width={22} align="right" text="0" fontSize={9} fill={UI.muted} />
              <Rect
                x={0}
                y={1}
                width={LEGEND_W}
                height={8}
                cornerRadius={2}
                fillLinearGradientStartPoint={{ x: 0, y: 0 }}
                fillLinearGradientEndPoint={{ x: LEGEND_W, y: 0 }}
                fillLinearGradientColorStops={heatGradientStops()}
              />
              <Text x={LEGEND_W + 4} y={0} text={compact(maxVal)} fontSize={9} fill={UI.muted} />
            </Group>

            <Group x={PAD_L} y={PAD_T}>
              {rows.map((r, ri) =>
                buckets.map((bucket, bi) => {
                  const known = has(r, bucket);
                  const v = cellOf(r, bucket);
                  const t = known ? v / maxVal : 0;
                  return (
                    <Group key={`${r.unit}-${bucket}`}>
                      <Rect
                        x={bi * cellW}
                        y={ri * rowH}
                        width={Math.max(1, cellW - 1)}
                        height={Math.max(1, rowH - 1)}
                        fill={known ? heatColor(t) : UI.rowOdd}
                        cornerRadius={1}
                      />
                      {known && showValues && (
                        <Text
                          x={bi * cellW}
                          y={ri * rowH + rowH / 2 - 5}
                          width={Math.max(1, cellW - 1)}
                          align="center"
                          text={compact(v)}
                          fontSize={9}
                          fontStyle="bold"
                          fill={heatTextColor(t)}
                        />
                      )}
                    </Group>
                  );
                }),
              )}

              {/* Подписи юнитов слева */}
              {rows.map((r, ri) => (
                <Text
                  key={`yl-${r.unit}`}
                  x={-PAD_L + 2}
                  y={ri * rowH + rowH / 2 - 5}
                  width={PAD_L - 6}
                  align="right"
                  text={ellipsize(r.label, 8)}
                  fontSize={9}
                  fill={UI.accent}
                />
              ))}

              {/* Подписи бакетов снизу */}
              {buckets.map((bucket, bi) =>
                bi % step === 0 ? (
                  <Text
                    key={`xl-${bucket}`}
                    x={bi * cellW}
                    y={innerH + 6}
                    width={Math.max(1, cellW - 1)}
                    align="center"
                    text={ellipsize(bucket, 6)}
                    fontSize={9}
                    fill={UI.muted}
                  />
                ) : null,
              )}
            </Group>
          </ChartFrame>
        </Layer>
      </Stage>
    </HoverTracker>
  );
}
