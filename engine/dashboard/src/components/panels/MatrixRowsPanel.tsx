// matrixRows: стек строк «по одной на unit», внутри строки мультилиния по категориям
// вдоль bucket-оси. Высота считается динамически, spec.outcome переключает срез.

import { useMemo } from 'react';
import { Circle, Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import { ChartFrame, HoverTracker, type HoverPoint } from '@/components/charts';
import { colorFor } from '@/utils/palette';
import { categoryLabel, type PanelProps, type PanelSpec } from '@/types/config';
import type { AggregatedUnit } from '@/utils/aggregate';
import {
  EmptyState,
  UI,
  compact,
  ellipsize,
  labelStep,
  orderCategories,
  sortBuckets,
  unitLabel,
  unitsOf,
} from './panelUtils';

type Spec = Extract<PanelSpec, { type: 'matrixRows' }>;
type Matrix = Record<string, Record<string, number>>;

const ROW_H = 56;
const PAD_L = 46;
const PAD_R = 92;
const PAD_B = 34;
const LEGEND_ITEM_W = 104;
const MAX_LEGEND_ROWS = 3;

interface Row {
  unit: number;
  label: string;
  matrix: Matrix;
  max: number;
}

/** Срез матрицы: общий либо по исходу (success/failure). */
function pickMatrix(u: AggregatedUnit, source: string, outcome?: 'success' | 'failure'): Matrix {
  const box = outcome ? u.matricesByOutcome?.[outcome] : u.matrices;
  return (box?.[source] ?? {}) as Matrix;
}

export function MatrixRowsPanel({ spec, agg, config, width }: PanelProps<Spec>) {
  const palette = spec.palette ?? spec.source;
  const title = spec.title ?? categoryLabel(config, spec.source);
  const subtitle = `${spec.outcome ? `${spec.outcome} runs` : 'all runs'} · one row per ${config.axis.label.toLowerCase()}`;

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const u of unitsOf(agg)) {
      const matrix = pickMatrix(u, spec.source, spec.outcome);
      let max = 0;
      for (const cell of Object.values(matrix)) {
        for (const v of Object.values(cell)) max = Math.max(max, Number(v) || 0);
      }
      if (max <= 0) continue;
      out.push({ unit: u.unit, label: unitLabel(u), matrix, max });
    }
    return out;
  }, [agg, spec.source, spec.outcome]);

  const buckets = useMemo(
    () => sortBuckets(rows.flatMap((r) => Object.keys(r.matrix))),
    [rows],
  );

  const weights = useMemo(() => {
    const w = new Map<string, number>();
    for (const r of rows) {
      for (const cell of Object.values(r.matrix)) {
        for (const [cat, v] of Object.entries(cell)) w.set(cat, (w.get(cat) ?? 0) + (Number(v) || 0));
      }
    }
    return w;
  }, [rows]);

  const cats = useMemo(
    () => orderCategories(weights.keys(), palette, config, (k) => weights.get(k) ?? 0),
    [weights, palette, config],
  );

  const innerW = width - PAD_L - PAD_R;
  if (!rows.length || !buckets.length || innerW <= 20) {
    return <EmptyState width={width} height={160} title={title} subtitle={subtitle} />;
  }

  const perRow = Math.max(1, Math.floor(innerW / LEGEND_ITEM_W));
  const legendRows = Math.max(1, Math.min(MAX_LEGEND_ROWS, Math.ceil(cats.length / perRow)));
  const padT = 46 + legendRows * 16;
  const innerH = rows.length * ROW_H;
  const totalH = padT + innerH + PAD_B;

  const n = buckets.length;
  const xAt = (i: number) => (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const colorOf = (cat: string) => colorFor(cat, palette, config);
  const legendShown = Math.min(cats.length, perRow * legendRows);
  const step = labelStep(n, innerW);

  // По точке на (row × bucket): маркер на пике строки, привязка к ряду через yBand.
  const hoverPoints: HoverPoint[] = [];
  rows.forEach((r, idx) => {
    const yTop = padT + idx * ROW_H;
    const top = yTop + 4;
    const bottom = yTop + ROW_H - 8;
    const yScale = (v: number) => bottom - (v / r.max) * (bottom - top);
    buckets.forEach((bucket, bi) => {
      const cell = r.matrix[bucket] ?? {};
      const entries = Object.entries(cell)
        .filter(([, v]) => Number(v) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]));
      const lines = [`${r.label} · ${bucket}`];
      if (entries.length) entries.slice(0, 10).forEach(([c, v]) => lines.push(`${c}: ${compact(Number(v))}`));
      else lines.push('— empty —');
      const peak = entries.length ? Number(entries[0][1]) : 0;
      hoverPoints.push({
        x: PAD_L + xAt(bi),
        y: yScale(peak),
        radius: Math.max(18, innerW / Math.max(1, n - 1) / 1.4),
        yBand: { top: yTop, bottom: yTop + ROW_H },
        label: lines.join('\n'),
      });
    });
  });

  return (
    <HoverTracker width={width} height={totalH} points={hoverPoints}>
      <Stage width={width} height={totalH}>
        <Layer>
          <ChartFrame x={0} y={0} width={width} height={totalH} title={title} subtitle={subtitle}>
            {/* Легенда категорий */}
            <Group x={PAD_L} y={42}>
              {cats.slice(0, legendShown).map((cat, i) => (
                <Group key={cat} x={(i % perRow) * LEGEND_ITEM_W} y={Math.floor(i / perRow) * 16}>
                  <Rect width={10} height={10} fill={colorOf(cat)} cornerRadius={2} />
                  <Text x={14} y={-1} text={ellipsize(cat, 12)} fontSize={10} fill={UI.text} />
                </Group>
              ))}
              {cats.length > legendShown && (
                <Text
                  x={(legendShown % perRow) * LEGEND_ITEM_W}
                  y={Math.floor(legendShown / perRow) * 16 - 1}
                  text={`+${cats.length - legendShown} more`}
                  fontSize={10}
                  fill={UI.muted}
                />
              )}
            </Group>

            <Group x={PAD_L} y={padT}>
              {rows.map((r, idx) => {
                const yTop = idx * ROW_H;
                const top = yTop + 4;
                const bottom = yTop + ROW_H - 8;
                const yScale = (v: number) => bottom - (v / r.max) * (bottom - top);
                return (
                  <Group key={r.unit}>
                    <Rect
                      x={0}
                      y={yTop + 2}
                      width={innerW}
                      height={ROW_H - 4}
                      fill={idx % 2 === 0 ? UI.rowEven : UI.rowOdd}
                      cornerRadius={2}
                    />
                    <Text
                      x={-PAD_L + 4}
                      y={yTop + ROW_H / 2 - 6}
                      width={PAD_L - 8}
                      align="right"
                      text={ellipsize(r.label, 7)}
                      fontSize={11}
                      fontStyle="bold"
                      fill={UI.accent}
                    />
                    <Line points={[0, bottom, innerW, bottom]} stroke={UI.grid} strokeWidth={0.5} />
                    {buckets.map((_, bi) => (
                      <Line
                        key={bi}
                        points={[xAt(bi), top, xAt(bi), bottom]}
                        stroke={UI.gridSoft}
                        strokeWidth={0.5}
                      />
                    ))}
                    {cats.map((cat) => {
                      const pts: number[] = [];
                      const dots: Array<[number, number]> = [];
                      let any = false;
                      buckets.forEach((bucket, bi) => {
                        const v = Number(r.matrix[bucket]?.[cat] ?? 0) || 0;
                        const px = xAt(bi);
                        const py = yScale(v);
                        pts.push(px, py);
                        if (v > 0) {
                          any = true;
                          dots.push([px, py]);
                        }
                      });
                      if (!any) return null;
                      const color = colorOf(cat);
                      return (
                        <Group key={cat}>
                          <Line points={pts} stroke={color} strokeWidth={1.6} tension={0.1} />
                          {dots.map(([dx, dy], di) => (
                            <Circle key={di} x={dx} y={dy} radius={2} fill={color} />
                          ))}
                        </Group>
                      );
                    })}
                    <Text
                      x={innerW + 6}
                      y={yTop + ROW_H / 2 - 6}
                      text={`max ${compact(r.max)}`}
                      fontSize={10}
                      fill={UI.muted}
                    />
                  </Group>
                );
              })}

              {/* Общая ось бакетов снизу */}
              {buckets.map((bucket, bi) =>
                bi % step === 0 ? (
                  <Text
                    key={`b-${bucket}`}
                    text={ellipsize(bucket, 6)}
                    x={xAt(bi) - 14}
                    y={innerH + 8}
                    width={28}
                    align="center"
                    fontSize={10}
                    fill={UI.accent}
                  />
                ) : null,
              )}
              <Text
                text={`${buckets.length} buckets`}
                x={innerW / 2 - 50}
                y={innerH + 22}
                width={100}
                align="center"
                fontSize={10}
                fill={UI.muted}
              />
            </Group>
          </ChartFrame>
        </Layer>
      </Stage>
    </HoverTracker>
  );
}
