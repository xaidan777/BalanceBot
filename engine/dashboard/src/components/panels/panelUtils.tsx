// Общие помощники панелей: пустое состояние, порядок бакетов/категорий,
// градиент теплокарт и доступ к внешним датасетам через zustand-стор.
// Домен игры здесь не зашит: всё строится по ключам, найденным в логах и датасетах.

import { useEffect, useMemo } from 'react';
import { Layer, Stage, Text } from 'react-konva';
import { ChartFrame } from '@/components/charts';
import { formatValue } from '@/utils/palette';
import type { Aggregated, AggregatedUnit } from '@/utils/aggregate';
import type { DashboardConfig } from '@/types/config';
import { useLogStore } from '@/store/useLogStore';

/** Нейтральная служебная палитра панелей (не брендовая). */
export const UI = {
  frameBg: '#1f1f23',
  rowEven: '#26262a',
  rowOdd: '#212125',
  axis: '#9ca3af',
  grid: '#3a3a40',
  gridSoft: '#2c2c32',
  text: '#e4e4e7',
  head: '#f4f4f5',
  muted: '#8b8b93',
  accent: '#a8b3c4',
  have: '#5b9dbd',
  need: '#c9a05a',
  good: '#4f9d78',
  bad: '#b4574a',
  error: '#d97066',
} as const;

interface EmptyStateProps {
  width: number;
  height: number;
  title: string;
  message?: string;
  subtitle?: string;
  tone?: 'muted' | 'error';
}

/** Заглушка панели: рамка с текстом. Панель никогда не возвращает null. */
export function EmptyState({ width, height, title, message = 'No data', subtitle, tone = 'muted' }: EmptyStateProps) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  return (
    <Stage width={w} height={h}>
      <Layer>
        <ChartFrame x={0} y={0} width={w} height={h} title={title} subtitle={subtitle}>
          <Text
            x={16}
            y={Math.min(52, Math.max(24, h / 2 - 6))}
            width={Math.max(20, w - 32)}
            text={message}
            fill={tone === 'error' ? UI.error : UI.muted}
            fontSize={12}
          />
        </ChartFrame>
      </Layer>
    </Stage>
  );
}

/** Юниты в порядке оси прогрессии. */
export function unitsOf(agg: Aggregated): AggregatedUnit[] {
  return Array.from(agg.byUnit.values()).sort((a, b) => a.unit - b.unit);
}

/** Подпись юнита с фолбэком на число. */
export function unitLabel(u: AggregatedUnit): string {
  return u.label || String(u.unit);
}

/** Бакеты матрицы: числовые сортируются численно, прочие — лексикографически. */
export function sortBuckets(keys: Iterable<string>): string[] {
  const list = Array.from(new Set(Array.from(keys)));
  const numeric = list.every((k) => k.trim() !== '' && Number.isFinite(Number(k)));
  if (numeric) return list.sort((a, b) => Number(a) - Number(b));
  return list.sort((a, b) => a.localeCompare(b));
}

/**
 * Порядок категорий: сначала config.categories[palette].order (только встреченные),
 * затем остальные по весу (обычно сумма значений), при равенстве — по алфавиту.
 */
export function orderCategories(
  keys: Iterable<string>,
  palette: string | undefined,
  config: DashboardConfig,
  weight?: (key: string) => number,
): string[] {
  const found = new Set(Array.from(keys));
  const declared = (palette ? config.categories?.[palette]?.order : undefined) ?? [];
  const head = declared.filter((k) => found.has(k));
  const rest = Array.from(found).filter((k) => !head.includes(k));
  rest.sort((a, b) => {
    if (weight) {
      const d = weight(b) - weight(a);
      if (Math.abs(d) > 1e-9) return d;
    }
    return a.localeCompare(b);
  });
  return [...head, ...rest];
}

const HEAT_FALLBACK: [number, number, number] = [34, 37, 45];

const HEAT_STOPS: Array<[number, number, number]> = [
  [34, 37, 45],
  [45, 71, 92],
  [58, 112, 118],
  [112, 150, 108],
  [190, 176, 96],
  [224, 148, 78],
  [212, 90, 74],
];

/** Цвет ячейки теплокарты по нормированному t в [0,1]. */
export function heatColor(t: number): string {
  const v = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  const pos = v * (HEAT_STOPS.length - 1);
  const i = Math.min(HEAT_STOPS.length - 1, Math.floor(pos));
  const f = pos - i;
  const a = HEAT_STOPS[i] ?? HEAT_FALLBACK;
  const b = HEAT_STOPS[Math.min(HEAT_STOPS.length - 1, i + 1)] ?? a;
  const mix = (ai: number, bi: number) => Math.round(ai + (bi - ai) * f);
  return `rgb(${mix(a[0], b[0])},${mix(a[1], b[1])},${mix(a[2], b[2])})`;
}

/** Стопы того же градиента для Konva fillLinearGradientColorStops. */
export function heatGradientStops(): Array<number | string> {
  const out: Array<number | string> = [];
  HEAT_STOPS.forEach((_, i) => {
    const t = i / (HEAT_STOPS.length - 1);
    out.push(t, heatColor(t));
  });
  return out;
}

/** Контрастный цвет текста поверх ячейки теплокарты. */
export function heatTextColor(t: number): string {
  return t > 0.62 ? '#1b1b1f' : '#e8e8ec';
}

/** Короткий формат числа (через контрактный formatValue). */
export function compact(value: number): string {
  return formatValue(value, 'compact');
}

/** Обрезка подписи под ширину колонки. */
export function ellipsize(text: string, maxChars: number): string {
  const s = String(text ?? '');
  if (maxChars <= 1 || s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(1, maxChars - 1))}…`;
}

/** Шаг прореживания подписей оси, чтобы они не наезжали друг на друга. */
export function labelStep(count: number, widthPx: number, minPx = 26): number {
  const fits = Math.max(1, Math.floor(widthPx / minPx));
  return Math.max(1, Math.ceil(count / fits));
}

// ===== Внешние датасеты =====

export type DatasetRow = Record<string, unknown>;

const ROW_CONTAINER_KEYS = ['rows', 'items', 'data', 'entries', 'records', 'list', 'values'];
const LABEL_KEYS = ['key', 'label', 'name', 'id', 'title'];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function objectChildren(v: unknown): number {
  if (Array.isArray(v)) return v.filter(isObj).length;
  if (isObj(v)) return Object.values(v).filter(isObj).length;
  return 0;
}

function fromArray(arr: unknown[]): DatasetRow[] {
  const rows: DatasetRow[] = [];
  arr.forEach((item, i) => {
    if (isObj(item)) rows.push(item);
    else if (typeof item === 'number' || typeof item === 'string') rows.push({ key: String(i), value: item });
  });
  return rows;
}

function fromDict(dict: Record<string, unknown>): DatasetRow[] {
  const rows: DatasetRow[] = [];
  for (const [key, v] of Object.entries(dict)) {
    if (isObj(v)) rows.push({ key, ...v });
    else if (typeof v === 'number') rows.push({ key, value: v });
  }
  return rows;
}

/**
 * Приводит произвольный JSON-датасет к списку строк.
 * Понимает массив объектов, { rows|items|data: [...] }, словарь ключ->объект и словарь ключ->число.
 */
export function datasetRows(raw: unknown): DatasetRow[] {
  if (Array.isArray(raw)) return fromArray(raw);
  if (!isObj(raw)) return [];

  for (const key of ROW_CONTAINER_KEYS) {
    const v = raw[key];
    if (Array.isArray(v)) return fromArray(v);
    if (isObj(v) && objectChildren(v) > 0) return fromDict(v);
  }

  // Корень как словарь строк подходит, если большинство значений — объекты.
  const total = Object.keys(raw).length;
  const objects = Object.values(raw).filter(isObj).length;
  if (objects > 0 && objects * 2 >= total) return fromDict(raw);

  // Иначе берём самое «населённое» вложенное поле (например enemies в danger-сводке).
  let best: { rows: DatasetRow[]; n: number } = { rows: [], n: 0 };
  for (const v of Object.values(raw)) {
    const n = objectChildren(v);
    if (n <= best.n) continue;
    best = { rows: Array.isArray(v) ? fromArray(v) : isObj(v) ? fromDict(v) : [], n };
  }
  if (best.rows.length) return best.rows;
  return fromDict(raw);
}

/** Значение по ключу или по пути через точку ("perBuild.B0.mean"). */
export function getPath(row: DatasetRow, path: string): unknown {
  if (!path) return undefined;
  if (path in row) return row[path];
  let cur: unknown = row;
  for (const part of path.split('.')) {
    if (!isObj(cur)) return undefined;
    cur = cur[part];
  }
  return cur;
}

/** Конечное число по пути либо null. */
export function rowNum(row: DatasetRow, path: string): number | null {
  const v = getPath(row, path);
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Подпись строки: явный labelKey, затем key/label/name/id/title, затем порядковый номер. */
export function rowText(row: DatasetRow, path: string | undefined, index: number): string {
  if (path) {
    const v = getPath(row, path);
    if (typeof v === 'string' || typeof v === 'number') return String(v);
  }
  for (const k of LABEL_KEYS) {
    const v = row[k];
    if (typeof v === 'string' || typeof v === 'number') return String(v);
  }
  return `#${index + 1}`;
}

/** Плоские поля строки для тултипа: "ключ: значение". */
export function rowFields(row: DatasetRow, limit = 8): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(row)) {
    if (out.length >= limit) break;
    if (typeof v === 'number') out.push(`${k}: ${Number.isInteger(v) ? v : v.toFixed(2)}`);
    else if (typeof v === 'string') out.push(`${k}: ${ellipsize(v, 28)}`);
    else if (typeof v === 'boolean') out.push(`${k}: ${v}`);
  }
  return out;
}

interface DatasetState {
  rows: DatasetRow[];
  ready: boolean;
}

/**
 * Датасет из стора по имени; при отсутствии запрашивает загрузку один раз.
 * ready=false — данные ещё не пришли, панель показывает "Loading dataset".
 */
export function useDataset(name: string): DatasetState {
  const datasets = useLogStore((s) => s.datasets) as unknown as Record<string, unknown> | undefined;
  const loadDataset = useLogStore((s) => s.loadDataset);
  const raw = name && datasets ? datasets[name] : undefined;

  useEffect(() => {
    if (!name || raw !== undefined || typeof loadDataset !== 'function') return;
    void loadDataset(name);
  }, [name, raw, loadDataset]);

  const rows = useMemo(() => datasetRows(raw), [raw]);
  return { rows, ready: raw !== undefined };
}
