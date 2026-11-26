// economyBalance: «есть vs надо» по оси прогрессии.
// Две линии из state_before (spec.have / spec.need) + заливка между ними:
// профицит и дефицит разными цветами, с разрезом полосы в точке пересечения.

import { useMemo } from 'react';
import { Circle, Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import {
  ChartAxes,
  ChartFrame,
  HoverTracker,
  makeIntegerTicks,
  makeLinearTicks,
  type HoverPoint,
} from '@/components/charts';
import { formatValue } from '@/utils/palette';
import { metricSpecFor, type PanelProps, type PanelSpec } from '@/types/config';
import { EmptyState, UI, unitLabel, unitsOf } from './panelUtils';

type Spec = Extract<PanelSpec, { type: 'economyBalance' }>;

const PAD_L = 58;
const PAD_R = 20;
const PAD_T = 48;
const PAD_B = 52;

interface Point {
  unit: number;
  label: string;
  have: number;
  need: number;
  samples: number;
}

export function EconomyBalancePanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const haveSpec = metricSpecFor(config, spec.have);
  const needSpec = metricSpecFor(config, spec.need);
  const haveLabel = haveSpec.label ?? spec.have;
  const needLabel = needSpec.label ?? spec.need;
  const title = spec.title ?? `${haveLabel} vs ${needLabel}`;

  const points = useMemo<Point[]>(() => {
    const out: Point[] = [];
    for (const u of unitsOf(agg)) {
      const have = u.stateBefore?.[spec.have];
      const need = u.stateBefore?.[spec.need];
      if (!have && !need) continue;
      const samples = Math.max(have?.samples ?? 0, need?.samples ?? 0);
      if (samples <= 0) continue;
      out.push({
        unit: u.unit,
        label: unitLabel(u),
        have: have?.avg ?? 0,
        need: need?.avg ?? 0,
        samples,
      });
    }
    return out;
  }, [agg, spec.have, spec.need]);

  const w = width - PAD_L - PAD_R;
  const h = height - PAD_T - PAD_B;
  if (points.length < 1 || w <= 20 || h <= 20) {
    return <EmptyState width={width} height={Math.max(140, height)} title={title} message="No state_before data" />;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const xMin = (first?.unit ?? 0) - 0.5;
  const xMax = (last?.unit ?? 1) + 0.5;
  const yMax = Math.max(1, ...points.map((p) => Math.max(p.have, p.need))) * 1.12;
  const xScale = (v: number) => ((v - xMin) / Math.max(1e-9, xMax - xMin)) * w;
  const yScale = (v: number) => h - (v / yMax) * h;

  // Полосы между линиями: разрез в точке пересечения, чтобы цвет знака не «затекал».
  const bands: Array<{ pts: number[]; positive: boolean }> = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    const x0 = xScale(a.unit);
    const x1 = xScale(b.unit);
    const h0 = yScale(a.have);
    const h1 = yScale(b.have);
    const n0 = yScale(a.need);
    const n1 = yScale(b.need);
    const d0 = a.have - a.need;
    const d1 = b.have - b.need;
    if ((d0 >= 0) === (d1 >= 0)) {
      bands.push({ pts: [x0, h0, x1, h1, x1, n1, x0, n0], positive: d0 >= 0 });
      continue;
    }
    const t = Math.abs(d0) / Math.max(1e-9, Math.abs(d0) + Math.abs(d1));
    const xm = x0 + (x1 - x0) * t;
    const ym = h0 + (h1 - h0) * t;
    bands.push({ pts: [x0, h0, xm, ym, x0, n0], positive: d0 >= 0 });
    bands.push({ pts: [xm, ym, x1, h1, x1, n1], positive: d1 >= 0 });
  }

  const havePts: number[] = [];
  const needPts: number[] = [];
  points.forEach((p) => {
    havePts.push(xScale(p.unit), yScale(p.have));
    needPts.push(xScale(p.unit), yScale(p.need));
  });

  const fmt = (v: number, key: string) => formatValue(v, metricSpecFor(config, key).format);

  const hoverPoints: HoverPoint[] = points.map((p) => {
    const balance = p.have - p.need;
    return {
      x: PAD_L + xScale(p.unit),
      y: PAD_T + yScale(Math.max(p.have, p.need)),
      radius: Math.max(16, w / Math.max(1, points.length) / 1.6),
      yBand: { top: PAD_T, bottom: PAD_T + h },
      label: [
        `${p.label} · ${p.samples} runs`,
        `${haveLabel}: ${fmt(p.have, spec.have)}`,
        `${needLabel}: ${fmt(p.need, spec.need)}`,
        balance >= 0 ? `surplus +${fmt(balance, spec.have)}` : `deficit ${fmt(balance, spec.have)}`,
      ].join('\n'),
    };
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
            subtitle="green = surplus, red = deficit (averaged per unit)"
          >
            <Group x={PAD_L} y={PAD_T}>
              <ChartAxes
                x={0}
                y={0}
                width={w}
                height={h}
                xTicks={makeIntegerTicks(first?.unit ?? 0, last?.unit ?? 0)}
                yTicks={makeLinearTicks(0, yMax, 5)}
                xMin={xMin}
                xMax={xMax}
                yMin={0}
                yMax={yMax}
                xLabel={config.axis.label}
                color={UI.axis}
                gridColor={UI.grid}
              />
              {bands.map((b, i) => (
                <Line
                  key={`band-${i}`}
                  points={b.pts}
                  closed
                  fill={b.positive ? UI.good : UI.bad}
                  opacity={0.22}
                  strokeWidth={0}
                />
              ))}
              {points.length > 1 && (
                <>
                  <Line points={needPts} stroke={UI.need} strokeWidth={2} tension={0.05} />
                  <Line points={havePts} stroke={UI.have} strokeWidth={2} tension={0.05} />
                </>
              )}
              {points.map((p) => (
                <Group key={p.unit}>
                  <Circle x={xScale(p.unit)} y={yScale(p.need)} radius={3} fill={UI.need} />
                  <Circle x={xScale(p.unit)} y={yScale(p.have)} radius={3} fill={UI.have} />
                </Group>
              ))}
            </Group>

            {/* Легенда под осью */}
            <Group x={PAD_L} y={height - 26}>
              <Rect y={2} width={10} height={10} fill={UI.have} cornerRadius={2} />
              <Text x={14} y={2} text={haveLabel} fontSize={10} fill={UI.text} />
              <Rect x={130} y={2} width={10} height={10} fill={UI.need} cornerRadius={2} />
              <Text x={144} y={2} text={needLabel} fontSize={10} fill={UI.text} />
              <Rect x={260} y={2} width={10} height={10} fill={UI.good} opacity={0.5} cornerRadius={2} />
              <Text x={274} y={2} text="surplus" fontSize={10} fill={UI.muted} />
              <Rect x={340} y={2} width={10} height={10} fill={UI.bad} opacity={0.5} cornerRadius={2} />
              <Text x={354} y={2} text="deficit" fontSize={10} fill={UI.muted} />
            </Group>
          </ChartFrame>
        </Layer>
      </Stage>
    </HoverTracker>
  );
}
