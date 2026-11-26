// Состояние оболочки дашборда: список логов, выбор файлов, фильтры, агрегат.
// Домен игры сюда не попадает — только BalanceLog v1 и DashboardConfig.
// Данные тянутся с dev-сервера: /api/logs, /api/log?file=<name> (GET/DELETE).

import { create } from 'zustand';
import { normalizeSessions, type SessionFile } from '@/types/balancelog';
import { aggregateSessions, type Aggregated, type AggregateOptions } from '@/utils/aggregate';
import { mergeConfig, type DashboardConfig } from '@/types/config';
import { buildDemoSession, DEMO_DATASET, DEMO_DATASET_NAME, DEMO_FILE_NAME } from '@/demo/demoData';
import { DEFAULT_PROFILE_ID, getProfile } from '@/profiles';

const FAV_KEY = 'balancebot-favorites';
const PROFILE_KEY = 'balancebot-profile';

const DEFAULT_OPTIONS: AggregateOptions = {
  unitFrom: 1,
  unitTo: 9999,
  includeRepeats: false,
  policies: null,
  dimensions: null,
};

export interface DashboardState {
  config: DashboardConfig;
  /** Пользователь задал свой config.panels — авто-панели не достраиваются. */
  panelsFromConfig: boolean;
  /** Активный профиль оформления (жанровый пресет). */
  profileId: string;
  /** Данные не с диска, а из вшитого демо: логов нет или dev-сервер недоступен. */
  isDemo: boolean;

  /** Внешние датасеты для панелей leaderboard/scatter. */
  datasets: Record<string, unknown>;
  datasetNames: string[];

  files: string[];
  selectedFiles: Set<string>;
  favorites: Set<string>;
  sessions: SessionFile[];
  aggregated: Aggregated | null;
  loading: boolean;
  error: string | null;
  options: AggregateOptions;
  /** Диапазон unit правил пользователь — авто-подстройка по данным выключена. */
  rangeTouched: boolean;

  setConfig: (partial: Partial<DashboardConfig>) => void;
  setProfile: (id: string) => void;
  loadDataset: (name: string) => Promise<void>;
  loadDatasetNames: () => Promise<void>;
  loadDemo: () => void;
  loadFileList: () => Promise<void>;
  loadSelected: () => Promise<void>;
  toggleFile: (name: string) => void;
  toggleFavorite: (name: string) => void;
  selectAll: () => void;
  selectNone: () => void;
  deleteFile: (name: string) => Promise<void>;
  setOptions: (opts: Partial<AggregateOptions>) => void;
  resetFilters: () => void;
}

// ===== Хранилище избранного =====

function loadFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveFavorites(favs: Set<string>): void {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(favs)));
  } catch {
    /* localStorage недоступен — молча игнорируем */
  }
}

// ===== Сеть =====

async function fetchJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return (await r.json()) as T;
}

// ===== Помощники =====

/** Границы оси прогрессии по загруженным логам. */
function dataRange(sessions: SessionFile[]): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const s of sessions) {
    for (const run of s.runs) {
      if (!Number.isFinite(run.unit)) continue;
      if (run.unit < min) min = run.unit;
      if (run.unit > max) max = run.unit;
    }
  }
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
}

/** Диапазон unit: приоритет у config.axis, иначе границы берутся из данных. */
function autoRange(sessions: SessionFile[], config: DashboardConfig, current: AggregateOptions): AggregateOptions {
  const range = dataRange(sessions);
  if (!range) return current;
  return {
    ...current,
    unitFrom: config.axis?.min ?? range.min,
    unitTo: config.axis?.max ?? range.max,
  };
}

function aggregate(sessions: SessionFile[], options: AggregateOptions, config: DashboardConfig): Aggregated | null {
  if (!sessions.length) return null;
  return aggregateSessions(sessions, options, config);
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ===== Профиль оформления =====

function loadProfileId(): string {
  try {
    return localStorage.getItem(PROFILE_KEY) || DEFAULT_PROFILE_ID;
  } catch {
    return DEFAULT_PROFILE_ID;
  }
}

function saveProfileId(id: string): void {
  try {
    localStorage.setItem(PROFILE_KEY, id);
  } catch {
    /* localStorage недоступен — молча игнорируем */
  }
}

const initialProfileId = loadProfileId();
const initialProfile = getProfile(initialProfileId);
const initialConfig = mergeConfig(initialProfile.config);

export const useDashboardStore = create<DashboardState>((set, get) => ({
  config: initialConfig,
  panelsFromConfig: Boolean(initialProfile.config.panels?.length),
  profileId: initialProfile.id,
  isDemo: false,

  datasets: {},
  datasetNames: [],

  files: [],
  selectedFiles: new Set<string>(),
  favorites: loadFavorites(),
  sessions: [],
  aggregated: null,
  loading: false,
  error: null,
  options: DEFAULT_OPTIONS,
  rangeTouched: false,

  setConfig(partial) {
    const config = mergeConfig(partial || {});
    const panelsFromConfig = Boolean(partial && partial.panels && partial.panels.length);
    const { sessions, options, rangeTouched } = get();
    const nextOptions: AggregateOptions = rangeTouched
      ? options
      : {
          ...options,
          unitFrom: config.axis?.min ?? options.unitFrom,
          unitTo: config.axis?.max ?? options.unitTo,
          includeRepeats: config.repeat?.mode === 'none' ? true : options.includeRepeats,
        };
    set({
      config,
      panelsFromConfig,
      options: nextOptions,
      aggregated: aggregate(sessions, nextOptions, config),
    });
  },

  setProfile(id) {
    const profile = getProfile(id);
    saveProfileId(profile.id);
    const config = mergeConfig(profile.config);
    const { sessions } = get();
    // Профиль задаёт свою ось — ручную подстройку диапазона сбрасываем.
    const options = autoRange(sessions, config, {
      ...DEFAULT_OPTIONS,
      includeRepeats: config.repeat?.mode === 'none' || config.repeat?.mode === 'all',
    });
    set({
      profileId: profile.id,
      config,
      panelsFromConfig: Boolean(profile.config.panels?.length),
      options,
      rangeTouched: false,
      aggregated: aggregate(sessions, options, config),
    });
  },

  async loadDataset(name) {
    if (!name || get().datasets[name] !== undefined) return;
    // В демо-режиме внешних файлов нет — отдаём вшитый датасет.
    if (get().isDemo) {
      set({ datasets: { ...get().datasets, [name]: name === DEMO_DATASET_NAME ? DEMO_DATASET : null } });
      return;
    }
    try {
      const data = await fetchJson<unknown>(`/api/dataset?name=${encodeURIComponent(name)}`);
      set({ datasets: { ...get().datasets, [name]: data } });
    } catch {
      // Датасет не настроен — панель покажет пустое состояние, а не ошибку страницы.
      const fallback = name === DEMO_DATASET_NAME ? DEMO_DATASET : null;
      set({ datasets: { ...get().datasets, [name]: fallback } });
    }
  },

  /** Демо: вшитая сессия вместо файлов. Показывает интерфейс, когда логов ещё нет. */
  loadDemo() {
    const sessions = [buildDemoSession()];
    const { config, options } = get();
    const next = autoRange(sessions, config, options);
    set({
      isDemo: true,
      files: [DEMO_FILE_NAME],
      selectedFiles: new Set([DEMO_FILE_NAME]),
      sessions,
      options: next,
      aggregated: aggregate(sessions, next, config),
      datasets: { [DEMO_DATASET_NAME]: DEMO_DATASET },
      datasetNames: [DEMO_DATASET_NAME],
      loading: false,
      error: null,
    });
  },

  async loadFileList() {
    set({ loading: true, error: null });
    try {
      const list = await fetchJson<string[]>('/api/logs');
      // Логов нет — показываем демо, а не пустой экран.
      if (!list.length) {
        get().loadDemo();
        return;
      }
      // Стартовый выбор: избранные логи, иначе самый свежий (список отсортирован по имени = ISO-таймстампу).
      const favs = get().favorites;
      const favInList = list.filter((f) => favs.has(f));
      const selected = favInList.length ? new Set(favInList) : new Set([list[list.length - 1]]);
      set({ files: list, selectedFiles: selected, isDemo: false, loading: false });
      await get().loadSelected();
      void get().loadDatasetNames();
    } catch {
      // Dev-сервер не отвечает (или дашборд открыт как статика) — демо всё равно должно работать.
      get().loadDemo();
    }
  },

  async loadDatasetNames() {
    try {
      set({ datasetNames: await fetchJson<string[]>('/api/datasets') });
    } catch {
      set({ datasetNames: [] });
    }
  },

  async loadSelected() {
    const { selectedFiles } = get();
    if (!selectedFiles.size) {
      set({ sessions: [], aggregated: null });
      return;
    }
    set({ loading: true, error: null });
    try {
      const raw = await Promise.all(
        Array.from(selectedFiles).map((name) => fetchJson<unknown>(`/api/log?file=${encodeURIComponent(name)}`)),
      );
      const sessions = normalizeSessions(raw);
      const { config, options, rangeTouched } = get();
      const nextOptions = rangeTouched ? options : autoRange(sessions, config, options);
      set({
        sessions,
        options: nextOptions,
        aggregated: aggregate(sessions, nextOptions, config),
        loading: false,
      });
    } catch (e: unknown) {
      set({ loading: false, error: errorText(e) });
    }
  },

  toggleFile(name) {
    const sel = new Set(get().selectedFiles);
    if (sel.has(name)) sel.delete(name);
    else sel.add(name);
    set({ selectedFiles: sel });
  },

  toggleFavorite(name) {
    const favs = new Set(get().favorites);
    if (favs.has(name)) favs.delete(name);
    else favs.add(name);
    saveFavorites(favs);
    set({ favorites: favs });
  },

  selectAll() {
    set({ selectedFiles: new Set(get().files) });
  },

  selectNone() {
    set({ selectedFiles: new Set<string>() });
  },

  async deleteFile(name) {
    set({ loading: true, error: null });
    try {
      const r = await fetch(`/api/log?file=${encodeURIComponent(name)}`, { method: 'DELETE' });
      if (!r.ok && r.status !== 204) throw new Error(`DELETE ${name}: ${r.status}`);
      const { files, selectedFiles, sessions, favorites, options, config } = get();

      const nextSelected = new Set(selectedFiles);
      nextSelected.delete(name);
      if (favorites.has(name)) {
        const nextFavs = new Set(favorites);
        nextFavs.delete(name);
        saveFavorites(nextFavs);
        set({ favorites: nextFavs });
      }
      // Имя файла начинается с session_id — по нему и выбрасываем сессию из памяти.
      const nextSessions = sessions.filter((s) => !s.session_id || !name.startsWith(s.session_id));
      set({
        files: files.filter((f) => f !== name),
        selectedFiles: nextSelected,
        sessions: nextSessions,
        aggregated: aggregate(nextSessions, options, config),
        loading: false,
      });
    } catch (e: unknown) {
      set({ loading: false, error: errorText(e) });
    }
  },

  setOptions(opts) {
    const { options, sessions, config, rangeTouched } = get();
    const next: AggregateOptions = { ...options, ...opts };
    const touched = rangeTouched || opts.unitFrom !== undefined || opts.unitTo !== undefined;
    set({ options: next, rangeTouched: touched, aggregated: aggregate(sessions, next, config) });
  },

  resetFilters() {
    const { sessions, config } = get();
    const base: AggregateOptions = { ...DEFAULT_OPTIONS };
    const next = autoRange(sessions, config, base);
    set({ options: next, rangeTouched: false, aggregated: aggregate(sessions, next, config) });
  },
}));
