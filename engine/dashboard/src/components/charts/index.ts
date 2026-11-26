// Примитивы графиков BalanceBot: рамка, оси, легенда, пустое состояние, hover, математика.
// Панели импортируют только отсюда.

export { ChartFrame } from './ChartFrame';
export { ChartAxes, makeLinearTicks, makeIntegerTicks } from './ChartAxes';
export {
  ChartLegend,
  LEGEND_ROW_HEIGHT,
  layoutLegend,
  legendHeight,
  legendItemWidth,
  legendRowCount,
  type LegendItem,
  type PlacedLegendItem,
} from './ChartLegend';
export { EmptyState, EmptyStateBody, EMPTY_STATE_MESSAGE } from './EmptyState';
export { HoverTracker, type HoverPoint } from './HoverTracker';
export { CHART_FONT, CHART_THEME, type ChartThemeKey } from './chartTheme';
export {
  LEGEND_ROW_H,
  clamp,
  computePadding,
  computePlotBox,
  extent,
  finite,
  formatTick,
  inverseLinearScale,
  lerp,
  linearScale,
  niceDomain,
  niceIntStep,
  niceMax,
  niceStep,
  roundTo,
  verticalScale,
  yTickGutter,
  type Padding,
  type PaddingInput,
  type PlotBox,
  type Scale,
  type Tick,
} from './chartMath';
export { usePanelScale, type PanelScale, type PanelScaleInput } from './usePanelScale';
