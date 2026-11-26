// Политики HEXSTORM для BalancePolicy: Primal / Gunslinger / Homelander / Flash.
// Веса выбора бонусов перенесены из _utils/autobot/autobot-strategies.js (STRATEGIES),
// веса категорий действий — из STRATEGY_WEIGHTS того же файла.
// Скорер читает только action.meta и state, которые отдаёт adapter.hexstorm.js:
// доменного знания об игре здесь нет, поэтому политику можно править отдельно от адаптера.
// Регистрируется в BalancePolicy, если ядро уже загружено; иначе публикуется как каталог.

(function (global) {
    'use strict';

    // Жёсткий приоритет «скиллов» поверх весов стратегии (autobot-strategies.SKILL_PRIORITY).
    const SKILL_PRIORITY = ['depot_bonus_hexstorm', 'depot_bonus_cannon'];
    // Бусты, которые бот не берёт никогда.
    const SKIP_BONUSES = ['depot_bonus_poison'];
    // Порог «база при смерти»: лечение становится важнее всего.
    const BASE_HP_PANIC = 0.35;
    // Цена автотурели: ниже неё бонус ADVANCE (tears) приоритетен, выше — почти не нужен.
    const GUN_COST = 85;

    // Веса категорий действий на политику (STRATEGY_WEIGHTS автобота).
    const CATEGORY_WEIGHTS = {
        Primal: { offense: 1.0, defense: 1.0, income: 1.0, utility: 0.9 },
        Gunslinger: { offense: 1.5, defense: 0.6, income: 0.9, utility: 0.7 },
        Homelander: { offense: 0.7, defense: 1.5, income: 0.9, utility: 1.0 },
        Flash: { offense: 1.3, defense: 0.7, income: 1.2, utility: 0.9 }
    };

    // Базовые веса по классу действия. Ремонт выше стройки: сохранить дороже, чем построить.
    const KIND_WEIGHTS = { repair: 900, build: 600, upgrade: 400, sell: 100 };

    // Веса выбора бонуса депо (1:1 с autobot-strategies.STRATEGIES).
    const BONUS_WEIGHTS = {
        Primal: {
            depot_bonus_cannon: 100,
            depot_bonus_hexstorm: 110,
            depot_bonus_shield: 90,
            depot_bonus_repair: 80,
            depot_bonus_drone_swarm: 75,
            depot_bonus_tears: 70,
            depot_bonus_gun_speed: 70,
            depot_bonus_gun_dmg: 60,
            depot_bonus_railtrail: 50,
            depot_bonus_heal: 40,
            depot_bonus_poison: 55,
            depot_bonus_collector: 85
        },
        Gunslinger: {
            depot_bonus_cannon: 100,
            depot_bonus_hexstorm: 110,
            depot_bonus_shield: 90,
            depot_bonus_repair: 80,
            depot_bonus_drone_swarm: 75,
            depot_bonus_tears: 70,
            depot_bonus_gun_speed: 70,
            depot_bonus_gun_dmg: 60,
            depot_bonus_railtrail: 50,
            depot_bonus_heal: 40,
            depot_bonus_poison: 55,
            depot_bonus_collector: 85
        },
        Homelander: {
            depot_bonus_shield: 100,
            depot_bonus_repair: 90,
            depot_bonus_hexstorm: 110,
            depot_bonus_drone_swarm: 65,
            depot_bonus_tears: 55,
            depot_bonus_overdrive: 70,
            depot_bonus_cannon: 60,
            depot_bonus_gun_dmg: 40,
            depot_bonus_gun_speed: 30,
            depot_bonus_railtrail: 20,
            depot_bonus_poison: 45,
            depot_bonus_collector: 85
        },
        Flash: {
            depot_bonus_overdrive: 100,
            depot_bonus_hexstorm: 110,
            depot_bonus_drone_swarm: 85,
            depot_bonus_tears: 80,
            depot_bonus_cannon: 80,
            depot_bonus_gun_speed: 70,
            depot_bonus_repair: 60,
            depot_bonus_shield: 50,
            depot_bonus_gun_dmg: 40,
            depot_bonus_railtrail: 30,
            depot_bonus_poison: 35,
            depot_bonus_collector: 65
        }
    };

    // Тяжёлая турель политики: Gunslinger играет конденсаторами (анлок ур.20).
    const HEAVY_TURRET = {
        Primal: 'railgun',
        Gunslinger: 'capacitor',
        Homelander: 'railgun',
        Flash: 'railgun'
    };

    function num(v, d) {
        const n = Number(v);
        return Number.isFinite(n) ? n : (d === undefined ? 0 : d);
    }

    // Категория действия: во что вкладывается ход (для весов политики).
    function categoryOf(action) {
        const meta = action.meta || {};
        if (action.kind === 'repair') return 'defense';
        if (action.kind === 'sell') return 'utility';
        if (meta.role === 'collector' || meta.isCollector) return 'income';
        return 'offense';
    }

    /**
     * Скор одного хода. Воспроизводит лестницу приоритетов боевого автобота:
     * срочный ремонт > апгрейд, снимающий блок расширения > коллектор по нужде >
     * турель по квоте 2:1:1 > рутинный апгрейд > снос.
     */
    function scoreAction(action, state, policy) {
        if (!action) return -Infinity;
        const meta = action.meta || {};
        const weights = policy.weights || {};
        const kindBase = num((weights.kind || {})[action.kind], 0);
        const category = categoryOf(action);
        const categoryWeight = num((weights.category || {})[category], 1);

        let score = kindBase;

        if (action.kind === 'repair') {
            const hp = num(meta.hpPercent, 1);
            if (meta.urgent) {
                // Коллектор ценнее турели: без энергии встаёт вся оборона.
                score += meta.isCollector ? 1000 : (meta.critical ? 600 : 300);
                score += (1 - hp) * 100;
            } else {
                score -= 500; // не срочный ремонт — только если делать больше нечего
            }
            // Под активным огнём чиним быстрым heal, в затишье — долгим fortify.
            if (meta.action === 'heal') score += meta.recentlyDamaged ? 120 : 0;
            if (meta.action === 'fortify') score += meta.recentlyDamaged ? -150 : 80;
        } else if (action.kind === 'build') {
            if (meta.role === 'collector') {
                if (meta.firstOne) score += 400;          // без коллектора нет ни энергии, ни дохода
                if (meta.energyStarved) score += 250;     // турели уже не запитать
                if (meta.ratioFilled) score += 150;       // квота закрыта — пора расширяться
                if (!meta.firstOne && !meta.energyStarved && !meta.ratioFilled) score -= 200;
            } else {
                // Интерлив по заполнению квоты: самый отстающий тип идёт первым.
                score += meta.deficit > 0 ? 300 : -150;
                score += Math.max(0, 5 - num(meta.fill)) * 20;
                if (meta.heavyWave) {
                    if (meta.slot === 'heavy') score += 200;
                    if (meta.slot === 'freeze') score -= 200;
                }
            }
        } else if (action.kind === 'upgrade') {
            if (meta.unlocksExpansion) score += 350;      // без улучшенного коллектора 3-й не поставить
            score += (1 - num(meta.hpPercent, 1)) * 60;
            if (meta.heavyWave && !meta.isCollector) score += 60;
        } else if (action.kind === 'sell') {
            score += num(meta.kills) > 0 ? -num(meta.kills) * 5 : 0;
        }

        // Персональный вес ключа действия перекрывает общий (если политика его задала).
        const keyWeights = weights.key || {};
        const typeKey = meta.type ? `${action.kind}:${meta.type}` : null;
        if (typeKey && keyWeights[typeKey] !== undefined) score += num(keyWeights[typeKey]);

        // Дорогой ход при пустом кошельке менее интересен, чем дешёвый той же ценности.
        const tears = num(state && state.resources && state.resources.tears, 0);
        if (tears > 0 && action.cost > 0) score -= (action.cost / tears) * 25;

        return score * categoryWeight;
    }

    /**
     * Выбор бонуса депо. Порядок: жёсткий приоритет скиллов -> динамические правила
     * (паника базы, дефицит экономики) -> веса политики. Возвращает индекс варианта.
     */
    function pickChoice(options, state, policy) {
        const list = Array.isArray(options) ? options : [];
        if (!list.length) return -1;
        const keys = list.map((o) => (typeof o === 'string' ? o : (o && o.key) || ''));

        for (const skill of SKILL_PRIORITY) {
            const idx = keys.indexOf(skill);
            if (idx >= 0) return idx;
        }

        const base = (policy.weights && policy.weights.choices && policy.weights.choices.bonus) || {};
        const priorities = {};
        for (const key of Object.keys(base)) priorities[key] = num(base[key]);
        for (const key of SKIP_BONUSES) priorities[key] = -1;

        const res = (state && state.resources) || {};
        // База при смерти — мгновенное лечение важнее любого усиления.
        const maxHp = num(res.base_hp_max);
        if (maxHp > 0 && num(res.base_hp) / maxHp < BASE_HP_PANIC) priorities.depot_bonus_heal = 100;
        // ADVANCE нужен только когда не хватает даже на автотурель.
        if (keys.indexOf('depot_bonus_tears') >= 0) {
            priorities.depot_bonus_tears = num(res.tears) < GUN_COST ? 95 : 10;
        }

        let bestIndex = 0;
        let bestScore = -Infinity;
        keys.forEach((key, index) => {
            const score = priorities[key] === undefined ? 0 : priorities[key];
            if (score > bestScore) { bestScore = score; bestIndex = index; }
        });
        return bestIndex;
    }

    // Определение одной политики в формате BalancePolicy.
    function definePolicy(name) {
        return {
            name,
            label: `${name} (HEXSTORM)`,
            weights: {
                kind: Object.assign({}, KIND_WEIGHTS),
                category: Object.assign({}, CATEGORY_WEIGHTS[name]),
                key: {},
                choices: { bonus: Object.assign({}, BONUS_WEIGHTS[name]) }
            },
            meta: {
                heavyTurret: HEAVY_TURRET[name],
                skillPriority: SKILL_PRIORITY.slice(),
                skipBonuses: SKIP_BONUSES.slice()
            },
            scoreAction(action, state) { return scoreAction(action, state, this); },
            pickChoice(options, state) { return pickChoice(options, state, this); }
        };
    }

    const POLICY_NAMES = ['Primal', 'Gunslinger', 'Homelander', 'Flash'];
    const POLICIES = {};
    for (const name of POLICY_NAMES) POLICIES[name] = definePolicy(name);

    // Регистрация в ядре, если оно уже загружено; иначе каталог просто лежит в globalThis.
    const Core = global.BalancePolicy;
    if (Core && typeof Core.register === 'function') {
        for (const name of POLICY_NAMES) {
            try { Core.register(name, POLICIES[name]); } catch (e) { /* ядро другой версии — пропускаем */ }
        }
    }

    const catalog = global.BalanceBotPolicies || (global.BalanceBotPolicies = {});
    catalog.hexstorm = { names: POLICY_NAMES.slice(), policies: POLICIES, scoreAction, pickChoice };

    if (typeof module === 'object' && module.exports) module.exports = catalog.hexstorm;
})(typeof globalThis !== 'undefined' ? globalThis : this);
