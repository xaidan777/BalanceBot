// Нейтральная тёмная тема примитивов графиков: фон рамки, оси, сетка, текст, тултип.
// Здесь только "хром" — цвета категорий сюда не попадают, они приходят из config/palette.

export const CHART_THEME = {
  frameBg: '#17181c',
  frameBorder: '#26282f',
  title: '#e8e9ec',
  subtitle: '#8d919b',
  axis: '#6b7079',
  grid: '#2c2f36',
  text: '#c6c9d0',
  textMuted: '#8d919b',
  marker: '#e8e9ec',
  markerHalo: 'rgba(0,0,0,0.55)',
  tooltipBg: 'rgba(12,13,16,0.96)',
  tooltipBorder: '#3a3d45',
  tooltipText: '#e8e9ec',
} as const;

export type ChartThemeKey = keyof typeof CHART_THEME;

/** Базовые размеры шрифтов примитивов (используются в расчёте паддингов). */
export const CHART_FONT = {
  title: 13,
  subtitle: 10,
  tick: 10,
  axisLabel: 11,
  legend: 10,
} as const;
