// Хук раскладки панели: паддинги по наличию подписей + готовые шкалы X/Y.
// Тонкая мемо-обёртка над computePlotBox/linearScale — вся математика в chartMath.

import { useMemo } from 'react';
import {
  computePlotBox,
  inverseLinearScale,
  linearScale,
  verticalScale,
  type PaddingInput,
  type PlotBox,
  type Scale,
} from './chartMath';

export interface PanelScaleInput extends PaddingInput {
  width: number;
  height: number;
  xMin: number;
  xMax: number;
  /** Нижняя граница Y, по умолчанию 0. */
  yMin?: number;
  yMax: number;
}

export interface PanelScale extends PlotBox {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  /** Домен -> пиксели внутри поля графика (без учёта смещения padding). */
  xScale: Scale;
  yScale: Scale;
  /** Пиксели поля графика -> домен X (для hit-теста курсора). */
  xInvert: Scale;
}

export function usePanelScale(input: PanelScaleInput): PanelScale {
  const {
    width,
    height,
    xMin,
    xMax,
    yMax,
    title,
    subtitle,
    xLabel,
    yLabel,
    xTicks,
    yTicks,
    yTickChars,
    legendRows,
    legendRowHeight,
    rightGutter,
  } = input;
  const yMin = input.yMin ?? 0;

  return useMemo<PanelScale>(() => {
    const box = computePlotBox(width, height, {
      title,
      subtitle,
      xLabel,
      yLabel,
      xTicks,
      yTicks,
      yTickChars,
      legendRows,
      legendRowHeight,
      rightGutter,
    });
    return {
      ...box,
      xMin,
      xMax,
      yMin,
      yMax,
      xScale: linearScale(xMin, xMax, 0, box.width),
      yScale: verticalScale(yMin, yMax, box.height),
      xInvert: inverseLinearScale(xMin, xMax, 0, box.width),
    };
  }, [
    width,
    height,
    xMin,
    xMax,
    yMin,
    yMax,
    title,
    subtitle,
    xLabel,
    yLabel,
    xTicks,
    yTicks,
    yTickChars,
    legendRows,
    legendRowHeight,
    rightGutter,
  ]);
}
