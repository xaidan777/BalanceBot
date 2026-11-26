// Оси и сетка поля графика: пунктирная сетка по тикам, линии осей, подписи тиков и осей.
// Тики строятся снаружи помощниками makeLinearTicks / makeIntegerTicks.

import { Group, Line, Text } from 'react-konva';
import { CHART_FONT, CHART_THEME } from './chartTheme';
import { formatTick, linearScale, niceIntStep, niceStep, type Tick } from './chartMath';

interface Props {
  x: number;
  y: number;
  width: number;
  height: number;
  xTicks: Tick[];
  yTicks: Tick[];
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xLabel?: string;
  yLabel?: string;
  color?: string;
  gridColor?: string;
}

const EPS = 1e-6;

export function ChartAxes({
  x,
  y,
  width,
  height,
  xTicks,
  yTicks,
  xMin,
  xMax,
  yMin,
  yMax,
  xLabel,
  yLabel,
  color = CHART_THEME.axis,
  gridColor = CHART_THEME.grid,
}: Props) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const xScale = linearScale(xMin, xMax, 0, w);
  const yScale = linearScale(yMin, yMax, h, 0);

  // Тики вне домена не рисуем — иначе сетка вылезает за поле графика.
  const xs = xTicks.filter((t) => t.value >= xMin - EPS && t.value <= xMax + EPS);
  const ys = yTicks.filter((t) => t.value >= yMin - EPS && t.value <= yMax + EPS);

  return (
    <Group x={x} y={y} listening={false}>
      {ys.map((t, i) => (
        <Line
          key={`gy-${i}`}
          points={[0, yScale(t.value), w, yScale(t.value)]}
          stroke={gridColor}
          strokeWidth={0.5}
          dash={[3, 3]}
        />
      ))}
      {xs.map((t, i) => (
        <Line
          key={`gx-${i}`}
          points={[xScale(t.value), 0, xScale(t.value), h]}
          stroke={gridColor}
          strokeWidth={0.5}
          dash={[3, 3]}
        />
      ))}

      <Line points={[0, 0, 0, h]} stroke={color} strokeWidth={1} />
      <Line points={[0, h, w, h]} stroke={color} strokeWidth={1} />

      {ys.map((t, i) => (
        <Text
          key={`ly-${i}`}
          text={t.label}
          x={-44}
          y={yScale(t.value) - 6}
          width={40}
          align="right"
          fontSize={CHART_FONT.tick}
          fill={color}
        />
      ))}
      {xs.map((t, i) => (
        <Text
          key={`lx-${i}`}
          text={t.label}
          x={xScale(t.value) - 16}
          y={h + 4}
          width={32}
          align="center"
          fontSize={CHART_FONT.tick}
          fill={color}
        />
      ))}

      {xLabel ? (
        <Text
          text={xLabel}
          x={w / 2 - 60}
          y={h + 20}
          width={120}
          align="center"
          fontSize={CHART_FONT.axisLabel}
          fill={color}
        />
      ) : null}
      {yLabel ? (
        <Text
          text={yLabel}
          x={-h / 2 - 30}
          y={-32}
          width={60}
          rotation={-90}
          align="center"
          fontSize={CHART_FONT.axisLabel}
          fill={color}
        />
      ) : null}
    </Group>
  );
}

const MAX_TICKS = 200;

/** Тики с круглым шагом на произвольном числовом диапазоне. */
export function makeLinearTicks(min: number, max: number, count = 5): Tick[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  const span = max - min;
  if (span <= 0) return [{ value: min, label: formatTick(min) }];

  const step = niceStep(span / Math.max(1, count));
  if (!Number.isFinite(step) || step <= 0) return [{ value: min, label: formatTick(min) }];

  const start = Math.ceil(min / step) * step;
  const ticks: Tick[] = [];
  for (let i = 0; i < MAX_TICKS; i++) {
    const v = start + step * i;
    if (v > max + 1e-9) break;
    ticks.push({ value: normalize(v, step), label: formatTick(normalize(v, step)) });
  }
  return ticks;
}

/** Целочисленные тики (ось unit). При длинном диапазоне шаг прореживается до maxCount подписей. */
export function makeIntegerTicks(min: number, max: number, maxCount = 20): Tick[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  if (hi < lo) return [];

  const total = hi - lo + 1;
  const step = total > maxCount ? niceIntStep(total / Math.max(1, maxCount)) : 1;
  const start = step > 1 ? Math.ceil(lo / step) * step : lo;

  const ticks: Tick[] = [];
  for (let v = start; v <= hi && ticks.length < MAX_TICKS; v += step) {
    ticks.push({ value: v, label: String(v) });
  }
  return ticks;
}

/** Гасит накопленную ошибку суммирования шага (0.30000000000000004 -> 0.3). */
function normalize(value: number, step: number): number {
  const decimals = Math.max(0, Math.min(10, -Math.floor(Math.log10(step)) + 2));
  const k = Math.pow(10, decimals);
  const r = Math.round(value * k) / k;
  return Math.abs(r) < 1e-12 ? 0 : r;
}
