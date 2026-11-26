// Реестр панелей: PanelSpec.type -> компонент.
// Неизвестный тип рисует плашку с ошибкой, а не бросает исключение;
// каждая панель обёрнута в ErrorBoundary — одна сломанная не роняет страницу.

import { Component } from 'react';
import type { ComponentType, ErrorInfo, ReactNode } from 'react';
import type { PanelProps, PanelSpec, PanelType } from '@/types/config';
import { SuccessRatePanel } from '@/components/panels/SuccessRatePanel';
import { SummaryTablePanel } from '@/components/panels/SummaryTablePanel';
import { MetricLinePanel } from '@/components/panels/MetricLinePanel';
import { BreakdownLinesPanel } from '@/components/panels/BreakdownLinesPanel';
import { MatrixRowsPanel } from '@/components/panels/MatrixRowsPanel';
import { MatrixHeatmapPanel } from '@/components/panels/MatrixHeatmapPanel';
import { ChoiceTimelinePanel } from '@/components/panels/ChoiceTimelinePanel';
import { SpendTablePanel } from '@/components/panels/SpendTablePanel';
import { EconomyBalancePanel } from '@/components/panels/EconomyBalancePanel';
import { PolicyComparePanel } from '@/components/panels/PolicyComparePanel';
import { RunsTimelinePanel } from '@/components/panels/RunsTimelinePanel';
import { LeaderboardPanel } from '@/components/panels/LeaderboardPanel';
import { ScatterPanel } from '@/components/panels/ScatterPanel';

// Пропсы панелей типизированы своими вариантами спеки — в реестре они сведены к общему виду.
type AnyPanelComponent = ComponentType<PanelProps<any>>;

export const PANEL_REGISTRY: Record<PanelType, AnyPanelComponent> = {
  successRate: SuccessRatePanel,
  summaryTable: SummaryTablePanel,
  metricLine: MetricLinePanel,
  breakdownLines: BreakdownLinesPanel,
  matrixRows: MatrixRowsPanel,
  matrixHeatmap: MatrixHeatmapPanel,
  choiceTimeline: ChoiceTimelinePanel,
  spendTable: SpendTablePanel,
  economyBalance: EconomyBalancePanel,
  policyCompare: PolicyComparePanel,
  runsTimeline: RunsTimelinePanel,
  leaderboard: LeaderboardPanel,
  scatter: ScatterPanel,
};

/** Список поддерживаемых типов — для подсказок в UI и валидации конфига. */
export const PANEL_TYPES = Object.keys(PANEL_REGISTRY) as PanelType[];

interface PlateProps {
  width: number;
  height: number;
  title: string;
  detail: string;
}

/** Заметная плашка вместо панели: неизвестный тип или упавший рендер. */
function ErrorPlate({ width, height, title, detail }: PlateProps) {
  return (
    <div
      style={{ width, height }}
      className="flex flex-col justify-center gap-1 rounded-lg border border-failure/60 bg-failure/10 px-4 py-3 overflow-hidden"
    >
      <div className="text-xs font-semibold uppercase tracking-wide text-failure">{title}</div>
      <div className="text-[11px] text-ink-dim break-words">{detail}</div>
    </div>
  );
}

interface BoundaryProps {
  label: string;
  width: number;
  height: number;
  children: ReactNode;
}

interface BoundaryState {
  message: string | null;
}

class PanelErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { message: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`[BalanceBot] panel "${this.props.label}" failed`, error, info?.componentStack);
  }

  render(): ReactNode {
    const { message } = this.state;
    if (message !== null) {
      return (
        <ErrorPlate
          width={this.props.width}
          height={this.props.height}
          title={`Panel crashed: ${this.props.label}`}
          detail={message}
        />
      );
    }
    return this.props.children;
  }
}

/** Рисует одну панель по её спеке. Спека может прийти из внешнего конфига — тип не гарантирован. */
export function PanelRenderer({ spec, agg, config, width, height }: PanelProps) {
  const type = (spec as { type?: unknown } | null)?.type;
  const key = typeof type === 'string' ? type : '';
  const Panel = (PANEL_REGISTRY as Record<string, AnyPanelComponent | undefined>)[key];

  if (!Panel) {
    return (
      <ErrorPlate
        width={width}
        height={height}
        title="Unknown panel type"
        detail={`"${String(type)}" is not registered. Known types: ${PANEL_TYPES.join(', ')}.`}
      />
    );
  }

  return (
    <PanelErrorBoundary label={key} width={width} height={height}>
      <Panel spec={spec as PanelSpec} agg={agg} config={config} width={width} height={height} />
    </PanelErrorBoundary>
  );
}
