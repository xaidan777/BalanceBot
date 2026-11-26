/** @type {import('tailwindcss').Config} */
// Нейтральная палитра каркаса: без бренда конкретной игры.
// Значения синхронизированы с PROJECT_COLORS в src/utils/palette.ts.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Поверхности и текст
        surface: '#17191d',
        'surface-alt': '#1e2126',
        panel: '#22262c',
        border: '#31363e',
        ink: '#e6e8ea',
        'ink-dim': '#a8aeb6',
        'ink-muted': '#6f7680',
        // Семантика графиков
        accent: '#4e79a7',
        'accent-soft': '#a0cbe8',
        success: '#59a14f',
        failure: '#e15759',
        warning: '#edc948',
        info: '#76b7b2',
        neutral: '#bab0ac',
        grid: '#2b3037',
        axis: '#4c535c',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
