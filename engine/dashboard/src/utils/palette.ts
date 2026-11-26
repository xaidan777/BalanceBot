// Палитра дашборда: нейтральная, не брендовая.
// colorFor() разрешает цвет категории из конфига, иначе даёт детерминированный
// хеш-фолбэк — одна и та же категория всегда получает один и тот же цвет.

import type { DashboardConfig } from '@/types/config';
import { formatValue } from '@/utils/format';

// Реэкспорт: SPEC требует formatValue доступным из palette.
export { formatValue };

/** Семантические цвета интерфейса и графиков (совпадают с tailwind.config.js). */
export const PROJECT_COLORS: Record<string, string> = {
  bg: '#17191d',
  surface: '#1e2126',
  panel: '#22262c',
  border: '#31363e',
  text: '#e6e8ea',
  textDim: '#a8aeb6',
  muted: '#6f7680',
  grid: '#2b3037',
  axis: '#4c535c',
  accent: '#4e79a7',
  accentSoft: '#a0cbe8',
  success: '#59a14f',
  failure: '#e15759',
  warning: '#edc948',
  info: '#76b7b2',
  neutral: '#bab0ac',
};

/** Дефолтный ряд цветов для категорий (хеш-фолбэк и seriesColors). */
export const DEFAULT_PALETTE: string[] = [
  '#4e79a7',
  '#f28e2b',
  '#e15759',
  '#76b7b2',
  '#59a14f',
  '#edc948',
  '#b07aa1',
  '#ff9da7',
  '#9c755f',
  '#bab0ac',
  '#a0cbe8',
  '#ffbe7d',
  '#8cd17d',
  '#86bcb6',
  '#b6992d',
  '#d4a6c8',
];

// Общеупотребимые имена категорий -> семантический цвет.
const SEMANTIC_ALIASES: Record<string, string> = {
  win: PROJECT_COLORS.success,
  victory: PROJECT_COLORS.success,
  success: PROJECT_COLORS.success,
  lose: PROJECT_COLORS.failure,
  loss: PROJECT_COLORS.failure,
  defeat: PROJECT_COLORS.failure,
  failure: PROJECT_COLORS.failure,
  death: PROJECT_COLORS.failure,
  unknown: PROJECT_COLORS.muted,
  other: PROJECT_COLORS.neutral,
  total: PROJECT_COLORS.textDim,
};

/** FNV-1a: стабильный хеш строки между запусками. */
function hashString(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Детерминированный цвет по имени категории. */
export function hashColor(category: string): string {
  const key = String(category ?? '');
  if (!key) return PROJECT_COLORS.neutral;
  return DEFAULT_PALETTE[hashString(key) % DEFAULT_PALETTE.length];
}

/**
 * Цвет категории: палитра конфига -> одноимённая палитра -> семантический алиас -> хеш.
 * paletteName — имя разреза/матрицы либо явное имя палитры из config.categories.
 */
export function colorFor(category: string, paletteName: string | undefined, config: DashboardConfig): string {
  const key = String(category ?? '');
  const categories = config.categories ?? {};

  if (paletteName) {
    const direct = categories[paletteName]?.colors?.[key];
    if (direct) return direct;
  }

  const byOwnName = categories[key]?.colors?.[key];
  if (byOwnName) return byOwnName;

  const alias = SEMANTIC_ALIASES[key.toLowerCase()];
  if (alias) return alias;

  return hashColor(key);
}

/** Цвет группы choices/spend: config.groups[group].color -> хеш. */
export function colorForGroup(group: string, config: DashboardConfig): string {
  const explicit = config.groups?.[group]?.color;
  if (explicit) return explicit;
  return hashColor(group);
}

/** Порядок категорий: сначала заданный конфигом, затем остальные как пришли. */
export function orderCategories(keys: string[], paletteName: string | undefined, config: DashboardConfig): string[] {
  const order = (paletteName ? config.categories?.[paletteName]?.order : undefined) ?? [];
  if (!order.length) return [...keys];
  const rest = keys.filter((k) => !order.includes(k));
  return [...order.filter((k) => keys.includes(k)), ...rest];
}

/** Карта категория -> цвет для набора серий одной панели. */
export function seriesColors(keys: string[], paletteName: string | undefined, config: DashboardConfig): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of orderCategories(keys, paletteName, config)) {
    out[key] = colorFor(key, paletteName, config);
  }
  return out;
}

/** Цвет исхода прогона для сводных панелей. */
export function outcomeColor(kind: 'success' | 'failure'): string {
  return kind === 'success' ? PROJECT_COLORS.success : PROJECT_COLORS.failure;
}

/** hex -> rgba(): полупрозрачные заливки под линиями. */
export function withAlpha(hex: string, alpha: number): string {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
