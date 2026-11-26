// BalanceBot — ядро автоплейтеста: машина фаз, цикл решений, запись прогонов.
// Об игре не знает ничего: состояние, ходы и навигация приходят через адаптер
// (SPEC.md §3), веса — через политику, запись — через логгер BalanceLog v1.
// Тик берётся у адаптера (onTick вернул true) либо поднимается свой setInterval,
// в обоих случаях троттлится до tickIntervalMs.
// Любой вызов адаптера обёрнут: исключение = undefined, тик не рвётся.
// Watchdog: фаза и состояние не меняются watchdogTicks подряд — событие stall
// и навигация to_menu; maxStalls подряд — остановка.
// Публикует globalThis.BalanceBot.

(function (root) {
    'use strict';

    const TICK_INTERVAL_MS = 250;
    const WATCHDOG_TICKS = 240;          // 240 x 250 мс = 60 с без изменений
    const MAX_STALLS = 3;
    const MAX_ERRORS = 10;
    const MAX_MENU_ACTIONS = 64;         // потолок покупок за один заход в меню
    const MAX_PENDING_SPEND = 512;
    const NAV_COOLDOWN_TICKS = 4;        // не спамить навигацией чаще раза в секунду
    const MODES = ['sequence', 'repeat', 'single'];
    const DEFAULT_SUCCESS = ['win', 'victory', 'success', 'clear', 'complete', 'reached'];

    function isObject(v) {
        return typeof v === 'object' && v !== null && !Array.isArray(v);
    }

    function toNum(v) {
        return typeof v === 'number' && isFinite(v) ? v : undefined;
    }

    function num(v, fallback) {
        const n = toNum(v);
        return n === undefined ? fallback : n;
    }

    function str(v) {
        return typeof v === 'string' ? v : '';
    }

    /** Ключ хода/варианта: явный key, затем meta.key, затем id/type. */
    function entryKey(entry) {
        if (!isObject(entry)) return '';
        return str(entry.key) || str(entry.meta && entry.meta.key) || str(entry.id) || str(entry.type);
    }

    /** Вызов метода адаптера без права уронить тик. undefined = нет метода или упал. */
    function call(target, method, a, b) {
        if (!target || typeof target[method] !== 'function') return undefined;
        try {
            return target[method](a, b);
        } catch (e) {
            if (root.console && console.warn) console.warn('[BalanceBot] ' + method + '() упал:', e && e.message);
            return undefined;
        }
    }

    function resolvePolicy(source, fallback) {
        const P = root.BalancePolicy;
        if (P && typeof P.resolve === 'function') return P.resolve(source, fallback);
        // Политики нет в скоупе — берём первый ход из списка.
        return {
            name: str(source) || 'Default',
            pickAction: function (actions) {
                return Array.isArray(actions) && actions.length ? { action: actions[0], index: 0, score: 0 } : null;
            },
            pickChoice: function (options) {
                return Array.isArray(options) && options.length ? 0 : -1;
            }
        };
    }

    class BalanceBot {
        /**
         * options: { adapter, policy, logger, mode, speed, unitFrom, unitTo, loop,
         *            autoRestart, tickIntervalMs, watchdogTicks, maxStalls,
         *            maxMenuActions, maxActionsPerTick, successOutcomes, seed, verbose }
         */
        constructor(options) {
            const o = isObject(options) ? options : {};

            this.adapter = o.adapter || null;
            this.policy = resolvePolicy(o.policy, 'Default');
            this.logger = o.logger || null;

            this.mode = MODES.indexOf(str(o.mode)) === -1 ? 'sequence' : str(o.mode);
            this.speed = num(o.speed, 1);
            this.unitFrom = toNum(o.unitFrom);
            this.unitTo = toNum(o.unitTo);
            this.loop = o.loop !== false;
            this.autoRestart = o.autoRestart !== false;
            this.seed = o.seed === undefined ? null : o.seed;
            this.verbose = o.verbose !== false;

            this.tickIntervalMs = num(o.tickIntervalMs, TICK_INTERVAL_MS);
            this.watchdogTicks = num(o.watchdogTicks, WATCHDOG_TICKS);
            this.maxStalls = num(o.maxStalls, MAX_STALLS);
            this.maxMenuActions = num(o.maxMenuActions, MAX_MENU_ACTIONS);
            this.maxActionsPerTick = num(o.maxActionsPerTick, 1);
            this.successOutcomes = Array.isArray(o.successOutcomes) ? o.successOutcomes.slice() : DEFAULT_SUCCESS.slice();

            this.running = false;
            this.paused = false;
            this.phase = 'unknown';
            this.startedAt = null;

            this.run = null;             // активный прогон
            this.lastRun = null;         // { unit, outcome, success }
            this.pendingSpend = [];      // покупки, сделанные в меню до старта прогона
            this.targetUnit = this.unitFrom === undefined ? null : this.unitFrom;
            this.repeat = null;          // { unit, snapshot, attempts }

            this.stats = {
                runs: 0, successes: 0, failures: 0, actions: 0, rejected: 0,
                choices: 0, purchases: 0, stalls: 0, errors: 0
            };

            this._listeners = new Set();
            this._tickBound = null;
            this._timer = null;
            this._externalTick = false;
            this._lastTickAt = 0;
            this._tickCount = 0;
            this._phaseTicks = 0;
            this._menuActions = 0;
            this._unitNavTried = false;
            this._navAt = -NAV_COOLDOWN_TICKS;
            this._fingerprint = '';
            this._sameTicks = 0;
            this._errorStreak = 0;
            this._lastState = null;
        }

        // ===== Публичный API =====

        /** Запуск сессии. opts перекрывают конструктор. false = не стартовали. */
        start(opts) {
            if (this.running) return false;
            const o = isObject(opts) ? opts : {};

            if (o.adapter) this.adapter = o.adapter;
            if (o.policy !== undefined) this.policy = resolvePolicy(o.policy, this.policy && this.policy.name);
            if (o.logger) this.logger = o.logger;
            if (o.mode !== undefined) this.setMode(o.mode);
            if (o.speed !== undefined) this.speed = num(o.speed, this.speed);
            if (o.unitFrom !== undefined || o.unitTo !== undefined) {
                this.setUnitRange(o.unitFrom === undefined ? this.unitFrom : o.unitFrom,
                    o.unitTo === undefined ? this.unitTo : o.unitTo);
            }
            if (typeof o.autoRestart === 'boolean') this.autoRestart = o.autoRestart;
            if (o.seed !== undefined) this.seed = o.seed;

            if (!this.adapter) {
                this._warn('start: адаптер не задан');
                return false;
            }
            const check = typeof root.validateAdapter === 'function'
                ? root.validateAdapter(this.adapter)
                : { ok: true, missing: [], warnings: [] };
            if (!check.ok) {
                this._warn('start: адаптер неполон, нет методов: ' + check.missing.join(', '));
                return false;
            }
            if (this.verbose && check.warnings && check.warnings.length) {
                this._warn('адаптер: ' + check.warnings.join('; '));
            }

            this._resetRunState();
            this.stats = { runs: 0, successes: 0, failures: 0, actions: 0, rejected: 0, choices: 0, purchases: 0, stalls: 0, errors: 0 };
            this.phase = 'unknown';
            this.running = true;
            this.paused = false;
            this.startedAt = Date.now();
            this.repeat = null;
            this.targetUnit = this.unitFrom === undefined ? null : this.unitFrom;

            call(this.adapter, 'attach', this);

            if (this.logger) {
                this.logger.startSession({
                    mode: this.mode,
                    policy: this.policy && this.policy.name,
                    seed: this.seed,
                    speed: this.speed,
                    adapter: str(this.adapter.id),
                    adapter_version: str(this.adapter.version),
                    unit_from: this.unitFrom === undefined ? null : this.unitFrom,
                    unit_to: this.unitTo === undefined ? null : this.unitTo
                });
            }
            this._emit('bot_started', { mode: this.mode, policy: this.policy && this.policy.name, speed: this.speed });

            if (this.speed !== 1) call(this.adapter, 'setSpeed', this.speed);
            this._bindTick();
            this._info('старт: mode=' + this.mode + ', policy=' + (this.policy && this.policy.name));
            return true;
        }

        /** Остановка сессии: отвязка тика, закрытие незавершённого прогона и лога. */
        stop(reason) {
            if (!this.running) return false;
            this.running = false;
            this.paused = false;
            this._unbindTick();

            if (this.run && this.run.active) this._finishRun('stopped');

            this._emit('bot_stopped', {
                reason: str(reason) || 'manual',
                runs: this.stats.runs,
                successes: this.stats.successes,
                failures: this.stats.failures
            });

            call(this.adapter, 'setSpeed', 1);
            call(this.adapter, 'detach');

            if (this.logger) {
                this.logger.endSession({
                    reason: str(reason) || 'manual',
                    runs: this.stats.runs,
                    successes: this.stats.successes,
                    failures: this.stats.failures
                });
            }
            this._info('стоп: ' + (str(reason) || 'manual'));
            return true;
        }

        pause() {
            if (!this.running || this.paused) return false;
            this.paused = true;
            this._emit('bot_paused', {});
            return true;
        }

        resume() {
            if (!this.running || !this.paused) return false;
            this.paused = false;
            this._lastTickAt = 0;
            this._emit('bot_resumed', {});
            return true;
        }

        isRunning() {
            return this.running && !this.paused;
        }

        /** Смена адаптера возможна только на остановленном боте. */
        setAdapter(adapter) {
            if (this.running) return false;
            this.adapter = adapter || null;
            return true;
        }

        /** Политика: инстанс, имя из реестра или спека весов. */
        setPolicy(policy) {
            this.policy = resolvePolicy(policy, this.policy && this.policy.name);
            this._emit('policy_changed', { policy: this.policy.name });
            return this.policy;
        }

        /** Режим: 'sequence' (по оси вперёд), 'repeat' (один unit), 'single' (один прогон). */
        setMode(mode) {
            const m = str(mode);
            if (MODES.indexOf(m) === -1) return false;
            this.mode = m;
            this.repeat = null;
            this._emit('mode_changed', { mode: m });
            return true;
        }

        /** Ускорение прогона; форвардится в адаптер, пишется в meta.speed лога. */
        setSpeed(multiplier) {
            const x = num(multiplier, 1);
            this.speed = x;
            if (this.logger && this.logger.getSession && this.logger.getSession()) {
                this.logger.getSession().meta.speed = x;
            }
            const ok = call(this.adapter, 'setSpeed', x) === true;
            this._emit('speed_changed', { speed: x, applied: ok });
            return ok;
        }

        /** Диапазон оси прогрессии. null/undefined = без границы. */
        setUnitRange(from, to) {
            this.unitFrom = toNum(from);
            this.unitTo = toNum(to);
            this.targetUnit = this.unitFrom === undefined ? null : this.unitFrom;
            this._unitNavTried = false;
            this._emit('unit_range_changed', {
                from: this.unitFrom === undefined ? null : this.unitFrom,
                to: this.unitTo === undefined ? null : this.unitTo
            });
            return true;
        }

        /** Снимок для панели и консоли. Состояние берётся из кеша последнего тика. */
        getStatus() {
            const state = this._lastState || {};
            const attempts = this.stats.runs;
            return {
                running: this.running,
                paused: this.paused,
                phase: this.phase,
                mode: this.mode,
                policy: this.policy ? this.policy.name : null,
                adapter: this.adapter ? str(this.adapter.id) : null,
                speed: this.speed,
                unit: num(state.unit, null),
                step: num(state.step, null),
                targetUnit: this.targetUnit,
                unitFrom: this.unitFrom === undefined ? null : this.unitFrom,
                unitTo: this.unitTo === undefined ? null : this.unitTo,
                runs: attempts,
                successes: this.stats.successes,
                failures: this.stats.failures,
                winRate: attempts ? Math.round((this.stats.successes / attempts) * 1000) / 10 : 0,
                lastOutcome: this.lastRun ? this.lastRun.outcome : null,
                lastUnit: this.lastRun ? this.lastRun.unit : null,
                actions: this.stats.actions,
                choices: this.stats.choices,
                purchases: this.stats.purchases,
                stalls: this.stats.stalls,
                errors: this.stats.errors,
                elapsedMs: this.startedAt ? Date.now() - this.startedAt : 0,
                logFile: this.logger && this.logger.fileName ? this.logger.fileName : null
            };
        }

        /** Подписка на события бота: cb(type, payload). Те же события идут в лог. */
        on(cb) {
            if (typeof cb === 'function') this._listeners.add(cb);
            return this;
        }

        off(cb) {
            this._listeners.delete(cb);
            return this;
        }

        // ===== Тик =====

        /** Подписка на тик адаптера; если он не источник — свой setInterval. */
        _bindTick() {
            const self = this;
            this._tickBound = function (t) { self._onTick(t); };
            const external = call(this.adapter, 'onTick', this._tickBound) === true;
            this._externalTick = external;
            if (external) return;
            // Адаптер мог запомнить колбэк и вернуть false — снимаем, чтобы не тикало дважды.
            call(this.adapter, 'offTick', this._tickBound);
            if (typeof setInterval === 'function') {
                this._timer = setInterval(function () { self._onTick(Date.now()); }, this.tickIntervalMs);
            }
        }

        _unbindTick() {
            if (this._timer) {
                clearInterval(this._timer);
                this._timer = null;
            }
            if (this._tickBound) call(this.adapter, 'offTick', this._tickBound);
            this._tickBound = null;
            this._externalTick = false;
        }

        /** Троттлинг источника тика: источник может частить (update сцены — 60 раз в секунду). */
        _onTick(time) {
            if (!this.running || this.paused) return;
            const now = toNum(time) === undefined ? Date.now() : time;
            if (this._lastTickAt && now - this._lastTickAt < this.tickIntervalMs * 0.9) return;
            this._lastTickAt = now;
            this._tickCount++;
            this._phaseTicks++;

            try {
                this._step();
                this._errorStreak = 0;
            } catch (e) {
                this.stats.errors++;
                this._errorStreak++;
                this._emit('error', { message: e && e.message, stack: e && e.stack, phase: this.phase });
                if (this._errorStreak >= MAX_ERRORS) this.stop('too_many_errors');
            }
        }

        // ===== Машина фаз =====

        _step() {
            const phase = str(call(this.adapter, 'getPhase')) || 'unknown';
            if (phase !== this.phase) this._setPhase(phase);

            const raw = call(this.adapter, 'getState');
            const state = isObject(raw) ? raw : {};
            this._lastState = state;

            switch (this.phase) {
                case 'menu':
                    this._stepMenu(state);
                    break;
                case 'run':
                    this._stepRun(state);
                    break;
                case 'run_end':
                    this._stepRunEnd(state);
                    break;
                default:
                    // boot / loading / unknown — ждём, работает только watchdog.
                    break;
            }

            this._watchdog(state);
        }

        /** Смена фазы: сбрасывает пер-фазные счётчики и открывает/закрывает прогон. */
        _setPhase(next) {
            const prev = this.phase;
            this.phase = next;
            this._phaseTicks = 0;
            this._menuActions = 0;
            this._unitNavTried = false;
            this._navAt = -NAV_COOLDOWN_TICKS;
            this._sameTicks = 0;
            this._emit('phase_changed', { from: prev, to: next });

            // Ушли из прогона мимо run_end (рестарт, выход в меню) — закрываем отчётом здесь,
            // иначе следующий заход в 'run' продолжит старый объект прогона.
            if (prev === 'run' && next !== 'run_end' && this.run && this.run.active) {
                this._finishRun('phase_' + next);
            }
        }

        // ===== Фаза: меню =====

        _stepMenu(state) {
            // Прогон оборвался мимо run_end — закрываем отчётом, пока данные ещё живы.
            if (this.run && this.run.active) this._finishRun('left_run');

            if (this._handleChoice(state)) return;

            let applied = 0;
            while (applied < this.maxActionsPerTick && this._menuActions < this.maxMenuActions) {
                if (!this._decide(state)) break;
                this._menuActions++;
                applied++;
            }
            if (applied) return;

            if (this._navBlocked()) return;
            this._navigate(this._startIntent(state));
        }

        /** Куда идти из меню: сначала выставить нужный unit, потом стартовать прогон. */
        _startIntent(state) {
            const target = this.targetUnit;
            if (target !== null && target !== undefined && !this._unitNavTried) {
                const current = num(state.unit, null);
                if (current === null || current !== target) {
                    this._unitNavTried = true;
                    return { unit: target };
                }
            }
            return 'start_run';
        }

        // ===== Фаза: прогон =====

        _stepRun(state) {
            if (!this.run || !this.run.active) this._beginRun();
            if (this._handleChoice(state)) return;

            let applied = 0;
            while (applied < this.maxActionsPerTick) {
                if (!this._decide(state)) break;
                applied++;
            }
        }

        // ===== Фаза: конец прогона =====

        _stepRunEnd(state) { // eslint-disable-line no-unused-vars
            if (this.run && this.run.active) this._finishRun('run_end');
            if (this._navBlocked()) return;

            const intent = this._nextIntent();
            if (intent === null) {
                this.stop(this.mode === 'single' ? 'single_done' : 'range_done');
                return;
            }
            // repeat: перед повтором возвращаем мета-состояние к снимку начала серии.
            if (this.mode === 'repeat' && this.repeat && this.repeat.snapshot !== null && this.repeat.snapshot !== undefined) {
                const restored = call(this.adapter, 'restoreProgress', this.repeat.snapshot) === true;
                this._emit('progress_restored', { unit: this.repeat.unit, ok: restored });
            }
            this._navigate(intent);
        }

        /** Решение о следующем шаге по режиму и исходу. null = сессия закончена. */
        _nextIntent() {
            if (this.mode === 'single') return null;
            if (this.mode === 'repeat') return 'retry';

            const last = this.lastRun;
            if (!last) return 'start_run';
            if (!last.success) return this.autoRestart ? 'retry' : null;

            if (this.unitTo !== undefined && last.unit >= this.unitTo) {
                if (!this.loop) return null;
                if (this.unitFrom === undefined) return null;
                this.targetUnit = this.unitFrom;
                this._emit('cycle_restarted', { unit: this.unitFrom });
                return { unit: this.unitFrom };
            }
            return 'next_unit';
        }

        /** Навигация с кулдауном: адаптеру дают время отработать переход. */
        _navigate(intent) {
            this._navAt = this._tickCount;
            const ok = call(this.adapter, 'navigate', intent) === true;
            this._emit('navigate', { intent: isObject(intent) ? intent : str(intent), ok: ok });
            if (!ok && !isObject(intent) && intent !== 'to_menu') {
                // Прямой интент не прошёл — уходим в меню, оттуда маршрут известен.
                call(this.adapter, 'navigate', 'to_menu');
            }
            return ok;
        }

        _navBlocked() {
            return this._tickCount - this._navAt < NAV_COOLDOWN_TICKS;
        }

        // ===== Прогон =====

        _beginRun() {
            const state = isObject(this._lastState) ? this._lastState : {};
            const unit = num(state.unit, this.targetUnit === null ? 0 : this.targetUnit);

            this.run = {
                active: true,
                unit: unit,
                startedAt: Date.now(),
                choices: [],
                spend: this.pendingSpend.slice(),
                stateBefore: this._numberMap(state.resources),
                actions: 0
            };
            this.pendingSpend = [];

            // repeat: снимок мета-состояния берём один раз, на первом прогоне серии.
            if (this.mode === 'repeat') {
                if (!this.repeat) {
                    this.repeat = { unit: unit, snapshot: call(this.adapter, 'snapshotProgress'), attempts: 0 };
                    this.targetUnit = unit;
                }
                this.repeat.attempts++;
            }

            this._emit('run_started', { run: this.stats.runs + 1, unit: unit, policy: this.policy && this.policy.name });
        }

        /** Собирает RunRecord из отчёта адаптера и своих накопителей, пишет в лог. */
        _finishRun(reason) {
            const run = this.run;
            if (!run || !run.active) return null;
            run.active = false;
            this.run = null;

            const report = call(this.adapter, 'getRunReport');
            const rep = isObject(report) ? report : {};
            const unit = num(rep.unit, run.unit);

            if (unit === null || unit === undefined) {
                this._emit('run_dropped', { reason: 'нет unit', close_reason: str(reason) });
                return null;
            }

            const outcome = str(rep.outcome) || 'unknown';
            const success = this._isSuccess(outcome);
            const record = {
                unit: unit,
                unit_label: str(rep.unit_label) || String(unit),
                outcome: outcome,
                policy: this.policy ? this.policy.name : undefined,
                duration_ms: num(rep.duration_ms, Date.now() - run.startedAt),
                dimensions: isObject(rep.dimensions) ? rep.dimensions : {},
                metrics: isObject(rep.metrics) ? rep.metrics : {},
                breakdowns: isObject(rep.breakdowns) ? rep.breakdowns : {},
                matrices: isObject(rep.matrices) ? rep.matrices : {},
                choices: run.choices,
                spend: run.spend,
                state_before: Object.assign({}, run.stateBefore, this._numberMap(rep.state_before))
            };

            this.stats.runs++;
            if (success) this.stats.successes++;
            else this.stats.failures++;
            this.lastRun = { unit: unit, outcome: outcome, success: success };

            // sequence: цель двигается вперёд только после успеха.
            if (this.mode === 'sequence') {
                this.targetUnit = success ? unit + 1 : unit;
            }

            if (this.logger) this.logger.logRun(record);
            this._emit('run_finished', {
                run: this.stats.runs, unit: unit, outcome: outcome,
                success: success, close_reason: str(reason), duration_ms: record.duration_ms
            });
            this._info('прогон #' + this.stats.runs + ' unit=' + unit + ' outcome=' + outcome);
            return record;
        }

        _isSuccess(outcome) {
            const key = str(outcome).toLowerCase();
            return this.successOutcomes.some(function (v) { return str(v).toLowerCase() === key; });
        }

        // ===== Решения =====

        /** Один ход: getActions -> policy -> applyAction. true = ход применён. */
        _decide(state) {
            const actions = call(this.adapter, 'getActions');
            if (!Array.isArray(actions) || !actions.length) return false;

            const pick = this.policy && typeof this.policy.pickAction === 'function'
                ? this.policy.pickAction(actions, state)
                : null;
            if (!pick || !pick.action) return false;

            const ok = call(this.adapter, 'applyAction', pick.action) === true;
            if (!ok) {
                this.stats.rejected++;
                return false;
            }

            this.stats.actions++;
            if (this.run && this.run.active) this.run.actions++;
            if (this.phase === 'menu') this._recordSpend(pick.action);
            return true;
        }

        /** Диалог выбора: закрываем всегда, запись идёт в choices (прогон) или spend (меню). */
        _handleChoice(state) {
            const pending = call(this.adapter, 'getPendingChoice');
            if (!isObject(pending) || !Array.isArray(pending.options) || !pending.options.length) return false;

            const options = pending.options;
            let index = this.policy && typeof this.policy.pickChoice === 'function'
                ? this.policy.pickChoice(options, state)
                : 0;
            if (!(index >= 0 && index < options.length)) index = 0;

            const ok = call(this.adapter, 'applyChoice', index) === true;
            if (!ok) return false;

            const option = options[index];
            const group = str(pending.group) || 'choice';
            const entry = {
                group: group,
                key: entryKey(option),
                label: str(option && option.label) || undefined,
                cost: num(option && option.cost, undefined)
            };
            if (!entry.key) entry.key = String(index);

            if (this.run && this.run.active) {
                entry.at_ms = Date.now() - this.run.startedAt;
                this.run.choices.push(entry);
            } else {
                this._pushSpend({ group: group, key: entry.key, label: entry.label, cost: entry.cost });
            }

            this.stats.choices++;
            this._emit('choice_made', { group: group, key: entry.key, index: index, at_ms: entry.at_ms });
            return true;
        }

        /** Ход, сделанный в меню, — это покупка перед прогоном. */
        _recordSpend(action) {
            const meta = isObject(action.meta) ? action.meta : {};
            this._pushSpend({
                group: str(action.group) || str(action.kind) || 'spend',
                key: entryKey(action),
                rank: num(action.rank, num(meta.rank, undefined)),
                cost: num(action.cost, num(meta.cost, undefined)),
                label: str(action.label) || str(meta.label) || undefined
            });
            this.stats.purchases++;
            this._emit('purchase', { group: str(action.group) || str(action.kind) || 'spend', key: entryKey(action), cost: num(action.cost, 0) });
        }

        _pushSpend(entry) {
            if (!entry || !entry.key) return;
            if (this.pendingSpend.length >= MAX_PENDING_SPEND) this.pendingSpend.shift();
            this.pendingSpend.push(entry);
        }

        // ===== Watchdog =====

        /** Фаза и состояние не двигаются watchdogTicks подряд — считаем зависанием. */
        _watchdog(state) {
            const fp = this.phase + '|' + num(state.unit, -1) + '|' + num(state.step, -1) +
                '|' + this.stats.actions + '|' + this.stats.runs + '|' + this.stats.choices;
            if (fp === this._fingerprint) {
                this._sameTicks++;
            } else {
                this._fingerprint = fp;
                this._sameTicks = 0;
                return false;
            }
            if (this._sameTicks < this.watchdogTicks) return false;

            this._sameTicks = 0;
            this.stats.stalls++;
            this._emit('stall', { phase: this.phase, ticks: this.watchdogTicks, stalls: this.stats.stalls });
            this._warn('зависание в фазе ' + this.phase + ' (' + this.stats.stalls + '/' + this.maxStalls + ')');

            if (this.stats.stalls >= this.maxStalls) {
                this.stop('stalled');
                return true;
            }
            if (this.run && this.run.active) this._finishRun('stall');
            this._navigate('to_menu');
            return true;
        }

        // ===== Служебное =====

        _resetRunState() {
            this.run = null;
            this.lastRun = null;
            this.pendingSpend = [];
            this._lastTickAt = 0;
            this._tickCount = 0;
            this._phaseTicks = 0;
            this._menuActions = 0;
            this._unitNavTried = false;
            this._navAt = -NAV_COOLDOWN_TICKS;
            this._fingerprint = '';
            this._sameTicks = 0;
            this._errorStreak = 0;
            this._lastState = null;
        }

        _numberMap(v) {
            const out = {};
            if (!isObject(v)) return out;
            Object.keys(v).forEach(function (k) {
                const n = toNum(v[k]);
                if (n !== undefined) out[k] = n;
            });
            return out;
        }

        /** Событие уходит и в лог сессии, и подписчикам панели. */
        _emit(type, payload) {
            if (this.logger && typeof this.logger.logEvent === 'function') {
                try { this.logger.logEvent(type, payload); } catch (e) { /* лог не роняет бота */ }
            }
            this._listeners.forEach(function (cb) {
                try { cb(type, payload); } catch (e) { /* слушатель не роняет бота */ }
            });
        }

        _info(msg) {
            if (this.verbose && root.console && console.log) console.log('[BalanceBot] ' + msg);
        }

        _warn(msg) {
            if (root.console && console.warn) console.warn('[BalanceBot] ' + msg);
        }

        /** Фабрика для конфигов: BalanceBot.create({ ... }). */
        static create(options) {
            return new BalanceBot(options);
        }
    }

    BalanceBot.MODES = MODES;
    BalanceBot.DEFAULT_SUCCESS_OUTCOMES = DEFAULT_SUCCESS;
    BalanceBot.TICK_INTERVAL_MS = TICK_INTERVAL_MS;

    root.BalanceBot = BalanceBot;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { BalanceBot: BalanceBot };
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
