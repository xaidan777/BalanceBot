// BalanceBot reference-адаптер HEXSTORM — контракт BalanceAdapter (SPEC §3) поверх
// реального API игры: сцены Phaser, economyManager/levelManager/hexGrid/buildingManager,
// buildMenu/buildingActionsMenu, depotManager.bonusDialog.
//
// ЭТО ОБРАЗЕЦ ИНТЕГРАЦИИ. Файл не подключается из index.html, не патчит игру и не
// заменяет боевой автобот (_utils/autobot/). Подключается вручную в SDK-сборке.
// Все методы гасят исключения: наружу уходит false / null / пустая структура.
// Данные прогона копятся в буфере _run, отчёт собирается из него (сцена к тому
// моменту может быть уже уничтожена).

(function (global) {
    'use strict';

    const ADAPTER_ID = 'hexstorm';
    const ADAPTER_VERSION = '1.0.0';

    // Кеш геттеров: getState/getActions зовутся ботом каждый тик (250 мс).
    const STATE_CACHE_MS = 100;
    const ACTIONS_CACHE_MS = 150;
    // Такт UI-меню игры: show() -> select*() (как в _utils/autobot/autobot.js).
    const UI_CLICK_DELAY_MS = 200;
    // Окно «здание под активным огнём» (игровое время, мс): быстрый heal вместо fortify/upgrade.
    const RECENT_DAMAGE_WINDOW_MS = 3000;
    // Пороги ремонта из боевого автобота.
    const COLLECTOR_REPAIR_HP = 0.7;
    const TURRET_REPAIR_HP = 0.5;
    // Волна считается тяжёлой, если в ней есть эти типы (тогда приоритет тяжёлым турелям).
    const HEAVY_ATTACKERS = ['gasmant', 'fighter'];
    // Окно дедупликации выбора бонуса: dialog-пик и рост collectedBonuses — одно событие.
    const CHOICE_DEDUP_MS = 4000;
    // Кампания HEXSTORM: unit = levelManager.currentLevel, 1..40 (4 главы).
    const MIN_UNIT = 1;
    const MAX_UNIT = 40;
    const CHAPTER_SIZE = 10;

    const SCENE_PHASE = {
        BootScene: 'boot',
        MainMenuScene: 'menu',
        ModeMenuScene: 'menu',
        GameLoadingScene: 'loading',
        GameScene: 'run'
    };

    // ===== Мелкие утилиты =====

    function safe(fn, fallback) {
        try {
            const v = fn();
            return v === undefined ? fallback : v;
        } catch (e) {
            return fallback;
        }
    }

    function num(v, d) {
        const n = Number(v);
        return Number.isFinite(n) ? n : (d === undefined ? 0 : d);
    }

    function C() { return global.CONSTANTS || null; }
    function HU() { return global.HexUtils || null; }

    /** Плоская карта только с конечными числами (инвариант формата лога). */
    function finiteMap(src) {
        const out = {};
        if (!src) return out;
        for (const k of Object.keys(src)) {
            const n = Number(src[k]);
            if (Number.isFinite(n)) out[k] = n;
        }
        return out;
    }

    function readProgress() {
        return safe(() => {
            const raw = global.localStorage && global.localStorage.getItem('arcadiaProgress');
            return raw ? JSON.parse(raw) : null;
        }, null);
    }

    // ===== Адаптер =====

    const adapter = {
        id: ADAPTER_ID,
        version: ADAPTER_VERSION,

        // --- внутреннее состояние ---
        _bot: null,
        _game: null,
        _scene: null,
        _attached: false,
        _uiBusy: false,
        _speed: 1,
        _tickCbs: [],
        _timers: new Set(),
        _updateBound: null,
        _shutdownBound: null,
        _prevTracker: undefined,
        _damageTracker: null,
        _run: null,
        _report: null,
        _stateCache: null,
        _actionsCache: null,
        _metaSnapshot: null,   // ранги дерева/бустов, снятые в меню (для diff spend)
        _pendingSpend: [],
        _targetUnit: null,

        // ===== Жизненный цикл =====

        /** Подписка на активную сцену и мягкий хук урона. Повторный attach безопасен. */
        attach(bot) {
            return safe(() => {
                if (this._attached) this.detach();
                this._bot = bot || null;
                this._game = (bot && bot.game) || global.game || global.phaserGame || null;
                if (!this._game && global.Phaser && global.Phaser.GAMES) {
                    this._game = global.Phaser.GAMES[0] || null;
                }
                if (!this._game) return false;
                this._damageTracker = { add: (enemy, damage) => this._recordDamage(enemy, damage) };
                this._attached = true;
                this._bindScene(this._activeScene());
                return true;
            }, false);
        },

        /** Полная отписка: слушатели сцены, таймеры, хук урона, скорость времени. */
        detach() {
            return safe(() => {
                this._unbindScene();
                for (const t of this._timers) clearTimeout(t);
                this._timers.clear();
                this._tickCbs.length = 0;
                this._attached = false;
                this._bot = null;
                this._uiBusy = false;
                this._stateCache = null;
                this._actionsCache = null;
                return true;
            }, false);
        },

        /** Регистрация внешнего тика (источник — событие update активной сцены). */
        onTick(cb) {
            if (typeof cb !== 'function') return false;
            if (this._tickCbs.indexOf(cb) === -1) this._tickCbs.push(cb);
            return true;
        },

        offTick(cb) {
            const i = this._tickCbs.indexOf(cb);
            if (i >= 0) this._tickCbs.splice(i, 1);
            return true;
        },

        // ===== Фаза =====

        /** boot | menu | loading | run | run_end | unknown. */
        getPhase() {
            return safe(() => {
                const scene = this._activeScene();
                if (!scene) return 'unknown';
                const key = this._sceneKey(scene);
                const phase = SCENE_PHASE[key] || 'unknown';
                if (phase !== 'run') return phase;
                // GameScene: боевые менеджеры могут ещё не собраться — это всё ещё загрузка.
                if (!scene.levelManager || !scene.economyManager || !scene.hexGrid) return 'loading';
                if (scene.isVictory || scene.isGameOver) return 'run_end';
                return 'run';
            }, 'unknown');
        },

        // ===== Состояние =====

        /** { unit, step, resources, entities, flags }. Кешируется на STATE_CACHE_MS. */
        getState() {
            return safe(() => {
                const now = this._now();
                if (this._stateCache && now - this._stateCache.t < STATE_CACHE_MS) return this._stateCache.value;
                const value = this._buildState();
                this._stateCache = { t: now, value };
                return value;
            }, this._emptyState());
        },

        _emptyState() {
            return { unit: 0, step: 0, resources: {}, entities: [], flags: {} };
        },

        _buildState() {
            const scene = this._gameScene();
            if (!scene) {
                // Вне боя ось прогрессии = выбранная миссия меню либо прогресс сейва.
                return {
                    unit: this._menuUnit(),
                    step: 0,
                    resources: { meta_currency: num(readProgress() && readProgress().metaCurrency) },
                    entities: [],
                    flags: { in_run: false }
                };
            }
            const lm = scene.levelManager;
            const econ = scene.economyManager;
            const energy = safe(() => econ.getEnergyInfo(), { max: 0, used: 0, available: 0 });
            const baseHex = this._hexAt({ q: 0, r: 0 });
            const counts = this._countBuildings(scene);

            const entities = [];
            const enemies = scene.enemies || [];
            for (let i = 0; i < enemies.length; i++) {
                const e = enemies[i];
                if (!e || !e.active) continue;
                entities.push({
                    id: e.enemyId || `enemy_${i}`,
                    type: (e.enemyType && e.enemyType.id) || 'unknown',
                    tier: num(e.tier, 1),
                    hp: num(e.hp),
                    x: num(e.x),
                    y: num(e.y),
                    wave: num(e.spawnWave, -1)
                });
            }

            return {
                unit: num(lm.currentLevel, 0),
                step: num(lm.currentWave, 0),
                resources: {
                    tears: num(safe(() => econ.getPoints(), 0)),
                    energy_available: num(energy.available),
                    energy_max: num(energy.max),
                    energy_used: num(energy.used),
                    base_hp: baseHex ? num(baseHex.hp) : 0,
                    base_hp_max: baseHex ? num(baseHex.maxHp) : 0,
                    collectors: counts.collector,
                    guns: counts.gun,
                    heavy: counts.heavy,
                    freeze: counts.freeze,
                    enemies: entities.length,
                    buildable_hexes: this._buildableHexes(scene).length,
                    meta_currency: num(scene.progress && scene.progress.metaCurrency)
                },
                entities,
                flags: {
                    in_run: true,
                    victory: !!scene.isVictory,
                    game_over: !!scene.isGameOver,
                    stopped: !!scene.isGameStopped,
                    ui_busy: this._uiBusy,
                    heavy_wave: this._heavyWave(scene),
                    challenge: !!lm.challengeMode,
                    air_fight: !!safe(() => lm.isAirFight(), false),
                    fall_mode: !!scene.fallMode,
                    ice_peak: !!safe(() => lm.hasIcePeak(), false),
                    greed: !!safe(() => lm.hasGreed(), false),
                    bonus_dialog: !!safe(() => scene.depotManager.bonusDialog.visible, false)
                }
            };
        },

        // ===== Допустимые ходы =====

        /**
         * [{ id, kind, cost, target, meta }] — что реально можно сделать сейчас.
         * kind: build | upgrade | repair | sell. Пока крутится UI-последовательность — пусто.
         */
        getActions() {
            return safe(() => {
                if (this._uiBusy) return [];
                if (this.getPhase() !== 'run') return [];
                const scene = this._gameScene();
                if (!scene || scene.isGameStopped) return [];
                if (safe(() => scene.depotManager.bonusDialog.visible, false)) return [];
                const now = this._now();
                if (this._actionsCache && now - this._actionsCache.t < ACTIONS_CACHE_MS) return this._actionsCache.list;
                const list = this._collectActions(scene);
                this._actionsCache = { t: now, list };
                return list;
            }, []);
        },

        _collectActions(scene) {
            const c = C();
            const hu = HU();
            if (!c || !hu) return [];
            const T = c.HEX_TYPES;
            const econ = scene.economyManager;
            const lm = scene.levelManager;
            const points = num(safe(() => econ.getPoints(), 0));
            const heavyWave = this._heavyWave(scene);
            const counts = this._countBuildings(scene);
            const heavyType = this._heavyTurretType();
            const buildable = this._buildableHexes(scene);

            // Идеальное соотношение на коллектор: 2 автотурели : 1 тяжёлая : 1 фриз.
            const heavyUnlocked = !!safe(() => lm.isBuildingUnlocked(heavyType), false);
            const freezeUnlocked = !!safe(() => lm.isBuildingUnlocked(T.FREEZE), false);
            const targets = {
                gun: 2 * counts.collector,
                heavy: heavyUnlocked ? counts.collector : 0,
                freeze: freezeUnlocked ? counts.collector : 0
            };
            const ratioFilled = counts.gun >= targets.gun && counts.heavy >= targets.heavy && counts.freeze >= targets.freeze;
            const maxCollectors = num(safe(() => scene.getCurrentBuildZoneRadius(), 1)) + 1;
            const upgradedCollectors = (scene.collectors || []).filter((x) => x.hex && x.hex.isUpgraded).length;
            // 3-й коллектор не строим, пока ни один из стоящих не улучшен.
            const expansionBlocked = counts.collector >= 2 && upgradedCollectors === 0;

            const actions = [];

            // --- Постройка ---
            if (buildable.length) {
                const turretPlan = [
                    { type: T.GUN, slot: 'gun' },
                    { type: heavyType, slot: 'heavy' },
                    { type: T.FREEZE, slot: 'freeze' }
                ];
                const collectorCanBuild = counts.collector < maxCollectors && !expansionBlocked;
                if (collectorCanBuild && this._canBuild(scene, T.COLLECTOR)) {
                    const spot = this._bestHexForCollector(scene, buildable);
                    if (spot) {
                        actions.push(this._action('build', T.COLLECTOR, spot, num(c.ECONOMY.BUILDING_COSTS[T.COLLECTOR]), {
                            type: T.COLLECTOR,
                            role: 'collector',
                            deficit: counts.collector === 0 ? 2 : (ratioFilled ? 1 : 0),
                            energyStarved: num(safe(() => econ.getEnergyInfo().available, 0)) < 3,
                            ratioFilled,
                            firstOne: counts.collector === 0,
                            heavyWave
                        }));
                    }
                }
                for (const plan of turretPlan) {
                    if (!this._canBuild(scene, plan.type)) continue;
                    const hex = this._bestHexForTurret(scene, buildable);
                    if (!hex) continue;
                    const have = counts[plan.slot];
                    const want = targets[plan.slot];
                    actions.push(this._action('build', plan.type, hex, num(c.ECONOMY.BUILDING_COSTS[plan.type]), {
                        type: plan.type,
                        role: 'turret',
                        slot: plan.slot,
                        have,
                        want,
                        deficit: Math.max(0, want - have),
                        // Коэффициент заполнения квоты: пушка весит 2, тяжёлая/фриз — 1.
                        fill: plan.slot === 'gun' ? have / 2 : have,
                        ratioFilled,
                        heavyWave
                    }));
                }
            }

            // --- Апгрейд / ремонт / фортификация ---
            const critical = this._defenseCritical(scene);
            scene.hexGrid.forEach((hexData) => {
                if (!hexData || !hexData.building) return;
                if (hexData.building === T.BUILDING || hexData.building === T.BASE) return;
                if (hexData.disabled) return;
                const key = hu.hexKey(hexData.q, hexData.r);
                const bm = scene.buildingManager;
                if (bm && bm.reconstructInProgress && bm.reconstructInProgress.has(key)) return;

                const type = hexData.building;
                const isCollector = type === T.COLLECTOR;
                const hpPercent = num(hexData.maxHp) > 0 ? num(hexData.hp) / num(hexData.maxHp) : 1;
                const target = { q: hexData.q, r: hexData.r };
                const damagedRecently = this._recentlyDamaged(key);

                // upgrade
                const upgradeCost = num(c.ECONOMY.UPGRADE_COSTS[type], NaN);
                const canUpgrade = !hexData.isUpgraded &&
                    Number.isFinite(upgradeCost) &&
                    points >= upgradeCost &&
                    !!safe(() => lm.isUpgradeUnlocked(type), false) &&
                    !(bm && bm.upgradesInProgress && bm.upgradesInProgress.has(key)) &&
                    (!isCollector || (scene.guns || []).length >= 3);
                if (canUpgrade) {
                    actions.push(this._action('upgrade', type, target, upgradeCost, {
                        type,
                        isCollector,
                        hpPercent,
                        unlocksExpansion: isCollector && expansionBlocked,
                        ratioFilled,
                        heavyWave
                    }));
                }

                // heal
                const healRow = c.ECONOMY.HEAL_COSTS && c.ECONOMY.HEAL_COSTS[type];
                const healCost = healRow ? num(healRow[hexData.isUpgraded ? 1 : 0], NaN) : NaN;
                const canHeal = Number.isFinite(healCost) &&
                    points >= healCost &&
                    hpPercent < 1 &&
                    !!safe(() => lm.isAbilityUnlocked('heal'), false) &&
                    !(bm && bm.healsInProgress && bm.healsInProgress.has(key));
                if (canHeal) {
                    actions.push(this._action('repair', `heal:${type}`, target, healCost, {
                        action: 'heal',
                        type,
                        isCollector,
                        hpPercent,
                        critical,
                        recentlyDamaged: damagedRecently,
                        urgent: isCollector ? hpPercent < COLLECTOR_REPAIR_HP : hpPercent < TURRET_REPAIR_HP
                    }));
                }

                // fortify
                const fortifyCost = num(
                    safe(() => scene.getMetaFortifyCost(type), undefined) !== undefined
                        ? scene.getMetaFortifyCost(type)
                        : (c.ECONOMY.FORTIFY_COSTS && c.ECONOMY.FORTIFY_COSTS[type]),
                    NaN
                );
                const canFortify = !hexData.isFortified &&
                    Number.isFinite(fortifyCost) &&
                    points >= fortifyCost &&
                    !!safe(() => lm.isAbilityUnlocked('fortify'), false) &&
                    !(bm && bm.fortifiesInProgress && bm.fortifiesInProgress.has(key));
                if (canFortify) {
                    actions.push(this._action('repair', `fortify:${type}`, target, fortifyCost, {
                        action: 'fortify',
                        type,
                        isCollector,
                        hpPercent,
                        critical,
                        recentlyDamaged: damagedRecently,
                        urgent: false
                    }));
                }
            });

            // --- Снос: освободить место под коллектор, когда строить негде ---
            if (!buildable.length && counts.collector < maxCollectors && !expansionBlocked) {
                const gun = this._lowestKillGun(scene);
                if (gun && gun.hex) {
                    actions.push(this._action('sell', 'gun', { q: gun.hex.q, r: gun.hex.r }, 0, {
                        type: T.GUN,
                        reason: 'space_for_collector',
                        kills: num(gun.killCount)
                    }));
                }
            }

            return actions;
        },

        _action(kind, key, target, cost, meta) {
            return {
                id: `${kind}:${key}:${target.q},${target.r}`,
                kind,
                cost: num(cost),
                target: { q: num(target.q), r: num(target.r) },
                meta: meta || {}
            };
        },

        /** Выполняет ход через штатный UI игры. true — последовательность запущена. */
        applyAction(action) {
            return safe(() => {
                if (!action || this._uiBusy) return false;
                if (this.getPhase() !== 'run') return false;
                const scene = this._gameScene();
                if (!scene) return false;
                const hexData = this._hexAt(action.target);
                if (!hexData) return false;
                switch (action.kind) {
                    case 'build':
                        return this._runBuildMenu(scene, hexData, action.meta && action.meta.type);
                    case 'upgrade':
                        return this._runActionsMenu(scene, hexData, 'upgrade');
                    case 'repair':
                        return this._runActionsMenu(scene, hexData, action.meta && action.meta.action === 'fortify' ? 'fortify' : 'heal');
                    case 'sell':
                        return this._runActionsMenu(scene, hexData, 'destroy');
                    default:
                        return false;
                }
            }, false);
        },

        // Меню постройки: show() -> selectBuilding() через такт UI (как делает игрок).
        _runBuildMenu(scene, hexData, type) {
            const c = C();
            const hu = HU();
            if (!c || !hu || !scene.buildMenu || !type) return false;
            const pos = hu.hexToPixel(hexData.q, hexData.r);
            this._uiBusy = true;
            scene.buildMenu.show(pos.x + c.GAME_WIDTH / 2, pos.y + c.GAME_HEIGHT / 2, hexData);
            this._later(() => {
                try {
                    if (scene.buildMenu && scene.buildMenu.isVisible) scene.buildMenu.selectBuilding(type);
                    if (this._run) this._run.builds[type] = num(this._run.builds[type]) + 1;
                } finally {
                    this._uiBusy = false;
                    this._actionsCache = null;
                }
            }, UI_CLICK_DELAY_MS);
            return true;
        },

        // Меню действий строения: upgrade | heal | fortify | destroy.
        _runActionsMenu(scene, hexData, action) {
            const c = C();
            const hu = HU();
            if (!c || !hu || !scene.buildingActionsMenu) return false;
            const pos = hu.hexToPixel(hexData.q, hexData.r);
            this._uiBusy = true;
            scene.buildingActionsMenu.show(pos.x + c.GAME_WIDTH / 2, pos.y + c.GAME_HEIGHT / 2, hexData);
            this._later(() => {
                try {
                    if (scene.buildingActionsMenu && scene.buildingActionsMenu.isVisible) {
                        scene.buildingActionsMenu.selectAction(action);
                    }
                } finally {
                    this._uiBusy = false;
                    this._actionsCache = null;
                }
            }, UI_CLICK_DELAY_MS);
            return true;
        },

        // ===== Навигация =====

        /** intent: 'start_run' | 'retry' | 'next_unit' | 'to_menu' | { unit }. */
        navigate(intent) {
            return safe(() => {
                const scene = this._activeScene();
                if (!scene) return false;
                const key = this._sceneKey(scene);

                if (intent && typeof intent === 'object') {
                    return this._startUnit(scene, num(intent.unit, MIN_UNIT));
                }

                switch (String(intent || '')) {
                    case 'to_menu':
                        if (key === 'ModeMenuScene') return true;
                        scene.scene.start('ModeMenuScene', { selectedMode: 'story' });
                        return true;

                    case 'retry': {
                        const unit = this._currentUnit();
                        return unit ? this._startUnit(scene, unit) : false;
                    }

                    case 'next_unit': {
                        const unit = this._currentUnit();
                        return unit ? this._startUnit(scene, Math.min(MAX_UNIT, unit + 1)) : false;
                    }

                    case 'start_run': {
                        if (key === 'MainMenuScene') {
                            scene.scene.start('ModeMenuScene', { selectedMode: 'story' });
                            return true;
                        }
                        if (key === 'GameLoadingScene') return true;      // уже грузимся
                        if (key === 'GameScene') return this.getPhase() === 'run';
                        return this._startUnit(scene, this._targetUnit || this._menuUnit() || MIN_UNIT);
                    }

                    default:
                        return false;
                }
            }, false);
        },

        // Прямой старт миссии: ModeMenuScene -> GameLoadingScene { levelId }.
        _startUnit(scene, unit) {
            const target = Math.max(MIN_UNIT, Math.min(MAX_UNIT, num(unit, MIN_UNIT)));
            // Залоченный уровень стартовать нельзя — узнаём это по маркерам карты кампании.
            const status = safe(() => scene.getLevelStatus(scene.progress, target - 1), null);
            if (status === 'locked') return false;
            this._targetUnit = target;
            safe(() => global.localStorage.setItem('arcadiaLastMode', 'story'), null);
            // Меню — момент, когда мета уже куплена: снимаем срез для state_before/spend.
            this._captureMetaSnapshot(scene);
            scene.scene.start('GameLoadingScene', { levelId: target });
            return true;
        },

        // ===== Отчёт о прогоне =====

        /**
         * Блоки RunRecord (без choices/spend — их ведёт бот, см. SPEC §3.1).
         * Собирается из буфера _run: сцена к моменту вызова может быть мертва.
         */
        getRunReport() {
            return safe(() => {
                if (this._report) return this._report;
                const scene = this._gameScene();
                if (!scene || !this._run) return null;
                return this._buildReport(scene, scene.isVictory ? 'victory' : (scene.isGameOver ? 'defeat' : 'in_progress'));
            }, null);
        },

        _buildReport(scene, outcome) {
            const run = this._run || this._emptyRun(0);
            const lm = scene && scene.levelManager;
            const econ = scene && scene.economyManager;
            const stats = safe(() => econ.getStatistics(), {}) || {};
            const unit = num(run.unit || (lm && lm.currentLevel), 0);
            const durationMs = this._runDurationMs();
            const baseHex = this._hexAt({ q: 0, r: 0 });
            const progress = readProgress() || {};

            const metrics = {
                kills: num(scene && scene.enemiesKilled),
                duration_sec: durationMs / 1000,
                income_total: num(stats.total),
                income_from_buildings: num(stats.fromBuildings),
                income_from_enemies: num(stats.fromEnemies),
                reward: num(run.reward),
                wave_reached: num(run.maxWave || (lm && lm.currentWave)),
                waves_total: num(safe(() => lm.getProgress().totalWaves, 0)),
                base_hp_left: baseHex ? num(baseHex.hp) : 0,
                buildings_built: Object.keys(run.builds).reduce((s, k) => s + num(run.builds[k]), 0),
                buildings_lost: num(run.buildingsLost),
                bonuses_taken: run.choices.length,
                spend_skill_total: run.spend.filter((s) => s.group === 'skill').reduce((s, e) => s + num(e.cost), 0),
                spend_boost_total: run.spend.filter((s) => s.group === 'boost').reduce((s, e) => s + num(e.cost), 0)
            };
            if (baseHex && num(baseHex.maxHp) > 0) {
                metrics.base_hp_percent = (num(baseHex.hp) / num(baseHex.maxHp)) * 100;
            }

            const breakdowns = {};
            const bySource = {};
            if (stats.fromBuildings !== undefined) bySource.buildings = num(stats.fromBuildings);
            if (stats.fromEnemies !== undefined) bySource.enemies = num(stats.fromEnemies);
            if (Object.keys(bySource).length) breakdowns.income_by_source = bySource;
            const byEnemy = finiteMap(stats.fromEnemiesByType);
            if (Object.keys(byEnemy).length) breakdowns.income_by_enemy = byEnemy;
            const builds = finiteMap(run.builds);
            if (Object.keys(builds).length) breakdowns.buildings_by_type = builds;
            const metaUpgrades = finiteMap(progress.metaUpgrades);
            if (Object.keys(metaUpgrades).length) breakdowns.meta_upgrades = metaUpgrades;

            const matrices = {};
            if (Object.keys(run.damageByWave).length) matrices.damage_by_wave = run.damageByWave;
            if (Object.keys(run.killsByWave).length) matrices.kills_by_wave = run.killsByWave;

            return {
                unit,
                unit_label: `L${unit}`,
                outcome,
                duration_ms: durationMs,
                dimensions: {
                    chapter: Math.ceil(unit / CHAPTER_SIZE),
                    difficulty: safe(() => global.DifficultyManager.getSelectedId(), 'normal'),
                    mode: safe(() => lm.challengeMode, false) ? 'challenge' : 'story',
                    air_fight: !!safe(() => lm.isAirFight(), false)
                },
                metrics: finiteMap(metrics),
                breakdowns,
                matrices,
                state_before: finiteMap(run.stateBefore)
            };
        },

        /** Расширение контракта: выборы бонусов, сделанные ВНУТРИ прогона. */
        getRunChoices() {
            return this._run ? this._run.choices.slice() : [];
        },

        /** Расширение контракта: мета-покупки, сделанные ПЕРЕД прогоном (diff по сейву). */
        getRunSpend() {
            return this._run ? this._run.spend.slice() : [];
        },

        // ===== Скорость =====

        /** Ускорение прогона: timeScale времени, твинов и физики. */
        setSpeed(x) {
            return safe(() => {
                const v = num(x, 1);
                if (!(v > 0)) return false;
                this._speed = v;
                this._applySpeed(this._gameScene());
                return true;
            }, false);
        },

        _applySpeed(scene) {
            if (!scene) return;
            const v = this._speed;
            if (scene.time && scene.time.timeScale !== v) scene.time.timeScale = v;
            if (scene.tweens && scene.tweens.timeScale !== v) scene.tweens.timeScale = v;
            if (scene.physics && scene.physics.world && scene.physics.world.timeScale !== v) {
                scene.physics.world.timeScale = v;
            }
        },

        // ===== Выбор бонуса депо =====

        /** { group: 'bonus', options: [{ key, label, meta }] } | null. */
        getPendingChoice() {
            return safe(() => {
                const scene = this._gameScene();
                const dialog = scene && scene.depotManager && scene.depotManager.bonusDialog;
                if (!dialog || !dialog.visible) return null;
                const options = (dialog.bonusOptions || []).map((key) => ({
                    key,
                    label: String(key).replace(/^depot_bonus_/, ''),
                    meta: { owned: num(safe(() => scene.depotManager.getBonusCount(key), 0)) }
                }));
                if (!options.length) return null;
                return { group: 'bonus', options };
            }, null);
        },

        /** Выбирает вариант в диалоге бонусов и подтверждает его. */
        applyChoice(index) {
            return safe(() => {
                if (this._uiBusy) return false;
                const scene = this._gameScene();
                const dialog = scene && scene.depotManager && scene.depotManager.bonusDialog;
                if (!dialog || !dialog.visible) return false;
                const options = dialog.bonusOptions || [];
                const i = num(index, -1);
                if (i < 0 || i >= options.length) return false;
                const key = options[i];
                this._uiBusy = true;
                dialog.selectBonus(key, i);
                this._later(() => {
                    try {
                        if (dialog.visible) dialog.handleSelect();
                        this._recordChoice(key, 'dialog');
                    } finally {
                        this._uiBusy = false;
                    }
                }, UI_CLICK_DELAY_MS);
                return true;
            }, false);
        },

        // ===== Привязка к сцене =====

        _activeScene() {
            return safe(() => {
                const scenes = this._game && this._game.scene && this._game.scene.scenes;
                if (!scenes) return null;
                return scenes.find((s) => s.sys.isActive()) || null;
            }, null);
        },

        _gameScene() {
            const scene = this._activeScene();
            return scene && this._sceneKey(scene) === 'GameScene' ? scene : null;
        },

        _sceneKey(scene) {
            return safe(() => scene.sys.settings.key, '');
        },

        _bindScene(scene) {
            if (!scene || this._scene === scene) return;
            this._unbindScene();
            this._scene = scene;
            this._updateBound = (time) => this._onSceneUpdate(time);
            this._shutdownBound = () => this._onSceneShutdown();
            scene.events.on('update', this._updateBound);
            scene.events.once('shutdown', this._shutdownBound);
            if (this._sceneKey(scene) === 'GameScene' && this._damageTracker) {
                this._prevTracker = scene.autobotDamageTracker;
                scene.autobotDamageTracker = this._damageTracker;
            }
        },

        _unbindScene() {
            const scene = this._scene;
            if (!scene) return;
            safe(() => {
                if (this._updateBound) scene.events.off('update', this._updateBound);
                if (this._shutdownBound) scene.events.off('shutdown', this._shutdownBound);
            }, null);
            if (scene.autobotDamageTracker === this._damageTracker) {
                scene.autobotDamageTracker = this._prevTracker === undefined ? null : this._prevTracker;
            }
            this._prevTracker = undefined;
            this._scene = null;
            this._updateBound = null;
            this._shutdownBound = null;
        },

        _onSceneShutdown() {
            const wasGame = this._sceneKey(this._scene) === 'GameScene';
            this._unbindScene();
            if (wasGame && this._run && !this._report) this._closeRun('aborted');
            if (this._attached) this._later(() => this._bindScene(this._activeScene()), 0);
        },

        // Тик: следит за сменой сцены, ведёт буфер прогона, дергает подписчиков.
        _onSceneUpdate() {
            if (!this._attached) return;
            safe(() => {
                const scene = this._activeScene();
                if (scene && scene !== this._scene) this._bindScene(scene);
                this._pump();
            }, null);
            for (const cb of this._tickCbs.slice()) safe(() => cb(this), null);
        },

        // Пер-тиковое ведение прогона: старт/финиш, скорость, урон, бонусы, потери.
        _pump() {
            const phase = this.getPhase();
            const scene = this._gameScene();

            if (phase === 'menu') {
                this._captureMetaSnapshot(this._activeScene());
                return;
            }
            if (!scene) return;

            this._applySpeed(scene);

            if (phase === 'run') {
                if (!this._run || this._run.unit !== num(scene.levelManager.currentLevel)) {
                    this._openRun(scene);
                }
                this._trackWave(scene);
                this._trackBuildingDamage(scene);
                this._trackCollectedBonuses(scene);
                return;
            }
            if (phase === 'run_end' && this._run && !this._report) {
                this._closeRun(scene.isVictory ? 'victory' : 'defeat');
            }
        },

        _emptyRun(unit) {
            return {
                unit,
                startedAt: Date.now(),
                pauseAccumMs: 0,
                pauseStartedAt: null,
                damageByWave: {},
                killsByWave: {},
                builds: {},
                buildingsLost: 0,
                buildingHp: new Map(),
                damagedAt: new Map(),
                maxWave: 0,
                choices: [],
                spend: [],
                stateBefore: {},
                collectedSeen: 0,
                reward: 0
            };
        },

        _openRun(scene) {
            const unit = num(scene.levelManager.currentLevel);
            this._run = this._emptyRun(unit);
            this._report = null;
            this._run.stateBefore = this._readStateBefore(scene);
            this._run.spend = this._pendingSpend.slice();
            this._pendingSpend.length = 0;
            if (scene.depotManager) {
                scene.depotManager.collectedBonuses = scene.depotManager.collectedBonuses || [];
                this._run.collectedSeen = scene.depotManager.collectedBonuses.length;
            }
        },

        _closeRun(outcome) {
            const scene = this._gameScene();
            if (outcome === 'victory' && scene) this._run.reward = this._calcReward(scene);
            this._report = this._buildReport(scene, outcome);
            this._stateCache = null;
            this._actionsCache = null;
        },

        // Награда за победу считается той же формулой, что и в игре.
        _calcReward(scene) {
            return num(safe(() => {
                const rank = scene.missionManager ? scene.missionManager.calculateRank() : 1;
                const collected = num(safe(() => scene.economyManager.getStatistics().total, 0));
                return typeof global.calculateLevelReward === 'function'
                    ? global.calculateLevelReward(num(scene.levelManager.currentLevel), rank, collected)
                    : 0;
            }, 0));
        },

        _runDurationMs() {
            if (!this._run) return 0;
            const realMs = Date.now() - this._run.startedAt - this._run.pauseAccumMs;
            return Math.max(0, realMs) * (this._speed || 1);
        },

        _runGameTimeMs() {
            return this._runDurationMs();
        },

        // ===== Трекинг внутри прогона =====

        _recordDamage(enemy, damage) {
            const d = num(damage);
            if (!this._run || d <= 0) return;
            const wave = (enemy && enemy.spawnWave !== null && enemy.spawnWave !== undefined) ? String(enemy.spawnWave) : 'unknown';
            const type = (enemy && enemy.enemyType && enemy.enemyType.id) || 'unknown';
            const tier = num(enemy && enemy.tier, 1);
            const category = tier > 1 ? `${type}_t${tier}` : type;
            const row = this._run.damageByWave[wave] || (this._run.damageByWave[wave] = {});
            row[category] = num(row[category]) + d;
        },

        _trackWave(scene) {
            const wave = num(scene.levelManager.currentWave);
            if (wave > this._run.maxWave) this._run.maxWave = wave;
            const killed = num(scene.enemiesKilled);
            const key = String(wave);
            const row = this._run.killsByWave[key] || (this._run.killsByWave[key] = { total: 0 });
            const prev = num(this._run._lastKills);
            if (killed > prev) row.total = num(row.total) + (killed - prev);
            this._run._lastKills = killed;

            const paused = !!(scene.time && scene.time.paused);
            if (paused && !this._run.pauseStartedAt) this._run.pauseStartedAt = Date.now();
            else if (!paused && this._run.pauseStartedAt) {
                this._run.pauseAccumMs += Date.now() - this._run.pauseStartedAt;
                this._run.pauseStartedAt = null;
            }
        },

        // HP строений: падение HP -> метка «под огнём»; исчезновение -> потеря.
        _trackBuildingDamage(scene) {
            const hu = HU();
            const c = C();
            if (!hu || !c) return;
            const seen = new Set();
            const now = this._runGameTimeMs();
            scene.hexGrid.forEach((hexData) => {
                if (!hexData || !hexData.building || hexData.building === c.HEX_TYPES.BASE) return;
                const key = hu.hexKey(hexData.q, hexData.r);
                seen.add(key);
                const prev = this._run.buildingHp.get(key);
                const hp = num(hexData.hp);
                if (prev !== undefined && hp < prev) this._run.damagedAt.set(key, now);
                this._run.buildingHp.set(key, hp);
            });
            for (const key of Array.from(this._run.buildingHp.keys())) {
                if (seen.has(key)) continue;
                this._run.buildingHp.delete(key);
                this._run.damagedAt.delete(key);
                this._run.buildingsLost += 1;
            }
        },

        _recentlyDamaged(key) {
            if (!this._run) return false;
            const at = this._run.damagedAt.get(key);
            if (at === undefined) return false;
            return (this._runGameTimeMs() - at) < RECENT_DAMAGE_WINDOW_MS;
        },

        // Бонусы, попавшие в депо мимо applyChoice (greed-выдача, авто-подбор).
        _trackCollectedBonuses(scene) {
            const dm = scene.depotManager;
            const list = dm && dm.collectedBonuses;
            if (!list || list.length === this._run.collectedSeen) return;
            for (let i = this._run.collectedSeen; i < list.length; i++) this._recordChoice(list[i], 'collected');
            this._run.collectedSeen = list.length;
        },

        _recordChoice(key, source) {
            if (!this._run || !key) return;
            const at = Math.round(this._runGameTimeMs());
            const dup = this._run.choices.some((ch) => ch.key === key && Math.abs(num(ch.at_ms) - at) < CHOICE_DEDUP_MS);
            if (dup) return;
            this._run.choices.push({
                group: 'bonus',
                key,
                at_ms: at,
                cost: 0,
                label: String(key).replace(/^depot_bonus_/, ''),
                source: source || 'dialog'
            });
        },

        // ===== Мета перед прогоном =====

        // Числовой срез экономики меты: сколько есть, сколько стоит всё открытое.
        _readStateBefore(scene) {
            const strategies = global.AutoBotStrategies;
            const snap = safe(() => strategies.getMetaPhaseSnapshot(scene), null);
            if (snap) {
                const out = finiteMap(snap);
                if (out.meta_currency !== undefined) {
                    out.currency = out.meta_currency;
                    delete out.meta_currency;
                }
                return out;
            }
            const progress = (scene && scene.progress) || readProgress() || {};
            return { currency: num(progress.metaCurrency) };
        },

        // Срез купленного (ранги дерева + владение бустами) для diff в spend.
        _captureMetaSnapshot(scene) {
            const progress = (scene && scene.progress) || readProgress();
            if (!progress) return;
            const tree = {};
            const src = progress.skillTree || {};
            for (const id of Object.keys(src)) tree[id] = num(src[id]);
            const owned = {};
            const deck = progress.boostDeck || {};
            for (const key of Object.keys(deck.owned || {})) if (deck.owned[key]) owned[key] = 1;

            if (this._metaSnapshot) this._diffSpend(scene, this._metaSnapshot, { tree, owned });
            this._metaSnapshot = { tree, owned };
        },

        // Разница двух срезов -> записи spend (group 'skill' / 'boost') к следующему прогону.
        _diffSpend(scene, before, after) {
            const nodes = this._treeNodes(scene);
            for (const id of Object.keys(after.tree)) {
                const from = num(before.tree[id]);
                const to = num(after.tree[id]);
                for (let rank = from + 1; rank <= to; rank++) {
                    const node = nodes.get(id);
                    const cost = node && Array.isArray(node.cost) ? num(node.cost[rank - 1]) : 0;
                    this._pendingSpend.push({
                        group: 'skill',
                        key: (node && node.param) || id,
                        rank,
                        cost,
                        label: this._nodeLabel(node) || id
                    });
                }
            }
            const catalog = this._boostCatalog();
            for (const key of Object.keys(after.owned)) {
                if (before.owned[key]) continue;
                this._pendingSpend.push({
                    group: 'boost',
                    key,
                    cost: num(catalog.get(key) && catalog.get(key).cost),
                    label: String(key).replace(/^depot_bonus_/, '')
                });
            }
        },

        _treeNodes(scene) {
            const map = new Map();
            const tree = safe(() => (scene || this._activeScene()).cache.json.get('skills_tree'), null);
            const list = tree && Array.isArray(tree.nodes) ? tree.nodes : [];
            for (const node of list) if (node && node.id) map.set(node.id, node);
            return map;
        },

        _nodeLabel(node) {
            if (!node || !node.name) return '';
            return node.name.en || node.name.ru || '';
        },

        _boostCatalog() {
            const map = new Map();
            const Bm = safe(() => global.AutoBotStrategies._getBoostManager(), null) || global.BoostManager || null;
            const list = (Bm && Bm.CATALOG) || [];
            for (const entry of list) if (entry && entry.key) map.set(entry.key, entry);
            return map;
        },

        // ===== Помощники по игровому полю =====

        _hexAt(target) {
            return safe(() => {
                const scene = this._gameScene();
                const hu = HU();
                if (!scene || !hu || !target) return null;
                return scene.hexGrid.get(hu.hexKey(num(target.q), num(target.r))) || null;
            }, null);
        },

        // Свободные поля в зоне стройки (без минерала, без стройки в процессе).
        _buildableHexes(scene) {
            return safe(() => {
                const c = C();
                const hu = HU();
                if (!c || !hu) return [];
                const radius = num(safe(() => scene.getCurrentBuildZoneRadius(), 1));
                const fallTarget = scene.fallMode && scene.fallMode.target;
                const inProgress = (scene.buildingManager && scene.buildingManager.buildingsInProgress) || null;
                const out = [];
                scene.hexGrid.forEach((hexData) => {
                    if (!hexData || hexData.type !== c.HEX_TYPES.FIELD) return;
                    if (hexData.building || hexData.hasMineral) return;
                    if (fallTarget && hexData.q === fallTarget.q && hexData.r === fallTarget.r) return;
                    if (!hu.isInBuildZone(hexData.q, hexData.r, 0, 0, radius)) return;
                    if (inProgress && inProgress.has(hu.hexKey(hexData.q, hexData.r))) return;
                    out.push(hexData);
                });
                return out;
            }, []);
        },

        // Строения по типам; строящиеся считаются по buildingType.
        _countBuildings(scene) {
            const c = C();
            const counts = { collector: 0, gun: 0, heavy: 0, freeze: 0, other: 0, total: 0 };
            if (!c) return counts;
            const T = c.HEX_TYPES;
            const heavy = this._heavyTurretType();
            safe(() => {
                scene.hexGrid.forEach((hexData) => {
                    if (!hexData || !hexData.building) return;
                    const type = hexData.building === T.BUILDING ? hexData.buildingType : hexData.building;
                    if (!type || type === T.BASE) return;
                    counts.total++;
                    if (type === T.COLLECTOR) counts.collector++;
                    else if (type === T.GUN) counts.gun++;
                    else if (type === T.FREEZE) counts.freeze++;
                    else if (type === heavy) counts.heavy++;
                    else counts.other++;
                });
            }, null);
            return counts;
        },

        // Тяжёлая турель зависит от политики: Gunslinger строит конденсаторы, остальные — рейлганы.
        _heavyTurretType() {
            const c = C();
            if (!c) return 'railgun';
            const policy = safe(() => this._bot.getStatus().policy, '') || safe(() => this._bot.policy.name, '') || '';
            return policy === 'Gunslinger' ? c.HEX_TYPES.CAPACITOR : c.HEX_TYPES.RAILGUN;
        },

        _canBuild(scene, type) {
            return safe(() => {
                const c = C();
                if (!c || !type) return false;
                if (!scene.levelManager.isBuildingUnlocked(type)) return false;
                const cost = num(c.ECONOMY.BUILDING_COSTS[type], Infinity);
                if (scene.economyManager.getPoints() < cost) return false;
                if (type === c.HEX_TYPES.COLLECTOR) return true;
                const econ = scene.economyManager;
                if (typeof econ.hasEnoughEnergyFor === 'function') return !!econ.hasEnoughEnergyFor(type);
                const need = num(c.ECONOMY.ENERGY_REQUIREMENTS[type]);
                return num(econ.getEnergyInfo().available) >= need;
            }, false);
        },

        // Турель ставим ближе к сектору спавна текущей волны и дальше от центра.
        _bestHexForTurret(scene, buildable) {
            return safe(() => {
                const c = C();
                const hu = HU();
                if (!buildable.length) return null;
                const wave = safe(() => scene.levelManager.getCurrentWaveConfig(), null);
                const dirKey = wave && wave.spawnDirections && wave.spawnDirections[0];
                const dirCfg = dirKey && c.SPAWN_DIRECTIONS ? c.SPAWN_DIRECTIONS[dirKey] : null;
                if (!dirCfg) return buildable[0];
                const targetAngle = num(dirCfg.angleCenter);
                let best = null;
                let bestScore = -Infinity;
                for (const hex of buildable) {
                    const pos = hu.hexToPixel(hex.q, hex.r);
                    let diff = Math.abs(Math.atan2(pos.y, pos.x) - targetAngle);
                    if (diff > Math.PI) diff = 2 * Math.PI - diff;
                    const score = (Math.PI - diff) * 10 + hu.hexDistance(hex.q, hex.r, 0, 0) * 2;
                    if (score > bestScore) { bestScore = score; best = hex; }
                }
                return best || buildable[0];
            }, buildable[0] || null);
        },

        // Коллектор: на земле — рядом с минералами, в воздухе — дальше от сектора атаки.
        _bestHexForCollector(scene, buildable) {
            return safe(() => {
                const hu = HU();
                const c = C();
                if (!buildable.length) return null;
                const airFight = !!safe(() => scene.levelManager.isAirFight(), false);

                if (!airFight) {
                    const minerals = [];
                    scene.hexGrid.forEach((hex) => { if (hex && hex.hasMineral) minerals.push(hex); });
                    if (!minerals.length) return buildable[0];
                    let best = null;
                    let bestDist = Infinity;
                    for (const hex of buildable) {
                        let d = Infinity;
                        for (const m of minerals) d = Math.min(d, hu.hexDistance(hex.q, hex.r, m.q, m.r));
                        if (d < bestDist) { bestDist = d; best = hex; }
                    }
                    return best || buildable[0];
                }

                const wave = safe(() => scene.levelManager.getCurrentWaveConfig(), null);
                const dirKey = wave && wave.spawnDirections && wave.spawnDirections[0];
                const dirCfg = dirKey && c.SPAWN_DIRECTIONS ? c.SPAWN_DIRECTIONS[dirKey] : null;
                const attackAngle = dirCfg ? num(dirCfg.angleCenter) : null;
                const collectorHexes = (scene.collectors || []).map((x) => x.hex).filter(Boolean);
                let best = null;
                let bestScore = -Infinity;
                for (const hex of buildable) {
                    // Вплотную к другому коллектору радиусы почти полностью перекрываются.
                    const adjacent = collectorHexes.some((h) => hu.hexDistance(hex.q, hex.r, h.q, h.r) === 1);
                    let safety = 0;
                    if (attackAngle !== null) {
                        const pos = hu.hexToPixel(hex.q, hex.r);
                        let diff = Math.abs(Math.atan2(pos.y, pos.x) - attackAngle);
                        if (diff > Math.PI) diff = 2 * Math.PI - diff;
                        safety = diff;
                    }
                    const score = safety * 10 - (adjacent ? 100 : 0);
                    if (score > bestScore) { bestScore = score; best = hex; }
                }
                return best || buildable[0];
            }, buildable[0] || null);
        },

        _lowestKillGun(scene) {
            return safe(() => {
                let best = null;
                let lowest = Infinity;
                for (const gun of scene.guns || []) {
                    if (!gun || gun.type === 'freeze' || gun.type === 'railgun') continue;
                    const kills = num(gun.killCount);
                    if (kills < lowest) { lowest = kills; best = gun; }
                }
                return best;
            }, null);
        },

        // Критическая оборона: база/коллектор повреждены или мало пушек на коллектор.
        _defenseCritical(scene) {
            return safe(() => {
                const c = C();
                const baseHex = this._hexAt({ q: 0, r: 0 });
                if (baseHex && num(baseHex.hp) < num(baseHex.maxHp)) return true;
                const collectors = scene.collectors || [];
                for (const col of collectors) if (col.hex && num(col.hex.hp) < num(col.hex.maxHp)) return true;
                if (!collectors.length) return false;
                let activeGuns = 0;
                for (const gun of scene.guns || []) {
                    const hex = gun && gun.hex && this._hexAt(gun.hex);
                    if (hex && !hex.disabled && c) activeGuns++;
                }
                return (activeGuns / collectors.length) < 2;
            }, false);
        },

        // Есть ли в текущей волне тяжёлые атакующие (газмант/штурмовик).
        _heavyWave(scene) {
            return safe(() => {
                const wave = scene.levelManager.getCurrentWaveConfig();
                const list = (wave && wave.enemies) || [];
                for (const entry of list) {
                    const id = typeof entry === 'string' ? entry : (entry && (entry.type || entry.id));
                    if (id && HEAVY_ATTACKERS.indexOf(String(id)) >= 0) return true;
                }
                return false;
            }, false);
        },

        _currentUnit() {
            const scene = this._gameScene();
            if (scene) return num(safe(() => scene.levelManager.currentLevel, 0)) || null;
            return this._targetUnit || this._menuUnit() || null;
        },

        // Ось прогрессии вне боя: выбранная в меню миссия либо первый непройденный уровень.
        _menuUnit() {
            return safe(() => {
                const scene = this._activeScene();
                if (scene && this._sceneKey(scene) === 'ModeMenuScene' && scene.selectedMissionId !== undefined) {
                    return num(scene.selectedMissionId) + 1;
                }
                const progress = readProgress();
                if (!progress) return MIN_UNIT;
                for (let i = 0; i < MAX_UNIT; i++) {
                    const entry = progress[i];
                    const status = typeof entry === 'object' ? entry && entry.status : entry;
                    if (status === 'current') return i + 1;
                }
                return MIN_UNIT;
            }, MIN_UNIT);
        },

        _now() {
            return safe(() => this._game.loop.time, Date.now()) || Date.now();
        },

        _later(fn, delay) {
            const t = setTimeout(() => {
                this._timers.delete(t);
                safe(fn, null);
            }, delay);
            this._timers.add(t);
            return t;
        },

        /** Паспорт адаптера для панели и логгера. */
        describe() {
            return {
                id: ADAPTER_ID,
                version: ADAPTER_VERSION,
                project: {
                    name: 'HEXSTORM',
                    version: String(global.GAME_VERSION || 'unknown'),
                    engine: 'phaser4'
                },
                axis: { label: 'Level', min: MIN_UNIT, max: MAX_UNIT },
                reference: true
            };
        }
    };

    const root = global.BalanceBotAdapters || (global.BalanceBotAdapters = {});
    root[ADAPTER_ID] = adapter;
    // Отдельный алиас: удобно передавать в BalanceBot одной ссылкой.
    global.HexstormBalanceAdapter = adapter;

    if (typeof module === 'object' && module.exports) module.exports = adapter;
})(typeof globalThis !== 'undefined' ? globalThis : this);
