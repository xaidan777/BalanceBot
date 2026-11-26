// Конфиг дашборда конкретного проекта. По умолчанию — нулевая конфигурация:
// заданы только title и подпись оси, всё остальное дашборд находит в логах сам
// (Aggregated.discovered) и достраивает панели через buildAutoPanels().
// Ниже, в комментарии, лежит полный образец со всеми 13 типами панелей.

import type { DashboardConfig } from '@/types/config';

export const dashboardConfig: Partial<DashboardConfig> = {
  title: 'BalanceBot',
  axis: { label: 'Unit' },
};

export default dashboardConfig;

/* ============================================================================
ПОЛНЫЙ ОБРАЗЕЦ КОНФИГА (скопировать нужное в dashboardConfig выше).
Ни одно поле не обязательно: любое из них только уточняет представление.

export const dashboardConfig: Partial<DashboardConfig> = {
  // Заголовок приложения.
  title: 'HEXSTORM — Balance',

  // Ось прогрессии. min/max задают диапазон, вне которого прогон считается repeat;
  // step — шаг тиков. Без min/max границы берутся из данных.
  axis: { label: 'Level', min: 1, max: 30, step: 1 },

  // Классификация исхода. ignore выбрасывает записи из агрегатов целиком.
  outcomes: {
    success: ['victory', 'win'],
    failure: ['defeat', 'timeout'],
    ignore: ['aborted'],
  },

  // Фильтр перепрохождений: 'watermark' (по ватерлинии, дефолт),
  // 'none' (не фильтровать), 'all' (repeat только вне диапазона оси).
  repeat: { mode: 'watermark' },

  // Подписи, цвета, форматы и способ свёртки метрик.
  // format: 'int' | 'float' | 'percent' | 'duration' (секунды) | 'compact'
  // agg:    'avg' | 'sum' | 'max' | 'min'
  // Первая метрика списка считается основной: по ней строятся policyCompare и runsTimeline.
  metrics: [
    { key: 'income_total', label: 'Слёзы за бой', color: '#4e79a7', format: 'compact', agg: 'avg' },
    { key: 'kills', label: 'Убийства', format: 'int', agg: 'avg' },
    { key: 'reward', label: 'Награда', format: 'compact', agg: 'avg' },
    { key: 'duration_sec', label: 'Длительность', format: 'duration', agg: 'avg' },
    { key: 'wave_reached', label: 'Волна', format: 'int', agg: 'max' },
  ],

  // Палитры и порядок категорий. Ключ = имя разреза (breakdowns), имя матрицы (matrices)
  // либо произвольное имя палитры, которое панель получает через spec.palette.
  categories: {
    enemies: {
      label: 'Враги',
      order: ['arrow', 'interceptor', 'fighter', 'bomber', 'jammer', 'gasmant'],
      colors: {
        arrow: '#edc948',
        interceptor: '#76b7b2',
        fighter: '#9c755f',
        bomber: '#e15759',
        jammer: '#bab0ac',
        gasmant: '#b07aa1',
      },
    },
    income_by_source: {
      label: 'Источники дохода',
      order: ['buildings', 'enemies'],
      colors: { buildings: '#4e79a7', enemies: '#f28e2b' },
    },
  },

  // Подписи и цвета групп choices[].group и spend[].group.
  groups: {
    bonus: { label: 'Бонусы депо', color: '#59a14f' },
    skill: { label: 'Дерево навыков', color: '#4e79a7' },
    boost: { label: 'Бусты', color: '#f28e2b' },
  },

  // Состав и порядок панелей. Если panels задан — авто-панели НЕ добавляются.
  // Ниже перечислены все 13 типов.
  panels: [
    { type: 'successRate', title: 'Winrate по уровням', height: 260 },
    { type: 'summaryTable', title: 'Сводка', columns: ['kills', 'income_total', 'duration_sec'] },
    { type: 'metricLine', title: 'Экономика', metric: 'income_total', secondary: 'reward', height: 260 },
    { type: 'breakdownLines', title: 'Доход по врагам', source: 'income_by_enemy', palette: 'enemies', height: 300 },
    { type: 'matrixRows', title: 'Урон по волнам', source: 'damage_by_wave', palette: 'enemies', outcome: 'failure' },
    { type: 'matrixHeatmap', title: 'Урон по волнам (карта)', source: 'damage_by_wave', height: 340 },
    { type: 'choiceTimeline', title: 'Подобранные бонусы', group: 'bonus', height: 260 },
    { type: 'spendTable', title: 'Покупки перед уровнем', groups: ['skill', 'boost'], height: 420 },
    { type: 'economyBalance', title: 'Мета-экономика', have: 'currency', need: 'needed_total', height: 280 },
    { type: 'policyCompare', title: 'Стратегии', metric: 'kills', height: 260 },
    { type: 'runsTimeline', title: 'Прогресс цикла', metric: 'reward', height: 260 },
    { type: 'leaderboard', title: 'Опасность врагов', dataset: 'danger', valueKey: 'danger', labelKey: 'enemy', height: 320 },
    { type: 'scatter', title: 'Замер vs дизайн', dataset: 'danger', xKey: 'measured', yKey: 'designed', labelKey: 'enemy', height: 320 },
  ],

  // Внешние датасеты. Ключ используется в панелях leaderboard/scatter (spec.dataset),
  // путь к файлу задаётся в balancebot.paths.json -> datasets[ключ].
  sources: {
    datasets: {
      danger: 'Опасность врагов (danger-inspector)',
    },
  },
};
============================================================================ */
