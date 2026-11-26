// Рамка панели: фон со скруглением, заголовок, подзаголовок; дети рисуются поверх.
// Рендерится внутри Layer (react-konva Group), Stage создаёт сама панель.

import type { PropsWithChildren } from 'react';
import { Group, Rect, Text } from 'react-konva';
import { CHART_FONT, CHART_THEME } from './chartTheme';

interface Props {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  subtitle?: string;
  bg?: string;
}

export function ChartFrame({
  x,
  y,
  width,
  height,
  title,
  subtitle,
  bg = CHART_THEME.frameBg,
  children,
}: PropsWithChildren<Props>) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const textW = Math.max(1, w - 28);

  return (
    <Group x={x} y={y}>
      <Rect
        x={0}
        y={0}
        width={w}
        height={h}
        fill={bg}
        stroke={CHART_THEME.frameBorder}
        strokeWidth={1}
        cornerRadius={8}
        shadowColor="#000"
        shadowBlur={6}
        shadowOpacity={0.35}
        listening={false}
      />
      <Text
        text={title}
        x={14}
        y={10}
        width={textW}
        fontSize={CHART_FONT.title}
        fontStyle="bold"
        fill={CHART_THEME.title}
        wrap="none"
        ellipsis
        listening={false}
      />
      {subtitle ? (
        <Text
          text={subtitle}
          x={14}
          y={28}
          width={textW}
          fontSize={CHART_FONT.subtitle}
          fill={CHART_THEME.subtitle}
          wrap="none"
          ellipsis
          listening={false}
        />
      ) : null}
      {children}
    </Group>
  );
}
