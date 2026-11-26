// BalanceAdapter — базовый адаптер игры для BalanceBot (контракт SPEC.md §3).
// Ядро бота знает об игре ТОЛЬКО через эти методы; всё игровое живёт в подклассе.
// Дефолты безопасные: геттеры отдают пустые структуры, действия возвращают false,
// исключения наружу не летят. Переопределять обязательно: getPhase, getState,
// getActions, applyAction, navigate, getRunReport — остальное работает как no-op.
// Источник тика: выставить providesTick = true и звать emitTick(t); иначе бот
// поднимет собственный setInterval.
// Публикует globalThis.BalanceAdapter и globalThis.validateAdapter.

(function (root) {
    'use strict';

    /** Фазы жизненного цикла, которые обязан различать адаптер. */
    const PHASES = ['boot', 'menu', 'loading', 'run', 'run_end', 'unknown'];

    /** Строковые интенты навигации; объектный интент — { unit: number }. */
    const INTENTS = ['start_run', 'retry', 'next_unit', 'to_menu'];

    /** Без этих методов бот не поедет. */
    const REQUIRED = [
        'attach', 'detach', 'getPhase', 'getState',
        'getActions', 'applyAction', 'navigate', 'getRunReport'
    ];

    /** Опциональные расширения контракта; их отсутствие — предупреждение, не ошибка. */
    const OPTIONAL = [
        'setSpeed', 'getPendingChoice', 'applyChoice',
        'onTick', 'offTick', 'snapshotProgress', 'restoreProgress'
    ];

    function isObject(v) {
        return typeof v === 'object' && v !== null && !Array.isArray(v);
    }

    class BalanceAdapter {
        constructor(options) {
            const opts = isObject(options) ? options : {};
            this.id = typeof opts.id === 'string' && opts.id ? opts.id : 'adapter';
            this.version = typeof opts.version === 'string' && opts.version ? opts.version : '1.0.0';
            // true = адаптер сам гонит тик через emitTick(); false = бот поднимет setInterval.
            this.providesTick = opts.providesTick === true;
            this.bot = null;
            this.attached = false;
            this._tickListeners = new Set();
        }

        // ===== Жизненный цикл =====

        /** Подписка на игру. Подкласс вызывает super.attach(bot) первым делом. */
        attach(bot) {
            this.bot = bot || null;
            this.attached = true;
            return true;
        }

        /** Полная отписка. Повторный вызов безопасен. */
        detach() {
            this.bot = null;
            this.attached = false;
            this._tickListeners.clear();
            return true;
        }

        // ===== Геттеры состояния (обязаны быть дешёвыми и без побочек) =====

        /** Текущая фаза игры. Дефолт — 'unknown': бот будет только ждать. */
        getPhase() {
            return 'unknown';
        }

        /** Снимок состояния: ось прогрессии, внутренний шаг, ресурсы, сущности, флаги. */
        getState() {
            return BalanceAdapter.emptyState();
        }

        /** Допустимые ходы прямо сейчас: [{ id, kind, key, cost, target, meta }]. */
        getActions() {
            return [];
        }

        /** Отчёт о завершённом прогоне (подмножество RunRecord). null = отчёта нет. */
        getRunReport() {
            return null;
        }

        // ===== Действия =====

        /** Выполнить ход. true только если ход реально применён. */
        applyAction(action) { // eslint-disable-line no-unused-vars
            return false;
        }

        /** Навигация: 'start_run' | 'retry' | 'next_unit' | 'to_menu' | { unit }. */
        navigate(intent) { // eslint-disable-line no-unused-vars
            return false;
        }

        /** Ускорение прогона. false = ускорение не поддержано. */
        setSpeed(multiplier) { // eslint-disable-line no-unused-vars
            return false;
        }

        // ===== Выборы внутри прогона =====

        /** Открытый диалог выбора: { group, options: [{ key, label, meta }] } или null. */
        getPendingChoice() {
            return null;
        }

        /** Принять вариант выбора по индексу. */
        applyChoice(index) { // eslint-disable-line no-unused-vars
            return false;
        }

        // ===== Режим repeat: снимок/восстановление прогресса =====

        /** Снимок прогресса перед серией повторов. null = снимки не поддержаны. */
        snapshotProgress() {
            return null;
        }

        /** Восстановление снимка перед очередным повтором. */
        restoreProgress(snapshot) { // eslint-disable-line no-unused-vars
            return false;
        }

        // ===== Источник тика =====

        /** Подписка бота на тик адаптера. true = тик даёт адаптер, бот свой не заводит. */
        onTick(cb) {
            if (typeof cb !== 'function') return false;
            this._tickListeners.add(cb);
            return this.providesTick === true;
        }

        /** Отписка от тика адаптера. */
        offTick(cb) {
            this._tickListeners.delete(cb);
            return true;
        }

        /** Подкласс зовёт это из update/раф-цикла игры. Ошибки слушателей гасятся. */
        emitTick(time) {
            const t = typeof time === 'number' && isFinite(time) ? time : Date.now();
            this._tickListeners.forEach(function (cb) {
                try { cb(t); } catch (e) { /* тик слушателя не роняет игру */ }
            });
        }

        // ===== Служебное =====

        /** Паспорт адаптера для лога сессии. */
        describe() {
            const self = this;
            const caps = OPTIONAL.filter(function (m) {
                return typeof self[m] === 'function' && self[m] !== BalanceAdapter.prototype[m];
            });
            return { id: this.id, version: this.version, capabilities: caps };
        }

        /** Пустое состояние нужной формы — удобный фолбэк для подклассов. */
        static emptyState() {
            return { unit: 0, step: 0, resources: {}, entities: [], flags: {} };
        }
    }

    BalanceAdapter.PHASES = PHASES;
    BalanceAdapter.INTENTS = INTENTS;
    BalanceAdapter.REQUIRED_METHODS = REQUIRED;
    BalanceAdapter.OPTIONAL_METHODS = OPTIONAL;

    /**
     * Проверка адаптера перед стартом бота: наличие методов и вменяемость геттеров.
     * Геттеры дёргаются в try/catch — контракт требует, чтобы они не бросали.
     */
    function validateAdapter(adapter) {
        const missing = [];
        const warnings = [];

        if (!isObject(adapter) && typeof adapter !== 'function') {
            return { ok: false, missing: REQUIRED.slice(), warnings: ['адаптер не является объектом'] };
        }

        REQUIRED.forEach(function (m) {
            if (typeof adapter[m] !== 'function') missing.push(m);
        });
        OPTIONAL.forEach(function (m) {
            if (typeof adapter[m] !== 'function') warnings.push('нет опционального метода ' + m + '()');
        });

        if (typeof adapter.id !== 'string' || !adapter.id) warnings.push('не задан id адаптера');
        if (typeof adapter.version !== 'string' || !adapter.version) warnings.push('не задана version адаптера');

        if (typeof adapter.getPendingChoice === 'function' && typeof adapter.applyChoice !== 'function') {
            warnings.push('getPendingChoice() есть, а applyChoice() нет — выборы зависнут');
        }
        if (typeof adapter.onTick === 'function' && typeof adapter.offTick !== 'function') {
            warnings.push('onTick() есть, а offTick() нет — чистая отписка невозможна');
        }
        if (typeof adapter.restoreProgress === 'function' && typeof adapter.snapshotProgress !== 'function') {
            warnings.push('restoreProgress() есть, а snapshotProgress() нет — режим repeat неполон');
        }
        if (adapter.providesTick === true && typeof adapter.emitTick !== 'function') {
            warnings.push('providesTick=true, но emitTick() не реализован — тика не будет');
        }

        // getPhase(): значение обязано быть из PHASES.
        if (typeof adapter.getPhase === 'function') {
            try {
                const phase = adapter.getPhase();
                if (phase !== undefined && PHASES.indexOf(phase) === -1) {
                    warnings.push('getPhase() вернул "' + String(phase) + '" вне списка ' + PHASES.join('|'));
                }
            } catch (e) {
                warnings.push('getPhase() бросил исключение: ' + (e && e.message));
            }
        }

        // getState(): нужен объект с числовым unit — это ось X всех агрегатов.
        if (typeof adapter.getState === 'function') {
            try {
                const state = adapter.getState();
                if (!isObject(state)) {
                    warnings.push('getState() вернул не объект');
                } else if (typeof state.unit !== 'number' || !isFinite(state.unit)) {
                    warnings.push('getState().unit не число — ось прогрессии сломается');
                }
            } catch (e) {
                warnings.push('getState() бросил исключение: ' + (e && e.message));
            }
        }

        // getActions(): всегда массив, даже когда ходов нет.
        if (typeof adapter.getActions === 'function') {
            try {
                const actions = adapter.getActions();
                if (!Array.isArray(actions)) warnings.push('getActions() вернул не массив');
            } catch (e) {
                warnings.push('getActions() бросил исключение: ' + (e && e.message));
            }
        }

        return { ok: missing.length === 0, missing: missing, warnings: warnings };
    }

    BalanceAdapter.validate = validateAdapter;

    root.BalanceAdapter = BalanceAdapter;
    root.validateAdapter = validateAdapter;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { BalanceAdapter: BalanceAdapter, validateAdapter: validateAdapter };
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
