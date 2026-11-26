// Горизонтальная легенда категорий с переносом по строкам.
// Цвета приходят готовыми (из config/palette) — легенда их не выбирает.
// Панель считает высоту заранее через legendRowCount/legendHeight и отдаёт её в computePadding.

import { Group, Rect, Text } from 'react-konva';
import { CHART_FONT, CHART_THEME } from './chartTheme';
import { LEGEND_ROW_H } from './chartMath';

export interface LegendItem {
  key: string;
  label: string;
  color: string;
}

interface Props {
  x: number;
  y: number;
  width: number;
  items: LegendItem[];
  fontSize?: number;
}

const SWATCH = 10;
const SWATCH_GAP = 6;
const ITEM_GAP = 16;
const CHAR_W = 0.62;

export const LEGEND_ROW_HEIGHT = LEGEND_ROW_H;

/** Ширина элемента легенды по оценке ширины подписи. */
export function legendItemWidth(label: string, fontSize: number = CHART_FONT.legend): number {
  const text = Math.ceil(String(label).length * fontSize * CHAR_W);
  return SWATCH + SWATCH_GAP + text + ITEM_GAP;
}

export interface PlacedLegendItem extends LegendItem {
  x: number;
  y: number;
  row: number;
}

/** Раскладка легенды по строкам в заданной ширине. */
export function layoutLegend(
  items: LegendItem[],
  width: number,
  fontSize: number = CHART_FONT.legend,
  rowHeight: number = LEGEND_ROW_HEIGHT,
): { placed: PlacedLegendItem[]; rows: number } {
  const maxW = Math.max(1, width);
  const placed: PlacedLegendItem[] = [];
  let row = 0;
  let cursor = 0;

  for (const item of items) {
    const w = legendItemWidth(item.label, fontSize);
    if (cursor > 0 && cursor + w > maxW) {
      row += 1;
      cursor = 0;
    }
    placed.push({ ...item, x: cursor, y: row * rowHeight, row });
    cursor += w;
  }

  return { placed, rows: items.length ? row + 1 : 0 };
}

/** Сколько строк займёт легенда — для расчёта верхнего паддинга панели. */
export function legendRowCount(items: LegendItem[], width: number, fontSize: number = CHART_FONT.legend): number {
  return layoutLegend(items, width, fontSize).rows;
}

/** Высота легенды в пикселях. */
export function legendHeight(
  items: LegendItem[],
  width: number,
  fontSize: number = CHART_FONT.legend,
  rowHeight: number = LEGEND_ROW_HEIGHT,
): number {
  return legendRowCount(items, width, fontSize) * rowHeight;
}

export function ChartLegend({ x, y, width, items, fontSize = CHART_FONT.legend }: Props) {
  if (!items.length) return null;
  const { placed } = layoutLegend(items, width, fontSize);
  const swatchY = Math.max(0, (fontSize - SWATCH) / 2);

  return (
    <Group x={x} y={y} listening={false}>
      {placed.map((item, i) => (
        <Group key={`${item.key}-${i}`} x={item.x} y={item.y}>
          <Rect y={swatchY} width={SWATCH} height={SWATCH} fill={item.color} cornerRadius={2} />
          <Text
            x={SWATCH + SWATCH_GAP}
            y={0}
            text={item.label}
            fontSize={fontSize}
            fill={CHART_THEME.text}
            wrap="none"
            ellipsis
          />
        </Group>
      ))}
    </Group>
  );
}
