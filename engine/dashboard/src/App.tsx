// Оболочка дашборда: сайдбар слева, сетка панелей справа.
// Состав панелей берётся из config.panels; если пользователь их не задал,
// набор достраивается автоматически по Aggregated.discovered (нулевая конфигурация).

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Sidebar } from '@/components/Sidebar';
import { PanelRenderer } from '@/components/PanelRenderer';
import { useDashboardStore } from '@/store/dashboardStore';
import { autoPanels } from '@/utils/autoPanels';
import { PROFILES } from '@/profiles';
import type { Aggregated } from '@/utils/aggregate';
import type { DashboardConfig, PanelSpec } from '@/types/config';

// Высота тайла по типу панели, когда spec.height не задан.
const DEFAULT_HEIGHT: Record<string, number> = {
  successRate: 260,
  metricLine: 240,
  breakdownLines: 280,
  matrixHeatmap: 320,
  choiceTimeline: 260,
  spendTable: 380,
  economyBalance: 280,
  policyCompare: 260,
  runsTimeline: 260,
  leaderboard: 340,
  scatter: 340,
};

// Панели, которым нужна вся ширина: таблицы и построчные матрицы.
const FULL_WIDTH: ReadonlySet<string> = new Set(['summaryTable', 'spendTable', 'matrixRows', 'matrixHeatmap']);

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Размер контейнера по ResizeObserver: панели рисуют Stage по ширине тайла. */
export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ w: 800, h: 400 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const cr = e.contentRect;
        setSize({ w: Math.max(240, Math.round(cr.width)), h: Math.max(150, Math.round(cr.height)) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, size };
}

/** Тайл фиксированной высоты, отдающий детям измеренную ширину. */
function ChartTile({ height, children }: { height: number; children: (w: number, h: number) => ReactNode }) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  return (
    <div ref={ref} className="rounded-lg overflow-hidden" style={{ height }}>
      {children(size.w, height)}
    </div>
  );
}

/** Высота панели: своя из спеки, иначе дефолт типа; таблицы и строки матриц растут от числа unit. */
function panelHeight(spec: PanelSpec, agg: Aggregated): number {
  const units = Math.max(1, agg.units.length);
  if (spec.type === 'summaryTable') return clamp(140 + units * 30, 240, 1600);
  if (spec.type === 'matrixRows') return clamp(90 + units * 120, 280, 3200);
  return spec.height ?? DEFAULT_HEIGHT[spec.type] ?? 280;
}

export interface AppProps {
  /** Конфиг проекта; без него дашборд работает в нулевой конфигурации. */
  config?: Partial<DashboardConfig>;
}

/** Вкладки профилей: слева вверху, переключают правила оформления на лету. */
function ProfileTabs() {
  const profileId = useDashboardStore((s) => s.profileId);
  const setProfile = useDashboardStore((s) => s.setProfile);
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {PROFILES.map((p) => (
        <button
          key={p.id}
          onClick={() => setProfile(p.id)}
          title={p.hint}
          className={`px-2.5 py-1 rounded text-xs border transition-colors ${
            profileId === p.id
              ? 'border-accent text-accent bg-accent/10'
              : 'border-line text-ink-muted hover:text-ink hover:border-ink-muted'
          }`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

export function App({ config: userConfig }: AppProps = {}) {
  const config = useDashboardStore((s) => s.config);
  const panelsFromConfig = useDashboardStore((s) => s.panelsFromConfig);
  const agg = useDashboardStore((s) => s.aggregated);
  const sessions = useDashboardStore((s) => s.sessions);
  const loading = useDashboardStore((s) => s.loading);
  const isDemo = useDashboardStore((s) => s.isDemo);
  const setConfig = useDashboardStore((s) => s.setConfig);
  const loadFileList = useDashboardStore((s) => s.loadFileList);

  // Конфиг применяем один раз на монтировании, дальше он живёт в сторе.
  useEffect(() => {
    if (userConfig) setConfig(userConfig);
    void loadFileList();
  }, []);

  const panels = useMemo<PanelSpec[]>(() => {
    if (!agg) return [];
    return panelsFromConfig ? (config.panels ?? []) : autoPanels(agg, config);
  }, [agg, config, panelsFromConfig]);

  const totalRuns = useMemo(() => sessions.reduce((sum, s) => sum + s.runs.length, 0), [sessions]);
  const axisLabel = config.axis?.label ?? 'Unit';
  const range = agg && agg.units.length ? `${agg.range.min}..${agg.range.max}` : '-';

  return (
    <div className="flex h-screen bg-surface text-ink overflow-hidden">
      <Sidebar />

      <main className="flex-1 overflow-y-auto p-4 space-y-4">
        <header className="space-y-2">
          <ProfileTabs />
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-ink truncate">
                {config.title}
                {isDemo && (
                  <span className="ml-2 align-middle px-1.5 py-0.5 rounded text-[10px] font-bold border border-accent text-accent">
                    DEMO
                  </span>
                )}
              </h2>
              <div className="text-xs text-ink-dim">
                {isDemo
                  ? 'Синтетические данные: реальных логов нет. Так дашборд выглядит на живом проекте.'
                  : `${sessions.length} sessions · ${agg ? agg.rawRuns.length : 0}/${totalRuns} runs · ${axisLabel.toLowerCase()} ${range}`}
              </div>
            </div>
            <div className="text-[10px] text-ink-muted shrink-0">
              {panels.length} panels · {panelsFromConfig ? 'config layout' : 'auto layout'}
            </div>
          </div>
        </header>

        {!agg && (
          <div className="text-sm text-ink-muted">
            {loading ? 'Loading logs...' : 'Select logs in the sidebar and press "refresh".'}
          </div>
        )}

        {agg && !panels.length && (
          <div className="text-sm text-ink-muted">No panels resolved: logs contain no aggregatable keys.</div>
        )}

        {agg && panels.length > 0 && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {panels.map((spec, i) => {
              const height = panelHeight(spec, agg);
              const full = FULL_WIDTH.has(spec.type);
              return (
                <div key={`${spec.type}-${i}`} className={full ? 'xl:col-span-2' : undefined}>
                  <ChartTile height={height}>
                    {(w, h) => <PanelRenderer spec={spec} agg={agg} config={config} width={w} height={h} />}
                  </ChartTile>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
