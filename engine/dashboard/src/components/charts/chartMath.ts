// Математика графиков: линейные шкалы, "красивые" границы и шаги, расчёт паддингов панели.
// Чистые функции без React и Konva — годятся и для панелей, и для тестов.

import { CHART_FONT } from './chartTheme';

export interface Tick {
  value: number;
  label: string;
}

export type Scale = (value: number) => number;

// ===== Скаляры =====

/** Зажимает значение в диапазон; не-число уходит в min. */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Округление до знаков после запятой (без экспоненты в хвосте). */
export function roundTo(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const k = Math.pow(10, Math.max(0, decimals));
  return Math.round(value * k) / k;
}

/** Конечное число или fallback: защита от NaN/Infinity в данных. */
export function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

// ===== Шкалы =====

/** Линейная шкала домен -> пиксели. Вырожденный домен даёт центр диапазона. */
export function linearScale(domainMin: number, domainMax: number, rangeMin: number, rangeMax: number): Scale {
  const span = domainMax - domainMin;
  if (!Number.isFinite(span) || Math.abs(span) < 1e-9) {
    const mid = (rangeMin + rangeMax) / 2;
    return () => mid;
  }
  const k = (rangeMax - rangeMin) / span;
  return (value: number) => rangeMin + (finite(value, domainMin) - domainMin) * k;
}

/** Вертикальная шкала: yMin внизу (height), yMax вверху (0) — как рисует Konva. */
export function verticalScale(yMin: number, yMax: number, height: number): Scale {
  return linearScale(yMin, yMax, height, 0);
}

/** Обратная линейная шкала: пиксели -> домен (для hit-теста и курсора). */
export function inverseLinearScale(domainMin: number, domainMax: number, rangeMin: number, rangeMax: number): Scale {
  const span = rangeMax - rangeMin;
  if (!Number.isFinite(span) || Math.abs(span) < 1e-9) return () => domainMin;
  const k = (domainMax - domainMin) / span;
  return (px: number) => domainMin + (finite(px, rangeMin) - rangeMin) * k;
}

/** Мин/макс по набору значений; не-числа игнорируются, пустой набор даёт 0..0. */
export function extent(values: Iterable<number>): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min === Infinity) return { min: 0, max: 0 };
  return { min, max };
}

// ===== Красивые границы =====

/** Ближайший "круглый" шаг (1/2/5 × 10^n) не меньше сырого. */
export function niceStep(raw: number): number {
  const safe = Math.abs(raw);
  if (!Number.isFinite(safe) || safe < 1e-9) return 1e-9;
  const exp = Math.floor(Math.log10(safe));
  const base = Math.pow(10, exp);
  const n = safe / base;
  let nice: number;
  if (n < 1.5) nice = 1;
  else if (n < 3) nice = 2;
  else if (n < 7) nice = 5;
  else nice = 10;
  return nice * base;
}

/** Целый "круглый" шаг не меньше сырого (для оси unit). */
export function niceIntStep(raw: number): number {
  const step = Math.max(1, Math.ceil(niceStep(Math.max(1, raw))));
  return step;
}

/** Верхняя граница оси Y: округление вверх до круглого шага. Ноль/мусор дают 1. */
export function niceMax(max: number, ticks = 5): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const step = niceStep(max / Math.max(1, ticks));
  return roundTo(Math.ceil(max / step) * step, 6);
}

/** Домен с круглыми границами и шагом: min вниз, max вверх. */
export function niceDomain(min: number, max: number, ticks = 5): { min: number; max: number; step: number } {
  const lo = Number.isFinite(min) ? min : 0;
  const hi = Number.isFinite(max) ? max : 0;
  if (hi <= lo) {
    const step = niceStep(Math.abs(hi) || 1);
    return { min: roundTo(lo - step, 6), max: roundTo(lo + step, 6), step };
  }
  const step = niceStep((hi - lo) / Math.max(1, ticks));
  return {
    min: roundTo(Math.floor(lo / step) * step, 6),
    max: roundTo(Math.ceil(hi / step) * step, 6),
    step,
  };
}

/** Компактная подпись тика: 12.3k / 4.5M / целое / одна десятая. */
export function formatTick(value: number): string {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return roundTo(value / 1_000_000, 1) + 'M';
  if (abs >= 10_000) return Math.round(value / 1000) + 'k';
  if (abs >= 1000) return roundTo(value / 1000, 1) + 'k';
  if (Number.isInteger(value)) return String(value);
  if (abs < 0.01) return value.toExponential(1);
  return roundTo(value, abs < 1 ? 2 : 1).toString();
}

// ===== Паддинги панели =====

/** Что занимает место вокруг поля графика. Строка или true — элемент присутствует. */
export interface PaddingInput {
  title?: string | boolean;
  subtitle?: string | boolean;
  xLabel?: string | boolean;
  yLabel?: string | boolean;
  /** Рисуются ли подписи тиков по осям (деф. true). */
  xTicks?: boolean;
  yTicks?: boolean;
  /** Длина самой длинной подписи Y в символах (деф. 5). */
  yTickChars?: number;
  /** Строк легенды НАД полем графика. */
  legendRows?: number;
  legendRowHeight?: number;
  /** Место справа под вертикальную легенду/подписи. */
  rightGutter?: number;
}

export interface Padding {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Прямоугольник поля графика внутри панели. */
export interface PlotBox {
  padding: Padding;
  x: number;
  y: number;
  width: number;
  height: number;
}

const PAD_BASE = 12;
const TITLE_H = 22;
const SUBTITLE_H = 16;
const LEGEND_GAP = 8;
const X_TICK_H = 16;
const AXIS_LABEL_H = 18;
const Y_LABEL_W = 16;
const Y_TICK_MIN_W = 30;
const CHAR_W = 0.62;

export const LEGEND_ROW_H = 16;

function present(v: string | boolean | undefined): boolean {
  return typeof v === 'string' ? v.length > 0 : v === true;
}

/** Ширина колонки подписей Y по числу символов. */
export function yTickGutter(chars = 5, fontSize: number = CHART_FONT.tick): number {
  return Math.max(Y_TICK_MIN_W, Math.ceil(chars * fontSize * CHAR_W) + 8);
}

/** Паддинги панели по фактическому набору подписей: ничего не рисуем — ничего не резервируем. */
export function computePadding(input: PaddingInput = {}): Padding {
  const hasYTicks = input.yTicks !== false;
  const hasXTicks = input.xTicks !== false;
  const legendRows = Math.max(0, Math.floor(input.legendRows ?? 0));
  const legendRowH = input.legendRowHeight ?? LEGEND_ROW_H;

  const left =
    PAD_BASE +
    (hasYTicks ? yTickGutter(input.yTickChars ?? 5) : 0) +
    (present(input.yLabel) ? Y_LABEL_W : 0);

  const top =
    PAD_BASE +
    (present(input.title) ? TITLE_H : 0) +
    (present(input.subtitle) ? SUBTITLE_H : 0) +
    (legendRows > 0 ? legendRows * legendRowH + LEGEND_GAP : 0);

  const bottom = PAD_BASE + (hasXTicks ? X_TICK_H : 0) + (present(input.xLabel) ? AXIS_LABEL_H : 0);

  const right = PAD_BASE + Math.max(0, input.rightGutter ?? 0);

  return { left, right, top, bottom };
}

/** Поле графика: паддинги + внутренний прямоугольник (не меньше 1×1). */
export function computePlotBox(width: number, height: number, input: PaddingInput = {}): PlotBox {
  const padding = computePadding(input);
  const w = Math.max(1, finite(width) - padding.left - padding.right);
  const h = Math.max(1, finite(height) - padding.top - padding.bottom);
  return { padding, x: padding.left, y: padding.top, width: w, height: h };
}
