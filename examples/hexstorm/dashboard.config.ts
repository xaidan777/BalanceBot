// Конфиг дашборда BalanceBot под HEXSTORM: ось Level 1..40, исходы victory/defeat,
// метрики экономики и боя, палитра врагов (цвета из _utils/statistics/src/utils/constants.ts),
// группы choices/spend и полный набор панелей (все 13 типов).
// Конфиг НЕ обязателен: без него дашборд соберёт панели по Aggregated.discovered.
// Импорт типов дан относительным путём — при копировании файла в engine/dashboard/src/
// замените его на алиас '@/types/config'.

import type { DashboardConfig } from '../../engine/dashboard/src/types/config';

// Цвета типов врагов. Ключ = категория матрицы damage_by_wave и разреза income_by_enemy:
// базовый тип пишется как есть, тир-вариант — как '<type>_t<N>' (см. adapter.hexstorm.js).
const ENEMY_COLORS: Record<string, string> = {
  arrow: '#fdcf82',
  arrow_t2: '#e0a13c',
  interceptor: '#59e3e2',
  interceptor_t2: '#2fb3b2',
  fighter: '#67331a',
  fighter_t2: '#8fb8d8',
  bomber: '#e53935',
  bomber_t2: '#b71c1c',
  jammer: '#c3c3c3',
  gasmant: '#9b59b6',
  missile_rocket: '#808080',
  boss: '#fd79a8',
  unknown: '#5a5a5a',
};

const ENEMY_ORDER: string[] = [
  'arrow',
  'arrow_t2',
  'interceptor',
  'interceptor_t2',
  'fighter',
  'fighter_t2',
  'bomber',
  'bomber_t2',
  'jammer',
  'gasmant',
  'missile_rocket',
  'boss',
];

const hexstormConfig: DashboardConfig = {
  title: 'HEXSTORM — BalanceBot',

  // Ось прогрессии — номер миссии кампании (levelManager.currentLevel, 1-based).
  axis: { label: 'Level', min: 1, max: 40, step: 1 },

  // Исходы из adapter.getRunReport(): победа/поражение; оборванные прогоны не считаем.
  outcomes: {
    success: ['victory', 'win'],
    failure: ['defeat'],
    ignore: ['aborted', 'in_progress'],
  },

  // Автобот гоняет главу циклами: повторные победы на уже взятой высоте — фарм.
  repeat: { mode: 'watermark' },

  metrics: [
    { key: 'kills', label: 'Убито врагов', color: '#59e3e2', format: 'int', agg: 'avg' },
    { key: 'income_total', label: 'Слёзы за уровень', color: '#fdcf82', format: 'compact', agg: 'avg' },
    { key: 'income_from_buildings', label: 'Слёзы со строений', color: '#e68352', format: 'compact', agg: 'avg' },
    { key: 'income_from_enemies', label: 'Слёзы с врагов', color: '#89e5dc', format: 'compact', agg: 'avg' },
    { key: 'reward', label: 'Награда меты', color: '#21fcfe', format: 'compact', agg: 'avg' },
    { key: 'duration_sec', label: 'Длительность', color: '#e5dbba', format: 'duration', agg: 'avg' },
    { key: 'wave_reached', label: 'Дошёл до волны', color: '#c3c3c3', format: 'int', agg: 'avg' },
    { key: 'waves_total', label: 'Волн в миссии', color: '#8a8a8a', format: 'int', agg: 'max' },
    { key: 'base_hp_left', label: 'HP базы в конце', color: '#8be08b', format: 'int', agg: 'avg' },
    { key: 'base_hp_percent', label: 'HP базы, %', color: '#8be08b', format: 'percent', agg: 'avg' },
    { key: 'buildings_built', label: 'Построено строений', color: '#a29bfe', format: 'int', agg: 'avg' },
    { key: 'buildings_lost', label: 'Потеряно строений', color: '#ff4444', format: 'int', agg: 'avg' },
    { key: 'bonuses_taken', label: 'Взято бонусов', color: '#f39c12', format: 'int', agg: 'avg' },
    { key: 'spend_skill_total', label: 'Потрачено на дерево', color: '#59e3e2', format: 'compact', agg: 'avg' },
    { key: 'spend_boost_total', label: 'Потрачено на бусты', color: '#fdcf82', format: 'compact', agg: 'avg' },
  ],

  categories: {
    // Палитра врагов: на неё ссылаются панели через palette: 'enemies'.
    enemies: { label: 'Враги', order: ENEMY_ORDER, colors: ENEMY_COLORS },
    // Те же цвета под именами самих разрезов — чтобы панели без palette тоже красились.
    income_by_enemy: { label: 'Доход по типам врагов', order: ENEMY_ORDER, colors: ENEMY_COLORS },
    damage_by_wave: { label: 'Урон по волнам', order: ENEMY_ORDER, colors: ENEMY_COLORS },
    income_by_source: {
      label: 'Источник дохода',
      order: ['buildings', 'enemies'],
      colors: { buildings: '#e68352', enemies: '#59e3e2' },
    },
    buildings_by_type: {
      label: 'Построено по типам',
      order: ['collector', 'gun', 'freeze', 'railgun', 'capacitor', 'dronary'],
      colors: {
        collector: '#fdcf82',
        gun: '#59e3e2',
        freeze: '#74b9ff',
        railgun: '#a29bfe',
        capacitor: '#21fcfe',
        dronary: '#8be08b',
      },
    },
    kills_by_wave: { label: 'Убийства по волнам', colors: { total: '#59e3e2' } },
    meta_upgrades: {
      label: 'Ранги мета-прокачки',
      order: ['hull', 'generator', 'turretsDamage', 'turretsFireRate', 'startingPoints', 'droneDamage'],
      colors: {
        hull: '#8be08b',
        generator: '#fdcf82',
        turretsDamage: '#ff4444',
        turretsFireRate: '#f39c12',
        startingPoints: '#59e3e2',
        droneDamage: '#a29bfe',
      },
    },
  },

  groups: {
    bonus: { label: 'Бонусы депо', color: '#21fcfe' },
    skill: { label: 'Дерево навыков', color: '#59e3e2' },
    boost: { label: 'Бусты корабля', color: '#fdcf82' },
  },

  panels: [
    // 1. Проходимость кампании — главный график.
    { type: 'successRate', title: 'Winrate по миссиям', height: 260 },

    // 2. Сводка: попытки, winrate и ключевые средние.
    {
      type: 'summaryTable',
      title: 'Сводка по миссиям',
      columns: ['kills', 'income_total', 'reward', 'duration_sec', 'wave_reached', 'buildings_lost'],
    },

    // 3-4. Экономика уровня и её отдача в мету.
    { type: 'metricLine', title: 'Слёзы за уровень против награды', metric: 'income_total', secondary: 'reward', height: 260 },
    { type: 'metricLine', title: 'Убийства и длительность', metric: 'kills', secondary: 'duration_sec', height: 240 },

    // 5. Откуда идёт доход: строения против врагов.
    { type: 'breakdownLines', title: 'Источники дохода', source: 'income_by_source', palette: 'income_by_source', height: 280 },

    // 6. Кто именно приносит слёзы.
    { type: 'breakdownLines', title: 'Доход по типам врагов', source: 'income_by_enemy', palette: 'enemies', height: 300 },

    // 7. Что бот успевает построить.
    { type: 'breakdownLines', title: 'Постройки по типам', source: 'buildings_by_type', palette: 'buildings_by_type', height: 260 },

    // 8. Профиль урона по волнам в ПРОИГРАННЫХ прогонах — где именно ломается миссия.
    { type: 'matrixRows', title: 'Урон по волнам (поражения)', source: 'damage_by_wave', palette: 'enemies', outcome: 'failure' },

    // 9. Тепловая карта того же среза: уровень x волна.
    { type: 'matrixHeatmap', title: 'Урон: уровень x волна', source: 'damage_by_wave', height: 340 },

    // 10. Когда бот забирает бонусы депо.
    { type: 'choiceTimeline', title: 'Бонусы депо во времени прогона', group: 'bonus', height: 280 },

    // 11. Что куплено перед миссией.
    { type: 'spendTable', title: 'Покупки перед миссией', groups: ['skill', 'boost'], height: 420 },

    // 12. Дефицит меты: сколько есть кристаллов против стоимости всего открытого.
    { type: 'economyBalance', title: 'Мета: есть против нужно', have: 'currency', need: 'needed_total', height: 280 },

    // 13. Сравнение политик по результативности.
    { type: 'policyCompare', title: 'Политики: убийства', metric: 'kills', height: 260 },

    // 14. Накопление награды внутри одного прохода главы.
    { type: 'runsTimeline', title: 'Награда по ходу прохождения', metric: 'reward', height: 260 },

    // 15-16. Внешний датасет: опасность врагов замер против замысла.
    { type: 'leaderboard', title: 'Опасность врагов (замер)', dataset: 'danger', valueKey: 'measured', labelKey: 'label', height: 320 },
    { type: 'scatter', title: 'Замер против проекта', dataset: 'danger', xKey: 'designed', yKey: 'measured', labelKey: 'label', height: 340 },
  ],

  // Имя датасета должно совпадать с ключом в engine/dashboard/balancebot.paths.json.
  sources: {
    datasets: { danger: '../../examples/hexstorm/sample-dataset.json' },
  },
};

export default hexstormConfig;
