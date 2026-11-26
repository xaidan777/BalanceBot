// Сайдбар: список логов (выбор, избранное, удаление) и фильтры агрегации.
// Значения фильтров вычисляются из загруженных логов — доменных списков здесь нет.

import { useMemo } from 'react';
import { useDashboardStore } from '@/store/dashboardStore';
import type { DimensionValue, SessionFile } from '@/types/balancelog';

type DimOption = { label: string; value: string | number };

/** Ключи и значения dimensions по всем загруженным логам (до фильтрации). */
function collectDimensions(sessions: SessionFile[]): Array<{ key: string; options: DimOption[] }> {
  const acc = new Map<string, Map<string, string | number>>();
  for (const session of sessions) {
    for (const run of session.runs) {
      for (const [key, raw] of Object.entries(run.dimensions ?? {})) {
        const value = normalizeDim(raw);
        if (value === null) continue;
        const label = String(value);
        let bucket = acc.get(key);
        if (!bucket) {
          bucket = new Map<string, string | number>();
          acc.set(key, bucket);
        }
        if (!bucket.has(label)) bucket.set(label, value);
      }
    }
  }
  return Array.from(acc.entries())
    .map(([key, bucket]) => ({
      key,
      options: Array.from(bucket.entries())
        .map(([label, value]) => ({ label, value }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    }))
    .filter((d) => d.options.length > 0)
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** null/undefined выбрасываем, boolean приводим к строке — фильтр работает по значению. */
function normalizeDim(raw: DimensionValue): string | number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'boolean') return String(raw);
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  return raw === '' ? null : raw;
}

/** Политики из агрегата плюс все встреченные в логах (фильтр не должен прятать свои же опции). */
function collectPolicies(sessions: SessionFile[], discovered: string[]): string[] {
  const set = new Set<string>(discovered);
  for (const session of sessions) {
    for (const run of session.runs) {
      if (run.policy) set.add(run.policy);
    }
  }
  return Array.from(set).sort();
}

function toInt(raw: string, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function Sidebar() {
  const files = useDashboardStore((s) => s.files);
  const selectedFiles = useDashboardStore((s) => s.selectedFiles);
  const favorites = useDashboardStore((s) => s.favorites);
  const sessions = useDashboardStore((s) => s.sessions);
  const aggregated = useDashboardStore((s) => s.aggregated);
  const options = useDashboardStore((s) => s.options);
  const loading = useDashboardStore((s) => s.loading);
  const error = useDashboardStore((s) => s.error);
  const config = useDashboardStore((s) => s.config);

  const toggleFile = useDashboardStore((s) => s.toggleFile);
  const toggleFavorite = useDashboardStore((s) => s.toggleFavorite);
  const selectAll = useDashboardStore((s) => s.selectAll);
  const selectNone = useDashboardStore((s) => s.selectNone);
  const loadFileList = useDashboardStore((s) => s.loadFileList);
  const loadSelected = useDashboardStore((s) => s.loadSelected);
  const deleteFile = useDashboardStore((s) => s.deleteFile);
  const setOptions = useDashboardStore((s) => s.setOptions);
  const resetFilters = useDashboardStore((s) => s.resetFilters);

  const dimensions = useMemo(() => collectDimensions(sessions), [sessions]);
  const policies = useMemo(
    () => collectPolicies(sessions, aggregated?.discovered.policies ?? []),
    [sessions, aggregated],
  );

  const axisLabel = config.axis?.label ?? 'Unit';
  const activePolicies = options.policies ?? null;
  const activeDims = options.dimensions ?? null;

  const onDelete = (file: string) => {
    if (!confirm(`Delete ${file}?`)) return;
    void deleteFile(file);
  };

  const onTogglePolicy = (policy: string) => {
    const current = activePolicies ? new Set(activePolicies) : new Set(policies);
    if (current.has(policy)) current.delete(policy);
    else current.add(policy);
    // Выбраны все либо ни одной — считаем фильтр снятым.
    const next = current.size === 0 || current.size === policies.length ? null : Array.from(current);
    setOptions({ policies: next });
  };

  const onPickDimension = (key: string, label: string, opts: DimOption[]) => {
    const next: Record<string, string | number> = { ...(activeDims ?? {}) };
    if (!label) delete next[key];
    else {
      const found = opts.find((o) => o.label === label);
      if (found) next[key] = found.value;
    }
    setOptions({ dimensions: Object.keys(next).length ? next : null });
  };

  const filtersActive =
    activePolicies !== null || (activeDims !== null && Object.keys(activeDims).length > 0) || options.includeRepeats;

  return (
    <aside className="w-72 shrink-0 bg-surface-alt border-r border-border flex flex-col h-screen overflow-hidden">
      <header className="px-4 py-3 border-b border-border flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-base font-bold text-ink truncate">BalanceBot</h1>
          <div className="text-[10px] text-ink-muted">BalanceLog v1 sessions</div>
        </div>
        <button
          className="px-2 py-1 text-[11px] bg-panel hover:bg-border rounded text-ink-dim"
          onClick={() => void loadFileList()}
          title="Reload log list from server"
        >
          reload
        </button>
      </header>

      <section className="px-4 py-3 border-b border-border space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-[11px] uppercase tracking-wide text-ink-muted">{axisLabel} range</div>
          {filtersActive && (
            <button className="text-[10px] text-ink-muted hover:text-ink" onClick={resetFilters} title="Reset filters">
              reset
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-ink-dim">from</label>
          <input
            type="number"
            value={options.unitFrom}
            onChange={(e) => setOptions({ unitFrom: toInt(e.target.value, options.unitFrom) })}
            className="w-16 bg-surface border border-border rounded px-1 py-0.5 text-xs text-ink"
          />
          <label className="text-xs text-ink-dim">to</label>
          <input
            type="number"
            value={options.unitTo}
            onChange={(e) => setOptions({ unitTo: toInt(e.target.value, options.unitTo) })}
            className="w-16 bg-surface border border-border rounded px-1 py-0.5 text-xs text-ink"
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-ink-dim">
          <input
            type="checkbox"
            checked={options.includeRepeats}
            onChange={(e) => setOptions({ includeRepeats: e.target.checked })}
          />
          Include repeats
        </label>
      </section>

      {policies.length > 1 && (
        <section className="px-4 py-3 border-b border-border space-y-2">
          <div className="text-[11px] uppercase tracking-wide text-ink-muted">
            Policy {activePolicies ? `(${activePolicies.length}/${policies.length})` : '(all)'}
          </div>
          <div className="flex flex-wrap gap-1">
            {policies.map((p) => {
              const on = !activePolicies || activePolicies.includes(p);
              return (
                <button
                  key={p}
                  onClick={() => onTogglePolicy(p)}
                  aria-pressed={on}
                  className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
                    on
                      ? 'border-accent text-accent-soft bg-accent/15'
                      : 'border-border text-ink-muted hover:border-ink-muted'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {dimensions.length > 0 && (
        <section className="px-4 py-3 border-b border-border space-y-2">
          <div className="text-[11px] uppercase tracking-wide text-ink-muted">Dimensions</div>
          {dimensions.map(({ key, options: opts }) => {
            const picked = activeDims ? activeDims[key] : undefined;
            return (
              <div key={key} className="flex items-center gap-2">
                <label className="text-[11px] text-ink-dim w-20 truncate" title={key}>
                  {key}
                </label>
                <select
                  value={picked === undefined ? '' : String(picked)}
                  onChange={(e) => onPickDimension(key, e.target.value, opts)}
                  className="flex-1 min-w-0 bg-surface border border-border rounded px-1 py-0.5 text-[11px] text-ink"
                >
                  <option value="">any</option>
                  {opts.map((o) => (
                    <option key={o.label} value={o.label}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </section>
      )}

      <section className="px-4 py-2 border-b border-border flex items-center justify-between text-[11px] text-ink-muted">
        <span>
          Files ({selectedFiles.size}/{files.length})
          {favorites.size > 0 && <span className="text-warning"> · {favorites.size} fav</span>}
        </span>
        <div className="flex gap-1">
          <button className="px-1 text-ink-dim hover:text-ink" onClick={selectAll}>
            all
          </button>
          <button className="px-1 text-ink-dim hover:text-ink" onClick={selectNone}>
            none
          </button>
          <button
            className="px-2 rounded bg-accent/20 hover:bg-accent/40 text-accent-soft disabled:opacity-50"
            onClick={() => void loadSelected()}
            disabled={loading}
          >
            refresh
          </button>
        </div>
      </section>

      <ul className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5">
        {files.map((f) => (
          <li key={f} className="group flex items-start gap-1 px-2 py-1 text-[11px] hover:bg-panel rounded">
            <label className="flex items-start gap-2 flex-1 cursor-pointer min-w-0">
              <input
                type="checkbox"
                checked={selectedFiles.has(f)}
                onChange={() => toggleFile(f)}
                className="mt-0.5"
              />
              <span className="break-all text-ink-dim">{f}</span>
            </label>
            <button
              className={`shrink-0 px-1 leading-none ${
                favorites.has(f) ? 'text-warning' : 'opacity-0 group-hover:opacity-100 text-ink-muted hover:text-warning'
              }`}
              onClick={() => toggleFavorite(f)}
              title={favorites.has(f) ? 'Remove from favorites' : 'Add to favorites (auto-selected on startup)'}
              aria-label={favorites.has(f) ? `Unfavorite ${f}` : `Favorite ${f}`}
              aria-pressed={favorites.has(f)}
            >
              {favorites.has(f) ? '★' : '☆'}
            </button>
            <button
              className="opacity-0 group-hover:opacity-100 text-ink-muted hover:text-failure shrink-0 px-1"
              onClick={() => onDelete(f)}
              title="Delete file"
              aria-label={`Delete ${f}`}
            >
              {'✕'}
            </button>
          </li>
        ))}
        {!files.length && !loading && <li className="px-2 py-2 text-xs text-ink-muted">No logs found in logsDir</li>}
      </ul>

      <footer className="px-4 py-2 border-t border-border text-[10px] text-ink-muted">
        {loading ? (
          'Loading...'
        ) : error ? (
          <span className="text-failure break-all">Error: {error}</span>
        ) : (
          `${sessions.length} sessions loaded`
        )}
      </footer>
    </aside>
  );
}
