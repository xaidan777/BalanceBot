// leaderboard: горизонтальный рейтинг по внешнему датасету (sources.datasets).
// Сортировка по valueKey, подпись из labelKey; строки без числа уходят в хвост как "no data".

import { useMemo } from 'react';
import { Group, Layer, Rect, Stage, Text } from 'react-konva';
import { ChartFrame, HoverTracker, type HoverPoint } from '@/components/charts';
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

type Spec = Extract<PanelSpec, { type: 'leaderboard' }>;

const PAD_L = 118;
const PAD_R = 72;
const PAD_T = 52;
const PAD_B = 20;
const MIN_ROW_H = 12;
const MAX_ROWS = 60;

interface Item {
  label: string;
  value: number | null;
  row: DatasetRow;
}

export function LeaderboardPanel({ spec, config, width, height }: PanelProps<Spec>) {
  const title = spec.title ?? `${spec.dataset}: ${spec.valueKey}`;
  const { rows, ready } = useDataset(spec.dataset);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = rows.map((row, i) => ({
      label: rowText(row, spec.labelKey, i),
      value: rowNum(row, spec.valueKey),
      row,
    }));
    list.sort((a, b) => {
      if (a.value === null && b.value === null) return a.label.localeCompare(b.label);
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    });
    return list.slice(0, MAX_ROWS);
  }, [rows, spec.labelKey, spec.valueKey]);

  const innerW = width - PAD_L - PAD_R;
  if (!ready) {
    return <EmptyState width={width} height={Math.max(140, height)} title={title} message={`Loading dataset "${spec.dataset}"…`} />;
  }
  if (!items.length || innerW <= 20) {
    return (
      <EmptyState
        width={width}
        height={Math.max(140, height)}
        title={title}
        message={`Dataset "${spec.dataset}" has no rows`}
      />
    );
  }

  const totalH = Math.max(height, PAD_T + PAD_B + items.length * MIN_ROW_H);
  const innerH = totalH - PAD_T - PAD_B;
  const rowH = innerH / items.length;
  const barH = Math.max(3, Math.min(20, rowH * 0.66));

  const maxVal = Math.max(1, ...items.map((it) => (it.value !== null && it.value > 0 ? it.value : 0)));
  const xScale = (v: number) => (Math.max(0, v) / maxVal) * innerW;

  const hoverPoints: HoverPoint[] = items.map((it, i) => ({
    x: PAD_L + (it.value !== null ? xScale(it.value) / 2 : 8),
    y: PAD_T + i * rowH + rowH / 2,
    radius: Math.max(rowH, 20),
    label: [
      `${it.label}`,
      it.value !== null ? `${spec.valueKey}: ${compact(it.value)}` : `${spec.valueKey}: —`,
      ...rowFields(it.row, 7),
    ].join('\n'),
  }));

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
            subtitle={`${items.length} rows · sorted by ${spec.valueKey}`}
          >
            <Group x={PAD_L} y={PAD_T}>
              {items.map((it, i) => {
                const cy = i * rowH + rowH / 2;
                const known = it.value !== null;
                const barW = known ? Math.max(1, xScale(it.value ?? 0)) : 0;
                return (
                  <Group key={`${it.label}-${i}`}>
                    <Text
                      x={-PAD_L + 2}
                      y={cy - 6}
                      width={PAD_L - 8}
                      align="right"
                      text={ellipsize(it.label, 18)}
                      fontSize={10}
                      fill={known ? UI.text : UI.muted}
                    />
                    {known ? (
                      <>
                        <Rect
                          x={0}
                          y={cy - barH / 2}
                          width={barW}
                          height={barH}
                          fill={colorFor(it.label, spec.dataset, config)}
                          opacity={0.88}
                          cornerRadius={2}
                        />
                        <Text
                          x={barW + 6}
                          y={cy - 5}
                          text={compact(it.value ?? 0)}
                          fontSize={9}
                          fill={UI.accent}
                        />
                      </>
                    ) : (
                      <Text x={2} y={cy - 5} text="no data" fontSize={9} fill={UI.muted} />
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
