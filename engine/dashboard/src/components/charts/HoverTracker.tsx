// DOM-обёртка над Stage: ловит движение мыши, ищет ближайшую точку и рисует маркер с тултипом.
// Координаты точек — в пикселях Stage. yBand ограничивает кандидатов горизонтальной полосой
// (нужно панелям, где на каждый unit своя строка-график).

import {
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { CHART_THEME } from './chartTheme';

export interface HoverPoint {
  /** Центр точки относительно левого-верхнего угла Stage. */
  x: number;
  y: number;
  /** Радиус зоны захвата; по умолчанию maxDistance. */
  radius?: number;
  /** Содержимое тултипа: строка (переносы \n сохраняются) или JSX. */
  label: ReactNode;
  /** Полоса Y, вне которой точка не рассматривается. */
  yBand?: { top: number; bottom: number };
}

interface Props {
  width: number;
  height: number;
  points: HoverPoint[];
  /** Макс. расстояние от курсора до точки, чтобы тултип показывался. */
  maxDistance?: number;
}

const TOOLTIP_W = 240;
const TOOLTIP_H = 56;
const TOOLTIP_OFFSET = 12;

export function HoverTracker({ width, height, points, maxDistance = 36, children }: PropsWithChildren<Props>) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<{ p: HoverPoint; mx: number; my: number } | null>(null);

  const pts = useMemo(() => points, [points]);

  const onMove = (ev: ReactMouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;

    let best: HoverPoint | null = null;
    let bestDist = Infinity;
    for (const p of pts) {
      // Точка с yBand участвует, только когда курсор внутри своей полосы.
      if (p.yBand && (my < p.yBand.top || my > p.yBand.bottom)) continue;
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < bestDist && d <= (p.radius ?? maxDistance)) {
        bestDist = d;
        best = p;
      }
    }
    setHover(best ? { p: best, mx, my } : null);
  };

  const onLeave = () => setHover(null);

  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      style={{ position: 'relative', width, height }}
    >
      {children}
      {hover ? (
        <>
          <div
            style={{
              position: 'absolute',
              pointerEvents: 'none',
              left: hover.p.x - 5,
              top: hover.p.y - 5,
              width: 10,
              height: 10,
              borderRadius: '50%',
              boxShadow: `0 0 0 2px ${CHART_THEME.marker}, 0 0 0 4px ${CHART_THEME.markerHalo}`,
              background: 'transparent',
            }}
          />
          <div
            style={{
              position: 'absolute',
              pointerEvents: 'none',
              zIndex: 10,
              left: tooltipX(hover.mx, width),
              top: tooltipY(hover.my, height),
              maxWidth: TOOLTIP_W,
              padding: '4px 8px',
              borderRadius: 4,
              fontSize: 11,
              lineHeight: 1.25,
              whiteSpace: 'pre',
              background: CHART_THEME.tooltipBg,
              border: `1px solid ${CHART_THEME.tooltipBorder}`,
              color: CHART_THEME.tooltipText,
              boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
            }}
          >
            {hover.p.label}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Тултип справа от курсора; у правого края переворачивается влево. */
function tooltipX(mx: number, w: number): number {
  const right = mx + TOOLTIP_OFFSET;
  const x = right + TOOLTIP_W > w ? mx - TOOLTIP_OFFSET - TOOLTIP_W : right;
  return Math.max(4, Math.min(Math.max(4, w - TOOLTIP_W - 4), x));
}

function tooltipY(my: number, h: number): number {
  const y = my + TOOLTIP_OFFSET;
  return Math.max(4, Math.min(Math.max(4, h - TOOLTIP_H), y));
}
