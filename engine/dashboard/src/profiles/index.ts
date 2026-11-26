// Профили оформления: готовые DashboardConfig под жанр.
// Профиль отвечает на вопросы «что такое ось прогрессии», «что считать успехом»,
// «какие метрики важны» и «в каком порядке показывать панели».
// Claude в чужом проекте берёт профиль жанра и правит подписи, а не сочиняет конфиг с нуля.

import type { DashboardConfig } from '@/types/config';

export interface Profile {
  id: string;
  label: string;
  /** Одна строка: для кого профиль и на чём построен. */
  hint: string;
  config: Partial<DashboardConfig>;
}

// Палитра категорий по умолчанию: нейтральная, читается на тёмном фоне.
const NEUTRAL_CATEGORY_COLORS: Record<string, string> = {
  arrow: '#c9a05a',
  interceptor: '#5b9dbd',
  bomber: '#b4574a',
  fighter: '#8a6fb0',
  jammer: '#7d8590',
  gasmant: '#4f9d78',
  buildings: '#5b9dbd',
  enemies: '#c9a05a',
};

// ===== HEXSTORM: эталонный профиль, на нём собрано демо =====

const hexstorm: Profile = {
  id: 'hexstorm',
  label: 'HEXSTORM',
  hint: 'Эталон: tower defense с кампанией, мета-прокачкой и волнами',
  config: {
    title: 'HEXSTORM — BalanceBot',
    axis: { label: 'Level', step: 1 },
    outcomes: { success: ['win', 'victory'], failure: ['loss', 'defeat'] },
    repeat: { mode: 'watermark' },
    metrics: [
      { key: 'kills', label: 'Enemies killed', format: 'int', color: '#c9a05a' },
      { key: 'income_total', label: 'Tears collected', format: 'int', color: '#8a6fb0' },
      { key: 'income_from_buildings', label: 'Tears from minerals', format: 'int', color: '#5b9dbd' },
      { key: 'income_from_enemies', label: 'Tears from enemies', format: 'int', color: '#c9a05a' },
      { key: 'reward', label: 'Rewarded tears', format: 'int', color: '#4f9d78' },
      { key: 'duration_sec', label: 'Run time', format: 'duration', color: '#7d8590' },
      { key: 'waves_survived', label: 'Waves survived', format: 'int' },
    ],
    categories: {
      enemy: {
        label: 'Enemy type',
        order: ['arrow', 'interceptor', 'bomber', 'fighter', 'jammer', 'gasmant'],
        colors: NEUTRAL_CATEGORY_COLORS,
      },
      source: { label: 'Income source', order: ['buildings', 'enemies'], colors: NEUTRAL_CATEGORY_COLORS },
    },
    groups: {
      bonus: { label: 'In-run bonus' },
      skill: { label: 'Skill tree' },
      boost: { label: 'Ship boost' },
    },
    panels: [
      { type: 'successRate', title: 'Win % by level' },
      { type: 'summaryTable', title: 'Summary by level' },
      { type: 'metricLine', title: 'Tears: total and rewarded', metric: 'income_total', secondary: 'reward' },
      { type: 'metricLine', title: 'Enemies killed', metric: 'kills' },
      { type: 'breakdownLines', title: 'Income by source', source: 'income_by_source', palette: 'source' },
      { type: 'breakdownLines', title: 'Kills by enemy type', source: 'kills_by_enemy', palette: 'enemy' },
      { type: 'matrixRows', title: 'Damage by wave (defeats)', source: 'damage_by_wave', palette: 'enemy', outcome: 'failure' },
      { type: 'matrixHeatmap', title: 'Damage pressure map', source: 'damage_by_wave' },
      { type: 'economyBalance', title: 'Meta economy: have vs need', have: 'currency', need: 'needed_total' },
      { type: 'choiceTimeline', title: 'Bonus picks', group: 'bonus' },
      { type: 'spendTable', title: 'Purchases before level', groups: ['skill', 'boost'] },
      { type: 'policyCompare', title: 'Strategy comparison', metric: 'kills' },
      { type: 'runsTimeline', title: 'Campaign runs', metric: 'reward' },
      { type: 'leaderboard', title: 'Measured enemy danger', dataset: 'enemy_danger', valueKey: 'measured', labelKey: 'label' },
      { type: 'scatter', title: 'Measured vs designed danger', dataset: 'enemy_danger', xKey: 'designed', yKey: 'measured', labelKey: 'label' },
    ],
  },
};

// ===== Универсальный: ничего не предполагает о жанре =====

const universal: Profile = {
  id: 'universal',
  label: 'Universal',
  hint: 'Без допущений: ось, метрики и панели выводятся из самих логов',
  config: {
    title: 'BalanceBot',
    axis: { label: 'Unit', step: 1 },
    outcomes: { success: ['win', 'victory', 'success', 'clear'], failure: [] },
    repeat: { mode: 'watermark' },
    // panels не задан намеренно: включается автопостроение по найденным ключам.
  },
};

// ===== Жанровые профили =====

const towerDefense: Profile = {
  id: 'tower-defense',
  label: 'Tower defense',
  hint: 'Ось — уровень, ключевое — утечка урона по волнам и экономический такт',
  config: {
    title: 'Tower defense — BalanceBot',
    axis: { label: 'Level', step: 1 },
    outcomes: { success: ['win', 'victory'], failure: ['loss', 'defeat', 'leak'] },
    panels: [
      { type: 'successRate', title: 'Win % by level' },
      { type: 'summaryTable', title: 'Summary by level' },
      { type: 'matrixRows', title: 'Damage leaked by wave (defeats)', source: 'damage_by_wave', outcome: 'failure' },
      { type: 'matrixHeatmap', title: 'Wave pressure map', source: 'damage_by_wave' },
      { type: 'metricLine', title: 'Economy per level', metric: 'income_total' },
      { type: 'breakdownLines', title: 'Income by source', source: 'income_by_source' },
      { type: 'choiceTimeline', title: 'Tower and upgrade picks', group: 'bonus' },
      { type: 'spendTable', title: 'Spending before level', groups: ['skill', 'boost'] },
      { type: 'policyCompare', title: 'Build order comparison', metric: 'kills' },
    ],
  },
};

const roguelike: Profile = {
  id: 'roguelike',
  label: 'Roguelike',
  hint: 'Ось — этаж забега, ключевое — глубина, выборы предметов и кривые прогонов',
  config: {
    title: 'Roguelike — BalanceBot',
    axis: { label: 'Floor', step: 1 },
    outcomes: { success: ['win', 'cleared', 'escaped'], failure: ['death', 'loss'] },
    // Забеги начинаются заново каждый раз — watermark-фильтр здесь только мешает.
    repeat: { mode: 'all' },
    panels: [
      { type: 'successRate', title: 'Clear % by floor' },
      { type: 'summaryTable', title: 'Summary by floor' },
      { type: 'metricLine', title: 'Run depth reached', metric: 'depth' },
      { type: 'metricLine', title: 'Damage taken per floor', metric: 'damage_taken' },
      { type: 'choiceTimeline', title: 'Item and perk picks', group: 'bonus' },
      { type: 'matrixRows', title: 'Damage sources by room', source: 'damage_by_wave' },
      { type: 'runsTimeline', title: 'Run progression curves', metric: 'depth' },
      { type: 'policyCompare', title: 'Build archetype comparison', metric: 'depth' },
    ],
  },
};

const match3: Profile = {
  id: 'match3',
  label: 'Match-3',
  hint: 'Ось — уровень, ключевое — точка провала, расход ходов и бустеров',
  config: {
    title: 'Match-3 — BalanceBot',
    axis: { label: 'Level', step: 1 },
    outcomes: { success: ['win', 'cleared'], failure: ['loss', 'out_of_moves'] },
    panels: [
      { type: 'successRate', title: 'Win % by level' },
      { type: 'summaryTable', title: 'Summary by level' },
      { type: 'metricLine', title: 'Moves left on win', metric: 'moves_left' },
      { type: 'metricLine', title: 'Moves used', metric: 'moves_used' },
      { type: 'matrixHeatmap', title: 'Objective progress by move', source: 'progress_by_move' },
      { type: 'choiceTimeline', title: 'Booster usage', group: 'booster' },
      { type: 'economyBalance', title: 'Lives and currency', have: 'currency', need: 'needed_total' },
      { type: 'policyCompare', title: 'Solver comparison', metric: 'moves_used' },
    ],
  },
};

const autobattler: Profile = {
  id: 'autobattler',
  label: 'Autobattler',
  hint: 'Ось — раунд, ключевое — доминирование билдов и сравнение стратегий',
  config: {
    title: 'Autobattler — BalanceBot',
    axis: { label: 'Round', step: 1 },
    outcomes: { success: ['win'], failure: ['loss', 'draw'] },
    repeat: { mode: 'all' },
    panels: [
      { type: 'successRate', title: 'Win % by round' },
      { type: 'summaryTable', title: 'Summary by round' },
      { type: 'policyCompare', title: 'Archetype win rate', metric: 'damage_dealt' },
      { type: 'choiceTimeline', title: 'Unit and item picks', group: 'bonus' },
      { type: 'breakdownLines', title: 'Damage by unit type', source: 'damage_by_unit' },
      { type: 'metricLine', title: 'Board power', metric: 'board_power' },
      { type: 'economyBalance', title: 'Gold: have vs need', have: 'currency', need: 'needed_total' },
      { type: 'runsTimeline', title: 'Match progression', metric: 'board_power' },
    ],
  },
};

const racing: Profile = {
  id: 'racing',
  label: 'Racing',
  hint: 'Ось — трасса, ключевое — время круга, дисперсия и сравнение конфигураций',
  config: {
    title: 'Racing — BalanceBot',
    axis: { label: 'Track', step: 1 },
    outcomes: { success: ['win', 'podium', 'finish'], failure: ['dnf', 'loss'] },
    repeat: { mode: 'all' },
    panels: [
      { type: 'successRate', title: 'Finish % by track' },
      { type: 'summaryTable', title: 'Summary by track' },
      { type: 'metricLine', title: 'Best lap time', metric: 'best_lap_sec' },
      { type: 'metricLine', title: 'Average lap time', metric: 'avg_lap_sec' },
      { type: 'matrixRows', title: 'Sector times', source: 'time_by_sector' },
      { type: 'matrixHeatmap', title: 'Sector pressure map', source: 'time_by_sector' },
      { type: 'policyCompare', title: 'Car setup comparison', metric: 'best_lap_sec' },
      { type: 'choiceTimeline', title: 'Setup and upgrade picks', group: 'bonus' },
    ],
  },
};

const idle: Profile = {
  id: 'idle',
  label: 'Idle / incremental',
  hint: 'Ось — веха прогрессии, ключевое — темп роста и стены прогресса',
  config: {
    title: 'Idle — BalanceBot',
    axis: { label: 'Milestone', step: 1 },
    outcomes: { success: ['reached', 'win'], failure: ['stalled', 'loss'] },
    panels: [
      { type: 'summaryTable', title: 'Summary by milestone' },
      { type: 'metricLine', title: 'Time to reach milestone', metric: 'duration_sec' },
      { type: 'metricLine', title: 'Income rate', metric: 'income_rate' },
      { type: 'economyBalance', title: 'Currency: have vs next cost', have: 'currency', need: 'needed_total' },
      { type: 'breakdownLines', title: 'Income by generator', source: 'income_by_source' },
      { type: 'spendTable', title: 'Upgrades bought', groups: ['skill'] },
      { type: 'runsTimeline', title: 'Progression curves', metric: 'income_rate' },
      { type: 'policyCompare', title: 'Spending strategy comparison', metric: 'duration_sec' },
    ],
  },
};

export const PROFILES: Profile[] = [
  hexstorm,
  universal,
  towerDefense,
  roguelike,
  match3,
  autobattler,
  racing,
  idle,
];

export const DEFAULT_PROFILE_ID = 'hexstorm';

export function getProfile(id: string): Profile {
  return PROFILES.find((p) => p.id === id) ?? PROFILES[0];
}
