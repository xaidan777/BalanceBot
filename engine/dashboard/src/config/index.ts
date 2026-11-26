// Точка входа конфига: слияние пользовательского dashboard.config.ts с DEFAULT_CONFIG.
// USER_PANELS_DEFINED говорит resolvePanels(), достраивать ли авто-панели по discovered.

import { mergeConfig, resolvePanels, type DashboardConfig, type PanelSpec } from '@/types/config';
import type { Aggregated } from '@/utils/aggregate';
import { dashboardConfig } from './dashboard.config';

/** Пользователь задал свой состав панелей — авто-панели не добавляются. */
export const USER_PANELS_DEFINED: boolean = Array.isArray(dashboardConfig.panels) && dashboardConfig.panels.length > 0;

/** Готовый конфиг приложения. */
export const config: DashboardConfig = mergeConfig(dashboardConfig);

/** Конфиг с точечными переопределениями (тесты, временные срезы). */
export function loadConfig(overrides?: Partial<DashboardConfig>): DashboardConfig {
  if (!overrides) return mergeConfig(dashboardConfig);
  return mergeConfig({ ...dashboardConfig, ...overrides });
}

/** Итоговый список панелей для текущих данных. */
export function panelsFor(cfg: DashboardConfig, discovered: Aggregated['discovered']): PanelSpec[] {
  return resolvePanels(cfg, discovered, USER_PANELS_DEFINED);
}

export { mergeConfig, resolvePanels };
export { dashboardConfig };
export type { DashboardConfig, PanelSpec };
