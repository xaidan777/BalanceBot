// BalancePolicy — веса действий, выборов и покупок для BalanceBot (SPEC.md §3).
// Политика ничего не знает об игре: она взвешивает kind/key/group того, что
// вернул адаптер. Домен настраивается спекой весов, а не кодом.
// Детерминизм обязателен: тай-брейк идёт по order → cost → key → индексу,
// Math.random не используется вовсе. Разброс — только через сидируемый RNG
// (spec.jitter + spec.seed), по умолчанию jitter = 0 и выбор строго повторяем.
// Реестр именованных политик: register(name, spec) / get(name) / names().
// Публикует globalThis.BalancePolicy.

(function (root) {
    'use strict';

    function isObject(v) {
        return typeof v === 'object' && v !== null && !Array.isArray(v);
    }

    function num(v, fallback) {
        return typeof v === 'number' && isFinite(v) ? v : fallback;
    }

    function str(v) {
        return typeof v === 'string' ? v : '';
    }

    /** FNV-1a: строка -> uint32. Нужен для стабильного сида по имени политики. */
    function hashString(s) {
        let h = 0x811c9dc5;
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        return h >>> 0;
    }

    /** mulberry32 — компактный сидируемый RNG, единственный источник случайности. */
    function makeRng(seed) {
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function seedOf(seed, name) {
        const base = typeof seed === 'number' && isFinite(seed) ? (seed | 0) : hashString(String(seed));
        return (base ^ hashString(String(name))) >>> 0;
    }

    /** Ключ элемента: явный key, затем meta.key, затем id/type. */
    function entryKey(entry) {
        if (!isObject(entry)) return '';
        return str(entry.key) || str(entry.meta && entry.meta.key) || str(entry.id) || str(entry.type);
    }

    function entryKind(entry) {
        if (!isObject(entry)) return '';
        return str(entry.kind) || str(entry.meta && entry.meta.kind);
    }

    function entryGroup(entry) {
        if (!isObject(entry)) return '';
        return str(entry.group) || str(entry.meta && entry.meta.group);
    }

    function entryCost(entry) {
        if (!isObject(entry)) return 0;
        return num(entry.cost, num(entry.meta && entry.meta.cost, 0));
    }

    const REGISTRY = new Map();

    class BalancePolicy {
        /**
         * spec: { name, base, kinds, keys, groups, choices, spend, costWeight,
         *         currency, minScore, unknown, order, jitter, seed, scorer, chooser }
         */
        constructor(spec) {
            const s = isObject(spec) ? spec : {};
            this.name = str(s.name) || 'Default';
            this.base = num(s.base, 0);
            this.kinds = isObject(s.kinds) ? Object.assign({}, s.kinds) : {};
            this.keys = isObject(s.keys) ? Object.assign({}, s.keys) : {};
            this.groups = isObject(s.groups) ? Object.assign({}, s.groups) : {};
            this.choices = isObject(s.choices) ? Object.assign({}, s.choices) : {};
            this.spend = isObject(s.spend) ? Object.assign({}, s.spend) : {};
            // Штраф за цену: score -= costWeight * cost. Плюс = экономия, минус = мотовство.
            this.costWeight = num(s.costWeight, 0);
            // Имя ресурса в state.resources, по которому проверяется доступность хода.
            this.currency = str(s.currency) || null;
            this.minScore = num(s.minScore, -Infinity);
            // Вес ключа, которого нет в таблицах: число или 'skip' (не брать вовсе).
            this.unknown = s.unknown === 'skip' ? 'skip' : num(s.unknown, 0);
            this.order = Array.isArray(s.order) ? s.order.slice() : [];
            this.jitter = num(s.jitter, 0);
            this.seed = s.seed === undefined ? 1 : s.seed;
            this.scorer = typeof s.scorer === 'function' ? s.scorer : null;
            this.chooser = typeof s.chooser === 'function' ? s.chooser : null;
            this._rng = makeRng(seedOf(this.seed, this.name));
        }

        /** Пересев RNG: одинаковый сид -> одинаковая последовательность решений. */
        reseed(seed) {
            if (seed !== undefined) this.seed = seed;
            this._rng = makeRng(seedOf(this.seed, this.name));
            return this;
        }

        /** Точечная правка веса без пересборки политики. */
        setWeight(table, key, weight) {
            const target = this[table];
            if (!isObject(target) || !key) return false;
            target[key] = num(weight, 0);
            return true;
        }

        // ===== Скоринг =====

        /** Вес из таблицы или значение по умолчанию для незнакомого ключа. */
        _weight(table, key) {
            if (!key) return 0;
            const w = table[key];
            if (typeof w === 'number' && isFinite(w)) return w;
            return null;
        }

        /** Детерминированный разброс из сидируемого RNG (0 при jitter = 0). */
        _noise() {
            return this.jitter > 0 ? this._rng() * this.jitter : 0;
        }

        /** Хватает ли валюты на ход: без currency в спеке проверка не делается. */
        _affordable(entry, state) {
            if (!this.currency) return true;
            const res = isObject(state) && isObject(state.resources) ? state.resources : null;
            if (!res) return true;
            const have = num(res[this.currency], null);
            if (have === null) return true;
            return entryCost(entry) <= have;
        }

        /**
         * Оценка хода. Кастомный scorer имеет приоритет: вернул число — это финальный счёт.
         * -Infinity = ход отбрасывается.
         */
        scoreAction(action, state) {
            if (!isObject(action)) return -Infinity;

            if (this.scorer) {
                let custom;
                try { custom = this.scorer(action, state, this); } catch (e) { custom = undefined; }
                if (typeof custom === 'number' && isFinite(custom)) return custom + this._noise();
                if (custom === false) return -Infinity;
            }

            if (!this._affordable(action, state)) return -Infinity;

            const kindW = this._weight(this.kinds, entryKind(action));
            const keyW = this._weight(this.keys, entryKey(action));
            const groupW = this._weight(this.groups, entryGroup(action));

            if (this.unknown === 'skip' && kindW === null && keyW === null && groupW === null) {
                return -Infinity;
            }

            let score = this.base;
            score += kindW === null ? 0 : kindW;
            score += keyW === null ? 0 : keyW;
            score += groupW === null ? 0 : groupW;
            if (kindW === null && keyW === null && groupW === null && this.unknown !== 'skip') {
                score += this.unknown;
            }

            // Подсказки адаптера: meta.weight складывается, meta.priority доминирует.
            const meta = isObject(action.meta) ? action.meta : null;
            if (meta) {
                score += num(meta.weight, 0);
                score += num(meta.priority, 0) * 1000;
            }

            score -= this.costWeight * entryCost(action);
            return score + this._noise();
        }

        /** Оценка покупки перед прогоном: таблица spend + те же правила цены. */
        scoreSpend(entry, state) {
            if (!isObject(entry)) return -Infinity;
            if (!this._affordable(entry, state)) return -Infinity;

            const keyW = this._weight(this.spend, entryKey(entry));
            const groupW = this._weight(this.groups, entryGroup(entry));
            if (this.unknown === 'skip' && keyW === null && groupW === null) return -Infinity;

            let score = this.base;
            score += keyW === null ? 0 : keyW;
            score += groupW === null ? 0 : groupW;
            if (keyW === null && groupW === null && this.unknown !== 'skip') score += this.unknown;

            const meta = isObject(entry.meta) ? entry.meta : null;
            if (meta) {
                score += num(meta.weight, 0);
                score += num(meta.priority, 0) * 1000;
            }

            score -= this.costWeight * entryCost(entry);
            return score + this._noise();
        }

        /** Позиция ключа в явном порядке order; не найден — в конец. */
        _orderIndex(key) {
            const i = this.order.indexOf(key);
            return i === -1 ? Number.MAX_SAFE_INTEGER : i;
        }

        /**
         * Общий детерминированный выбор лучшего элемента.
         * Тай-брейк: score ↓ → order ↑ → cost ↑ → key лексикографически → исходный индекс.
         */
        _pickBest(list, state, scoreFn) {
            if (!Array.isArray(list) || !list.length) return null;
            let best = null;
            for (let i = 0; i < list.length; i++) {
                const entry = list[i];
                const score = scoreFn.call(this, entry, state);
                if (!isFinite(score) || score < this.minScore) continue;
                const cand = {
                    entry: entry,
                    index: i,
                    score: score,
                    order: this._orderIndex(entryKey(entry)),
                    cost: entryCost(entry),
                    key: entryKey(entry)
                };
                if (best === null || BalancePolicy._better(cand, best)) best = cand;
            }
            return best;
        }

        /** Лучший ход из списка: { action, index, score } или null. */
        pickAction(actions, state) {
            const best = this._pickBest(actions, state, this.scoreAction);
            if (!best) return null;
            return { action: best.entry, index: best.index, score: best.score };
        }

        /** Лучшая покупка из списка: { entry, index, score } или null. */
        pickSpend(entries, state) {
            const best = this._pickBest(entries, state, this.scoreSpend);
            if (!best) return null;
            return { entry: best.entry, index: best.index, score: best.score };
        }

        /**
         * Индекс варианта в диалоге выбора. Диалог обязан быть закрыт, поэтому
         * при полном незнании вариантов возвращается 0, а не -1.
         */
        pickChoice(options, state) {
            if (!Array.isArray(options) || !options.length) return -1;

            if (this.chooser) {
                let custom;
                try { custom = this.chooser(options, state, this); } catch (e) { custom = undefined; }
                if (typeof custom === 'number' && custom >= 0 && custom < options.length) return custom | 0;
            }

            let best = null;
            for (let i = 0; i < options.length; i++) {
                const opt = options[i];
                const key = entryKey(opt);
                const keyW = this._weight(this.choices, key);
                const groupW = this._weight(this.groups, entryGroup(opt));
                const meta = isObject(opt) && isObject(opt.meta) ? opt.meta : null;
                let score = this.base;
                score += keyW === null ? 0 : keyW;
                score += groupW === null ? 0 : groupW;
                if (meta) {
                    score += num(meta.weight, 0);
                    score += num(meta.priority, 0) * 1000;
                }
                score -= this.costWeight * entryCost(opt);
                score += this._noise();

                const cand = {
                    index: i,
                    score: score,
                    order: this._orderIndex(key),
                    cost: entryCost(opt),
                    key: key
                };
                if (best === null || BalancePolicy._better(cand, best)) best = cand;
            }
            return best ? best.index : 0;
        }

        /** Спека политики без функций — годится для meta лога. */
        toJSON() {
            return {
                name: this.name,
                base: this.base,
                kinds: this.kinds,
                keys: this.keys,
                groups: this.groups,
                choices: this.choices,
                spend: this.spend,
                costWeight: this.costWeight,
                currency: this.currency,
                minScore: this.minScore === -Infinity ? null : this.minScore,
                unknown: this.unknown,
                order: this.order,
                jitter: this.jitter,
                seed: this.seed
            };
        }

        // ===== Сравнение кандидатов =====

        /** Полный детерминированный компаратор: ни одного равного случая не остаётся. */
        static _better(a, b) {
            if (a.score !== b.score) return a.score > b.score;
            if (a.order !== b.order) return a.order < b.order;
            if (a.cost !== b.cost) return a.cost < b.cost;
            if (a.key !== b.key) return a.key < b.key;
            return a.index < b.index;
        }

        // ===== Реестр =====

        /** Регистрирует именованную политику; повторная регистрация замещает старую. */
        static register(name, spec) {
            const key = str(name);
            if (!key) return null;
            const policy = spec instanceof BalancePolicy
                ? spec
                : new BalancePolicy(Object.assign({}, isObject(spec) ? spec : {}, { name: key }));
            policy.name = key;
            REGISTRY.set(key, policy);
            return policy;
        }

        /** Политика по имени или null. */
        static get(name) {
            return REGISTRY.get(str(name)) || null;
        }

        static has(name) {
            return REGISTRY.has(str(name));
        }

        static names() {
            return Array.from(REGISTRY.keys());
        }

        static unregister(name) {
            return REGISTRY.delete(str(name));
        }

        /** Принимает инстанс, имя из реестра или спеку — отдаёт всегда политику. */
        static resolve(source, fallbackName) {
            if (source instanceof BalancePolicy) return source;
            if (typeof source === 'string') {
                const found = BalancePolicy.get(source);
                if (found) return found;
                return new BalancePolicy({ name: source });
            }
            if (isObject(source)) return new BalancePolicy(source);
            const fb = BalancePolicy.get(fallbackName || 'Default');
            return fb || new BalancePolicy({ name: 'Default' });
        }
    }

    // Нейтральные политики по умолчанию — без единого доменного термина.
    BalancePolicy.register('Default', {});
    BalancePolicy.register('Cheapest', { costWeight: 1 });
    BalancePolicy.register('Expensive', { costWeight: -1 });
    BalancePolicy.register('Random', { jitter: 100, seed: 20260818 });

    root.BalancePolicy = BalancePolicy;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { BalancePolicy: BalancePolicy };
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
