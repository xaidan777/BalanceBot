// BalanceLogger — запись сессии в формате BalanceLog v1 (SPEC.md §2).
// Транспорты: 'fs' (Node/NW/Electron), 'http' (POST /api/ingest), 'download'
// (Blob в браузере), 'memory' (тесты). 'auto' берёт первый доступный.
// Логгер знает только RunRecord — доступа к игре у него нет и быть не должно.
// Буферизация: флаш каждые FLUSH_EVERY событий и на каждом logRun.
// Недоступный транспорт = полный no-op, исключения наружу не летят.
// Имя файла: <ISO-timestamp с ':' и '.' -> '-'>_<mode>.json.
// Публикует globalThis.BalanceLogger.

(function (root) {
    'use strict';

    const FORMAT = 'balancelog/1';
    const FLUSH_EVERY = 25;
    const HTTP_MIN_INTERVAL_MS = 2000;
    const DEFAULT_ENDPOINT = 'http://localhost:5180/api/ingest';
    const DEFAULT_DIR = '_balancebot/logs';

    function isObject(v) {
        return typeof v === 'object' && v !== null && !Array.isArray(v);
    }

    function toNum(v) {
        if (typeof v === 'number') return isFinite(v) ? v : undefined;
        if (typeof v === 'string' && v.trim() !== '') {
            const n = Number(v);
            return isFinite(n) ? n : undefined;
        }
        return undefined;
    }

    function num(v, fallback) {
        const n = toNum(v);
        return n === undefined ? fallback : n;
    }

    function str(v, fallback) {
        if (typeof v === 'string') return v;
        if (typeof v === 'number' || typeof v === 'boolean') return String(v);
        return fallback === undefined ? '' : fallback;
    }

    /** Плоская карта string -> конечное число; мусор молча отбрасывается. */
    function numberMap(v) {
        const out = {};
        if (!isObject(v)) return out;
        Object.keys(v).forEach(function (k) {
            const n = toNum(v[k]);
            if (n !== undefined) out[k] = n;
        });
        return out;
    }

    /** breakdowns: разрез -> категория -> число (ровно один уровень). */
    function breakdownMap(v) {
        const out = {};
        if (!isObject(v)) return out;
        Object.keys(v).forEach(function (k) {
            if (!isObject(v[k])) return;
            out[k] = numberMap(v[k]);
        });
        return out;
    }

    /** matrices: матрица -> bucket -> категория -> число (ровно два уровня). */
    function matrixMap(v) {
        const out = {};
        if (!isObject(v)) return out;
        Object.keys(v).forEach(function (name) {
            const buckets = v[name];
            if (!isObject(buckets)) return;
            const rows = {};
            Object.keys(buckets).forEach(function (bucket) {
                if (!isObject(buckets[bucket])) return;
                rows[String(bucket)] = numberMap(buckets[bucket]);
            });
            out[name] = rows;
        });
        return out;
    }

    /** dimensions: только скаляры и null. */
    function dimensionMap(v) {
        const out = {};
        if (!isObject(v)) return out;
        Object.keys(v).forEach(function (k) {
            const raw = v[k];
            if (raw === null) out[k] = null;
            else if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
                if (typeof raw !== 'number' || isFinite(raw)) out[k] = raw;
            }
        });
        return out;
    }

    function choiceList(list) {
        if (!Array.isArray(list)) return [];
        const out = [];
        list.forEach(function (raw) {
            if (!isObject(raw)) return;
            const key = str(raw.key) || str(raw.type) || str(raw.id);
            if (!key) return;
            const entry = { group: str(raw.group) || 'choice', key: key };
            const at = toNum(raw.at_ms);
            if (at !== undefined) entry.at_ms = at;
            const cost = toNum(raw.cost);
            if (cost !== undefined) entry.cost = cost;
            const label = str(raw.label);
            if (label) entry.label = label;
            out.push(entry);
        });
        return out;
    }

    function spendList(list) {
        if (!Array.isArray(list)) return [];
        const out = [];
        list.forEach(function (raw) {
            if (!isObject(raw)) return;
            const key = str(raw.key) || str(raw.id) || str(raw.name);
            if (!key) return;
            const entry = { group: str(raw.group) || 'spend', key: key };
            const rank = toNum(raw.rank);
            if (rank !== undefined) entry.rank = rank;
            const cost = toNum(raw.cost);
            if (cost !== undefined) entry.cost = cost;
            const label = str(raw.label);
            if (label) entry.label = label;
            out.push(entry);
        });
        return out;
    }

    /** Безопасный кусок имени файла. */
    function slug(v, fallback) {
        const s = str(v).toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '');
        return s || fallback;
    }

    function nodeRequire() {
        try {
            if (typeof require === 'function') return require;
            if (typeof module !== 'undefined' && module.require) return module.require;
        } catch (e) { /* браузер без require */ }
        return null;
    }

    function hasFetch() {
        return typeof fetch === 'function';
    }

    function hasDownload() {
        return typeof document !== 'undefined' && typeof Blob !== 'undefined' && !!document.createElement;
    }

    class BalanceLogger {
        /**
         * options: { transport, dir, endpoint, project, flushEvery, pretty, enabled }
         */
        constructor(options) {
            const o = isObject(options) ? options : {};
            this.options = o;
            this.project = isObject(o.project) ? o.project : {};
            this.flushEvery = num(o.flushEvery, FLUSH_EVERY);
            this.pretty = o.pretty !== false;
            this.endpoint = str(o.endpoint) || DEFAULT_ENDPOINT;
            this.transport = 'memory';
            this.enabled = o.enabled !== false;

            this.session = null;
            this.sessions = [];        // завершённые сессии (доступны всегда, не только в memory)
            this.fileName = null;
            this.filePath = null;
            this.lastError = null;

            this._fs = null;
            this._path = null;
            this._dir = str(o.dir) || DEFAULT_DIR;
            this._sinceFlush = 0;
            this._lastHttpAt = 0;
            this._dirty = false;
            this._finalizing = false;

            this._selectTransport(str(o.transport) || 'auto');
        }

        /** Выбор транспорта: явный из опций либо первый доступный (fs -> http -> download). */
        _selectTransport(requested) {
            const req = requested === 'auto' ? null : requested;
            if (req === 'http') { this.transport = hasFetch() ? 'http' : 'memory'; return; }
            if (req === 'download') { this.transport = hasDownload() ? 'download' : 'memory'; return; }
            if (req === 'memory') { this.transport = 'memory'; return; }

            const fsReady = this._initFs();
            if (req === 'fs') { this.transport = fsReady ? 'fs' : 'memory'; return; }

            if (fsReady) this.transport = 'fs';
            else if (this.options.endpoint && hasFetch()) this.transport = 'http';
            else if (hasDownload()) this.transport = 'download';
            else this.transport = 'memory';
        }

        /** Подключение fs/path и создание каталога логов. false = транспорт недоступен. */
        _initFs() {
            const req = nodeRequire();
            if (!req) return false;
            try {
                this._fs = req('fs');
                this._path = req('path');
                const cwd = typeof process !== 'undefined' && process.cwd ? process.cwd() : '.';
                const dir = this._path.isAbsolute(this._dir) ? this._dir : this._path.join(cwd, this._dir);
                if (!this._fs.existsSync(dir)) this._fs.mkdirSync(dir, { recursive: true });
                this._dir = dir;
                return true;
            } catch (e) {
                this.lastError = e && e.message;
                this._fs = null;
                this._path = null;
                return false;
            }
        }

        isEnabled() {
            return this.enabled && this.transport !== 'memory';
        }

        /** Текущая сессия (живой объект, без копирования). */
        getSession() {
            return this.session;
        }

        /** Все завершённые сессии этого логгера. */
        getSessions() {
            return this.sessions.slice();
        }

        // ===== Сессия =====

        /** Открывает сессию BalanceLog v1. meta: { mode, policy, seed, speed, ... }. */
        startSession(meta) {
            if (!this.enabled) return null;
            const m = isObject(meta) ? meta : {};
            const now = new Date();
            const iso = now.toISOString();
            const sessionId = iso.replace(/[:.]/g, '-');
            const mode = slug(m.mode, 'session');

            const sessionMeta = Object.assign({}, m);
            sessionMeta.mode = str(m.mode) || 'session';
            if (m.policy !== undefined) sessionMeta.policy = str(m.policy);
            sessionMeta.seed = m.seed === undefined ? null : m.seed;
            sessionMeta.speed = num(m.speed, 1);

            this.session = {
                format: FORMAT,
                session_id: sessionId,
                started_at: iso,
                project: {
                    name: str(this.project.name),
                    version: str(this.project.version),
                    engine: str(this.project.engine)
                },
                meta: sessionMeta,
                events: [],
                runs: []
            };
            this.fileName = sessionId + '_' + mode + '.json';
            this.filePath = this._path ? this._path.join(this._dir, this.fileName) : this.fileName;
            this._sinceFlush = 0;
            this._dirty = true;
            this.flush(true);
            return this.session;
        }

        /** Событие сессии: { t, type, ...payload }. Флаш раз в flushEvery событий. */
        logEvent(type, payload) {
            if (!this.session) return null;
            const t = str(type);
            if (!t) return null;
            const event = Object.assign({}, isObject(payload) ? payload : {}, { t: Date.now(), type: t });
            this.session.events.push(event);
            this._dirty = true;
            this._sinceFlush++;
            if (this._sinceFlush >= this.flushEvery) this.flush();
            return event;
        }

        /**
         * Запись прогона. Приводит блоки к формату v1 и отбрасывает записи без числового unit.
         * Возвращает сохранённый RunRecord или null.
         */
        logRun(record) {
            if (!this.session) return null;
            if (!isObject(record)) return null;

            const unit = toNum(record.unit);
            if (unit === undefined) {
                this.logEvent('run_rejected', { reason: 'unit не число' });
                return null;
            }

            const index = this.session.runs.length;
            const run = {
                run_id: str(record.run_id) || (this.session.session_id + '#' + index),
                unit: unit,
                unit_label: str(record.unit_label) || String(unit),
                outcome: str(record.outcome) || 'unknown',
                dimensions: dimensionMap(record.dimensions),
                metrics: numberMap(record.metrics),
                breakdowns: breakdownMap(record.breakdowns),
                matrices: matrixMap(record.matrices),
                choices: choiceList(record.choices),
                spend: spendList(record.spend),
                state_before: numberMap(record.state_before),
                recorded_at: str(record.recorded_at) || new Date().toISOString()
            };

            const policy = str(record.policy);
            if (policy) run.policy = policy;
            const duration = toNum(record.duration_ms);
            if (duration !== undefined) run.duration_ms = duration;

            this.session.runs.push(run);
            this._dirty = true;
            this._sinceFlush = 0;
            this.flush(true);
            return run;
        }

        /** Закрывает сессию, финально пишет файл и складывает её в историю. */
        endSession(result) {
            if (!this.session) return null;
            this.session.ended_at = new Date().toISOString();
            if (isObject(result) && Object.keys(result).length) this.session.result = result;
            this._dirty = true;
            this._finalizing = true;
            this.flush(true);
            this._finalizing = false;
            const finished = this.session;
            this.sessions.push(finished);
            this.session = null;
            this.fileName = null;
            this.filePath = null;
            this._sinceFlush = 0;
            return finished;
        }

        // ===== Транспорт =====

        /** Пишет текущее состояние сессии. force игнорирует троттлинг http. */
        flush(force) {
            if (!this.enabled || !this.session || !this._dirty) return false;
            try {
                switch (this.transport) {
                    case 'fs': return this._writeFs();
                    case 'http': return this._postHttp(force === true);
                    // Браузер не пишет файлы по ходу: Blob отдаётся только на закрытии сессии.
                    case 'download': return this._finalizing === true ? this._downloadOnEnd() : false;
                    default: this._dirty = false; return true; // memory: всё уже в объекте
                }
            } catch (e) {
                this.lastError = e && e.message;
                return false;
            }
        }

        _serialize() {
            return JSON.stringify(this.session, null, this.pretty ? 2 : 0);
        }

        /** fs: пишем через .tmp + rename, чтобы обрыв процесса не оставил битый JSON. */
        _writeFs() {
            if (!this._fs || !this.filePath) return false;
            const json = this._serialize();
            const tmp = this.filePath + '.tmp';
            try {
                this._fs.writeFileSync(tmp, json, 'utf8');
                this._fs.renameSync(tmp, this.filePath);
            } catch (e) {
                this._fs.writeFileSync(this.filePath, json, 'utf8');
            }
            this._dirty = false;
            return true;
        }

        /** http: POST всей сессии на /api/ingest, не чаще HTTP_MIN_INTERVAL_MS. */
        _postHttp(force) {
            if (!hasFetch()) return false;
            const now = Date.now();
            if (!force && now - this._lastHttpAt < HTTP_MIN_INTERVAL_MS) return false;
            this._lastHttpAt = now;
            const body = this._serialize();
            const self = this;
            try {
                fetch(this.endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: body,
                    keepalive: true
                }).then(function () {
                    self._dirty = false;
                }).catch(function (e) {
                    self.lastError = e && e.message;
                });
            } catch (e) {
                this.lastError = e && e.message;
                return false;
            }
            return true;
        }

        /** download: браузер не пишет файлы по ходу — отдаём Blob на закрытии сессии. */
        _downloadOnEnd() {
            if (!hasDownload() || !this.session) return false;
            const blob = new Blob([this._serialize()], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = this.fileName || 'balancelog.json';
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            setTimeout(function () {
                try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) { /* уже убрано */ }
            }, 0);
            this._dirty = false;
            return true;
        }

        /** Диагностика для панели/консоли. */
        getStatus() {
            return {
                enabled: this.enabled,
                transport: this.transport,
                file: this.fileName,
                dir: this.transport === 'fs' ? this._dir : null,
                endpoint: this.transport === 'http' ? this.endpoint : null,
                events: this.session ? this.session.events.length : 0,
                runs: this.session ? this.session.runs.length : 0,
                lastError: this.lastError
            };
        }
    }

    BalanceLogger.FORMAT = FORMAT;

    root.BalanceLogger = BalanceLogger;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { BalanceLogger: BalanceLogger };
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
