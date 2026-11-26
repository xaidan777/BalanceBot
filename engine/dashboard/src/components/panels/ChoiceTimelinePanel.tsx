// choiceTimeline: что и когда выбирал бот внутри прогона.
// Сетка unit × key: заливка ячейки = частота выбора по прогонам,
// маркер внутри ячейки = средний момент выбора (avgAtMs) на шкале прогона.

import { useMemo } from 'react';
import { Circle, Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import { ChartFrame, HoverTracker, type HoverPoint } from '@/components/charts';
import { colorFor } from '@/utils/palette';
import { groupLabel, type PanelProps, type PanelSpec } from '@/types/config';
import type { AggregatedEntry } from '@/utils/aggregate';
import { EmptyState, UI, compact, ellipsize, labelStep, unitLabel, unitsOf } from './panelUtils';

type Spec = Extract<PanelSpec, { type: 'choiceTimeline' }>;

const PAD_L = 118;
const PAD_R = 18;
const PAD_T = 62;
const PAD_B = 34;
const MIN_ROW_H = 14;
const MAX_ROW_H = 30;

interface Col {
  unit: number;
  label: string;
  samples: number;
  entries: Map<string, AggregatedEntry>;
}

export function ChoiceTimelinePanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const title = spec.title ?? groupLabel(config, spec.group);

  const cols = useMemo<Col[]>(() => {
    const out: Col[] = [];
    for (const u of unitsOf(agg)) {
      const entries = new Map<string, AggregatedEntry>();
      for (const c of u.choices ?? []) {
        if (c.group !== spec.group) continue;
        entries.set(c.key, c);
      }
      if (!entries.size) continue;
      out.push({
        unit: u.unit,
        label: unitLabel(u),
        samples: Math.max(1, u.samples || u.attempts || 1),
        entries,
      });
    }
    return out;
  }, [agg, spec.group]);

  // Ключи по суммарной частоте: самые ходовые выборы наверху.
  const keys = useMemo(() => {
    const totals = new Map<string, number>();
    const labels = new Map<string, string>();
    for (const c of cols) {
      for (const [key, e] of c.entries) {
        totals.set(key, (totals.get(key) ?? 0) + (e.count || 0));
        if (!labels.has(key)) labels.set(key, e.label || key);
      }
    }
    return Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key, total]) => ({ key, total, label: labels.get(key) ?? key }));
  }, [cols]);

  const maxAtMs = useMemo(() => {
    let m = 0;
    for (const c of cols) for (const e of c.entries.values()) m = Math.max(m, e.avgAtMs ?? 0);
    return m;
  }, [cols]);

  const innerW = width - PAD_L - PAD_R;
  if (!cols.length || !keys.length || innerW <= 20) {
    return <EmptyState width={width} height={Math.max(140, height)} title={title} message="No choices logged" />;
  }

  const rowH = Math.max(MIN_ROW_H, Math.min(MAX_ROW_H, (height - PAD_T - PAD_B) / keys.length));
  const totalH = Math.max(height, PAD_T + PAD_B + keys.length * rowH);
  const innerH = keys.length * rowH;
  const cellW = innerW / cols.length;
  const step = labelStep(cols.length, innerW);
  const inset = Math.min(4, cellW / 4);

  const freqOf = (c: Col, key: string) => {
    const e = c.entries.get(key);
    if (!e) return 0;
    return Math.min(1, (e.count || 0) / c.samples);
  };

  const hoverPoints: HoverPoint[] = [];
  cols.forEach((c, ci) => {
    keys.forEach((k, ri) => {
      const e = c.entries.get(k.key);
      if (!e) return;
      const lines = [
        `${c.label} · ${k.label}`,
        `picked: ${e.count} of ${c.samples} runs (${Math.round((e.count / c.samples) * 100)}%)`,
      ];
      if (e.avgAtMs !== undefined) lines.push(`avg time: ${(e.avgAtMs / 1000).toFixed(1)}s`);
      if (e.cost) lines.push(`cost: ${compact(e.cost)}`);
      if (e.rank !== undefined) lines.push(`rank: ${e.rank}`);
      hoverPoints.push({
        x: PAD_L + ci * cellW + cellW / 2,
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
            subtitle="fill = share of runs that picked it; marker = average time inside the run"
          >
            <Group x={PAD_L} y={PAD_T}>
              {/* Ячейки */}
              {cols.map((c, ci) =>
                keys.map((k, ri) => {
                  const freq = freqOf(c, k.key);
                  if (freq <= 0) return null;
                  const e = c.entries.get(k.key);
                  const color = colorFor(k.key, spec.group, config);
                  const x = ci * cellW;
                  const y = ri * rowH;
                  const markerX =
                    e?.avgAtMs !== undefined && maxAtMs > 0
                      ? x + inset + (e.avgAtMs / maxAtMs) * Math.max(0, cellW - 2 * inset - 1)
                      : null;
                  return (
                    <Group key={`${c.unit}-${k.key}`}>
                      <Rect
                        x={x}
                        y={y}
                        width={Math.max(1, cellW - 1)}
                        height={Math.max(1, rowH - 1)}
                        fill={color}
                        opacity={0.2 + 0.8 * freq}
                        cornerRadius={2}
                      />
                      {markerX !== null && rowH >= 12 && (
                        <Circle x={markerX} y={y + rowH / 2} radius={2} fill={UI.head} opacity={0.9} />
                      )}
                      {cellW >= 30 && rowH >= 16 && (
                        <Text
                          x={x}
                          y={y + rowH / 2 - 5}
                          width={Math.max(1, cellW - 1)}
                          align="center"
                          text={`${e?.count ?? 0}`}
                          fontSize={9}
                          fill={freq > 0.6 ? '#1b1b1f' : UI.text}
                        />
                      )}
                    </Group>
                  );
                }),
              )}

              {/* Сетка по колонкам */}
              {cols.map((c, ci) => (
                <Line
                  key={`g-${c.unit}`}
                  points={[ci * cellW, 0, ci * cellW, innerH]}
                  stroke={UI.gridSoft}
                  strokeWidth={0.5}
                />
              ))}

              {/* Подписи ключей слева */}
              {keys.map((k, ri) => (
                <Text
                  key={`kl-${k.key}`}
                  x={-PAD_L + 2}
                  y={ri * rowH + rowH / 2 - 5}
                  width={PAD_L - 8}
                  align="right"
                  text={ellipsize(k.label, 18)}
                  fontSize={9}
                  fill={UI.text}
                />
              ))}

              {/* Подписи юнитов снизу */}
              {cols.map((c, ci) =>
                ci % step === 0 ? (
                  <Text
                    key={`ul-${c.unit}`}
                    x={ci * cellW}
                    y={innerH + 6}
                    width={Math.max(1, cellW - 1)}
                    align="center"
                    text={ellipsize(c.label, 6)}
                    fontSize={9}
                    fill={UI.accent}
                  />
                ) : null,
              )}
              <Text
                text={config.axis.label}
                x={innerW / 2 - 50}
                y={innerH + 20}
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
