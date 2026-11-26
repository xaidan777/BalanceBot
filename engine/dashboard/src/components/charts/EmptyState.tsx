// Единый рендер "нет данных" для всех панелей.
// EmptyState — самодостаточный Stage (панель возвращает его вместо своего графика).
// EmptyStateBody — та же рамка без Stage, если панель уже рисует свои Stage/Layer.

import { Layer, Stage, Text } from 'react-konva';
import { ChartFrame } from './ChartFrame';
import { CHART_THEME } from './chartTheme';

export const EMPTY_STATE_MESSAGE = 'No data';

interface Props {
  width: number;
  height: number;
  title: string;
  message?: string;
}

export function EmptyStateBody({ width, height, title, message = EMPTY_STATE_MESSAGE }: Props) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  return (
    <ChartFrame x={0} y={0} width={w} height={h} title={title}>
      <Text
        x={0}
        y={Math.max(44, h / 2 - 8)}
        width={w}
        align="center"
        text={message}
        fontSize={12}
        fill={CHART_THEME.textMuted}
        listening={false}
      />
    </ChartFrame>
  );
}

export function EmptyState({ width, height, title, message = EMPTY_STATE_MESSAGE }: Props) {
  const w = Math.max(1, width);
  const h = Math.max(96, height);
  return (
    <Stage width={w} height={h}>
      <Layer>
        <EmptyStateBody width={w} height={h} title={title} message={message} />
      </Layer>
    </Stage>
  );
}
