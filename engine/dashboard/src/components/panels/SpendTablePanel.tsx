// spendTable: что бот покупал перед каждым unit.
// Секция на unit: суммарные траты по группам + список ключей с частотой "N из M прогонов".

import { useMemo } from 'react';
import { Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import { ChartFrame } from '@/components/charts';
import { colorFor } from '@/utils/palette';
import { groupLabel, type PanelProps, type PanelSpec } from '@/types/config';
import type { AggregatedEntry } from '@/utils/aggregate';
import { EmptyState, UI, compact, ellipsize, unitLabel, unitsOf } from './panelUtils';

type Spec = Extract<PanelSpec, { type: 'spendTable' }>;

const PAD_L = 14;
const PAD_R = 14;
const PAD_T = 62;
const PAD_B = 14;
const HEAD_H = 20;
const ROW_H = 15;
const SECTION_GAP = 8;
const MAX_KEYS = 10;

interface Section {
  unit: number;
  label: string;
  samples: number;
  totals: Map<string, number>;
  total: number;
  rows: AggregatedEntry[];
  hidden: number;
}

export function SpendTablePanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const title = spec.title ?? 'Spend before run';

  const groups = useMemo(() => {
    if (spec.groups && spec.groups.length) return spec.groups;
    const discovered = agg.discovered?.spendGroups ?? [];
    if (discovered.length) return discovered;
    const found = new Set<string>();
    for (const u of unitsOf(agg)) for (const s of u.spend ?? []) found.add(s.group);
    return Array.from(found).sort();
  }, [spec.groups, agg]);

  const sections = useMemo<Section[]>(() => {
    const allowed = new Set(groups);
    const out: Section[] = [];
    for (const u of unitsOf(agg)) {
      const entries = (u.spend ?? []).filter((s) => allowed.has(s.group));
      if (!entries.length) continue;
      const totals = new Map<string, number>();
      let total = 0;
      for (const e of entries) {
        const cost = e.cost || 0;
        totals.set(e.group, (totals.get(e.group) ?? 0) + cost);
        total += cost;
      }
      const sorted = [...entries].sort(
        (a, b) => (b.cost || 0) - (a.cost || 0) || b.count - a.count || a.key.localeCompare(b.key),
      );
      out.push({
        unit: u.unit,
        label: unitLabel(u),
        samples: Math.max(1, u.samples || u.attempts || 1),
        totals,
        total,
        rows: sorted.slice(0, MAX_KEYS),
        hidden: Math.max(0, sorted.length - MAX_KEYS),
      });
    }
    return out;
  }, [agg, groups]);

  const innerW = width - PAD_L - PAD_R;
  if (!sections.length || innerW <= 60) {
    return <EmptyState width={width} height={Math.max(140, height)} title={title} message="No purchases logged" />;
  }

  const contentH = sections.reduce(
    (acc, s) => acc + HEAD_H + (s.rows.length + (s.hidden ? 1 : 0)) * ROW_H + SECTION_GAP,
    0,
  );
  const totalH = Math.max(height, PAD_T + contentH + PAD_B);

  // Колонки: группа | ключ | цена (сумма) | цена за прогон | частота
  const xGroup = 4;
  const xKey = Math.min(96, innerW * 0.22);
  const wFreq = 74;
  const wRun = 78;
  const wCost = 78;
  const xFreq = innerW - wFreq;
  const xRun = xFreq - wRun;
  const xCost = xRun - wCost;
  const keyChars = Math.max(6, Math.floor((xCost - xKey - 8) / 6));

  let cursor = 0;

  return (
    <Stage width={width} height={totalH}>
      <Layer>
        <ChartFrame
          x={0}
          y={0}
          width={width}
          height={totalH}
          title={title}
          subtitle={`groups: ${groups.map((g) => groupLabel(config, g)).join(', ') || '—'} · cost is summed over runs`}
        >
          {/* Шапка колонок */}
          <Group x={PAD_L} y={PAD_T - 16}>
            <Text x={xGroup} y={0} text="group" fontSize={9} fill={UI.muted} />
            <Text x={xKey} y={0} text="purchase" fontSize={9} fill={UI.muted} />
            <Text x={xCost} y={0} width={wCost} align="right" text="cost Σ" fontSize={9} fill={UI.muted} />
            <Text x={xRun} y={0} width={wRun} align="right" text="per run" fontSize={9} fill={UI.muted} />
            <Text x={xFreq} y={0} width={wFreq} align="right" text="runs" fontSize={9} fill={UI.muted} />
            <Line points={[0, 12, innerW, 12]} stroke={UI.grid} strokeWidth={0.5} />
          </Group>

          <Group x={PAD_L} y={PAD_T}>
            {sections.map((s, si) => {
              const top = cursor;
              const bodyH = (s.rows.length + (s.hidden ? 1 : 0)) * ROW_H;
              cursor += HEAD_H + bodyH + SECTION_GAP;
              const byGroup = groups
                .filter((g) => (s.totals.get(g) ?? 0) > 0)
                .map((g) => `${groupLabel(config, g)} ${compact(s.totals.get(g) ?? 0)}`)
                .join('   ');
              return (
                <Group key={s.unit} y={top}>
                  <Rect
                    x={-2}
                    y={0}
                    width={innerW + 4}
                    height={HEAD_H + bodyH}
                    fill={si % 2 === 0 ? UI.rowEven : UI.rowOdd}
                    cornerRadius={3}
                  />
                  <Text
                    x={xGroup}
                    y={5}
                    text={`${s.label}  ·  ${s.samples} runs`}
                    fontSize={11}
                    fontStyle="bold"
                    fill={UI.head}
                  />
                  <Text x={xKey} y={6} text={byGroup} fontSize={9} fill={UI.muted} />
                  <Text
                    x={xCost}
                    y={5}
                    width={wCost}
                    align="right"
                    text={compact(s.total)}
                    fontSize={10}
                    fontStyle="bold"
                    fill={UI.head}
                  />
                  <Text
                    x={xRun}
                    y={5}
                    width={wRun}
                    align="right"
                    text={compact(s.total / s.samples)}
                    fontSize={10}
                    fill={UI.text}
                  />
                  <Text
                    x={xFreq}
                    y={5}
                    width={wFreq}
                    align="right"
                    text={`Σ ${s.rows.length + s.hidden}`}
                    fontSize={9}
                    fill={UI.muted}
                  />

                  {s.rows.map((e, ri) => {
                    const y = HEAD_H + ri * ROW_H;
                    const name = `${e.label || e.key}${e.rank === undefined ? '' : ` R${e.rank}`}`;
                    return (
                      <Group key={`${e.group}-${e.key}-${e.rank ?? 0}`} y={y}>
                        <Rect
                          x={xGroup}
                          y={4}
                          width={6}
                          height={6}
                          fill={colorFor(e.group, 'groups', config)}
                          cornerRadius={1}
                        />
                        <Text
                          x={xGroup + 10}
                          y={2}
                          text={ellipsize(groupLabel(config, e.group), 10)}
                          fontSize={9}
                          fill={UI.muted}
                        />
                        <Text x={xKey} y={2} text={ellipsize(name, keyChars)} fontSize={9} fill={UI.text} />
                        <Text
                          x={xCost}
                          y={2}
                          width={wCost}
                          align="right"
                          text={compact(e.cost || 0)}
                          fontSize={9}
                          fill={UI.text}
                        />
                        <Text
                          x={xRun}
                          y={2}
                          width={wRun}
                          align="right"
                          text={compact((e.cost || 0) / s.samples)}
                          fontSize={9}
                          fill={UI.muted}
                        />
                        <Text
                          x={xFreq}
                          y={2}
                          width={wFreq}
                          align="right"
                          text={`${e.count} / ${s.samples}`}
                          fontSize={9}
                          fill={e.count >= s.samples ? UI.good : UI.muted}
                        />
                      </Group>
                    );
                  })}

                  {s.hidden > 0 && (
                    <Text
                      x={xKey}
                      y={HEAD_H + s.rows.length * ROW_H + 2}
                      text={`…and ${s.hidden} more`}
                      fontSize={9}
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
  );
}
