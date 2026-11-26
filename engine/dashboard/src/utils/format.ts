// Форматирование чисел для панелей и таблиц.
// format='duration' трактует значение как СЕКУНДЫ (метрика duration_sec);
// для сырых миллисекунд есть formatDurationMs().

import type { MetricSpec } from '@/types/config';

export type ValueFormat = NonNullable<MetricSpec['format']>;

const COMPACT_STEPS: Array<{ limit: number; div: number; suffix: string }> = [
  { limit: 1e12, div: 1e12, suffix: 'T' },
  { limit: 1e9, div: 1e9, suffix: 'B' },
  { limit: 1e6, div: 1e6, suffix: 'M' },
  { limit: 1e3, div: 1e3, suffix: 'k' },
];

/** Конечное число или 0. */
export function safeNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Целое с разделителем тысяч. */
export function formatInt(value: number): string {
  const n = safeNumber(value);
  return Math.round(n).toLocaleString('en-US');
}

/** Дробное с адаптивным числом знаков: мелкие значения — точнее. */
export function formatFloat(value: number, digits?: number): string {
  const n = safeNumber(value);
  if (digits !== undefined) return n.toFixed(digits);
  const abs = Math.abs(n);
  if (abs === 0) return '0';
  if (abs >= 100) return n.toFixed(0);
  if (abs >= 10) return n.toFixed(1);
  if (abs >= 1) return n.toFixed(2);
  return n.toFixed(3);
}

/** Компактная нотация: 1234 -> 1.2k, 2500000 -> 2.5M. */
export function formatCompact(value: number): string {
  const n = safeNumber(value);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  for (const step of COMPACT_STEPS) {
    if (abs >= step.limit) {
      const scaled = abs / step.div;
      const text = scaled >= 100 ? scaled.toFixed(0) : scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
      return `${sign}${trimZeros(text)}${step.suffix}`;
    }
  }
  if (abs >= 10) return `${sign}${abs.toFixed(0)}`;
  if (abs >= 1) return `${sign}${trimZeros(abs.toFixed(1))}`;
  if (abs === 0) return '0';
  return `${sign}${trimZeros(abs.toFixed(2))}`;
}

/** Проценты: значение уже в процентах (0..100). */
export function formatPercent(value: number, digits = 1): string {
  const n = safeNumber(value);
  return `${trimZeros(n.toFixed(digits))}%`;
}

/** Длительность из секунд: 95 -> 1:35, 3725 -> 1:02:05. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(safeNumber(seconds)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${pad2(m)}:${pad2(s)}`;
  return `${m}:${pad2(s)}`;
}

/** Длительность из миллисекунд. */
export function formatDurationMs(ms: number): string {
  return formatDuration(safeNumber(ms) / 1000);
}

/** Единая точка форматирования значения метрики по спеке. */
export function formatValue(value: number, format?: MetricSpec['format']): string {
  const n = safeNumber(value);
  switch (format) {
    case 'int':
      return formatInt(n);
    case 'float':
      return formatFloat(n);
    case 'percent':
      return formatPercent(n);
    case 'duration':
      return formatDuration(n);
    case 'compact':
      return formatCompact(n);
    default:
      return formatCompact(n);
  }
}

/** Подпись оси/тика: короткая и без лишних нулей. */
export function formatTick(value: number): string {
  return formatCompact(value);
}

/** ISO-время -> локальная короткая метка. */
export function formatTimestamp(iso: string | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const d = new Date(t);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** snake_case / camelCase -> "Snake case". */
export function humanizeKey(key: string): string {
  const spaced = String(key)
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}
