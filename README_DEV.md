# BalanceBot

Каркас автоматического плейтеста и разбора баланса: бот сам играет в игру, каждый прогон пишется в лог
строгого формата, дашборд агрегирует логи по оси прогрессии и рисует панели.

Нормативный документ — [`SPEC.md`](SPEC.md). Все имена полей и сигнатуры берутся оттуда дословно.
Этот файл — вход: что это, где лежит, как запустить за десять минут.

---

## 1. Что это

BalanceBot закрывает три задачи и не берётся за четвёртую.

| Задача | Кто делает | Результат |
|--------|-----------|-----------|
| **Прогон** | ядро бота + адаптер под игру | игра проходится сама сотни раз подряд |
| **Замер** | адаптер + логгер | каждый прогон = запись `RunRecord` в файле `BalanceLog v1` |
| **Разбор** | дашборд | агрегаты по оси прогрессии, 13 типов панелей |
| Вывод «баланс плохой» | дизайнер | каркас показывает распределения, вердиктов не выносит |

### Почему это работает в любой игре

Доменная модель игры **не зашита в код каркаса**. Она живёт в двух местах:

- в **данных** — формат `BalanceLog v1` хранит `metrics`, `breakdowns`, `matrices`, `choices`, `spend`
  как произвольные карты ключ-значение; каркас не знает, что такое «Перехватчик» или «Волна 12»;
- в **оформлении** — `dashboard.config.ts` задаёт подписи, цвета, порядок и состав панелей.

Отсюда главное свойство: **дашборд работает в нулевой конфигурации**. Пустой конфиг — не ошибка:
ключи метрик, разрезов, матриц и групп выборов обнаруживаются автоматически из логов
(`Aggregated.discovered`), панели достраиваются функцией `buildAutoPanels()`. Конфиг только уточняет
представление и никогда не является условием запуска.

Жанр меняет не код, а смысл, который кладут в поля. `unit` — это номер миссии в tower defense,
этаж в roguelike, раунд в автобаттлере, трасса в чемпионате, престиж-круг в idle
(таблицы соответствий — `SPEC.md` §2.6).

### Что каркас даёт на выходе

- Осмысленный winrate по каждой позиции прогрессии, отфильтрованный от фарм-перепрохождений.
- Средние, разброс и число проб для любой метрики — без ручного сведения таблиц.
- Разрезы «кто нанёс урон», «откуда пришёл доход», «что бот выбрал и когда».
- Матрицы «внутренняя ось прогона × категория» — то, что показывает, где именно ломается прогон.
- Сравнение стратегий бота между собой на одних и тех же данных.

---

## 2. Три сущности каркаса

| Сущность | Путь | Одной фразой |
|----------|------|--------------|
| **Алгоритм** | [`ALGORITHM.md`](ALGORITHM.md) | Движко-независимая методология: как бот принимает решения, как замеряется прогрессия, как читаются результаты |
| **Навык** | [`skills/`](skills/) | Восемь `SKILL.md` для Claude Code: пошаговое развёртывание системы в чужом проекте |
| **Движок** | [`engine/`](engine/) | Код: `engine/core` — бот (vanilla JS, без зависимостей), `engine/dashboard` — просмотрщик (Vite + TS + React + Konva + Zustand + Tailwind) |

Рядом с ними — два служебных документа: [`SPEC.md`](SPEC.md) (нормативный контракт формата, адаптера и
панелей — источник истины) и [`INTEGRATION.md`](INTEGRATION.md) (пошаговый гайд интеграции, подробнее
быстрого старта).

---

## 3. Дерево каталога

```
_utils/BalanceBot/
├── README.md                        вход: что это, быстрый старт, маршрутизация (этот файл)
├── SPEC.md                          нормативный контракт: BalanceLog v1, адаптер, конфиг, агрегация
├── ALGORITHM.md                     методология: цикл решений бота, политики, замер прогрессии
├── INTEGRATION.md                   пошаговая интеграция в новый проект + чеклист приёмки
├── install.mjs                      установщик каркаса в чужой проект (скиллы, движок, блок в CLAUDE.md)
├── Statistics.bat                   запуск дашборда одним кликом (Windows, порт 5180)
│
├── schema/
│   └── balancelog.schema.json       JSON Schema формата BalanceLog v1 (валидация логов извне)
│
├── skills/                          навыки Claude Code; install.mjs кладёт их в .claude/skills/
│   ├── balancebot-router/SKILL.md            выбор маршрута: какая задача — какой скилл
│   ├── balancebot-project-audit/SKILL.md     разбор чужого проекта перед интеграцией
│   ├── balancebot-agent-adapter/SKILL.md     написание и расширение адаптера
│   ├── balancebot-telemetry-schema/SKILL.md  проектирование телеметрии: что в metrics, что в matrices
│   ├── balancebot-dashboard-setup/SKILL.md   подъём дашборда, paths.json, первый конфиг
│   ├── balancebot-panels-authoring/SKILL.md  добавление и правка панелей
│   ├── balancebot-isolation-safety/SKILL.md  изоляция инструмента от релизной сборки
│   └── balancebot-balance-analysis/SKILL.md  чтение данных и выводы о балансе
│
├── engine/
│   ├── core/                        ядро бота: vanilla ES6, IIFE, без сборщика и зависимостей
│   │   ├── balancebot-adapter.js            class BalanceAdapter (безопасные дефолты) + validateAdapter()
│   │   ├── balancebot-policy.js             class BalancePolicy: веса kind/key/group, scoreAction, pickChoice
│   │   ├── balancebot-logger.js             class BalanceLogger: сессия и транспорты fs/http/download/memory
│   │   ├── balancebot-core.js               class BalanceBot: машина фаз, тик, цикл решений, авто-рестарт
│   │   ├── balancebot-panel.js              DOM-панель управления: Start/Stop, режим, политика, скорость
│   │   └── balancebot-config.example.js     образец конфигурации запуска (канон имён опций)
│   │
│   └── dashboard/                   просмотрщик логов, Vite + TS strict + React + Konva
│       ├── package.json                     react, react-konva, konva, zustand, tailwind, vite
│       ├── vite.config.ts                   dev-сервер 5180 + /api/logs, /api/log, /api/ingest, /api/dataset
│       ├── balancebot.paths.json            откуда читать логи и датасеты (пути от корня дашборда)
│       ├── run.bat                          подъём дашборда из его собственного каталога
│       ├── index.html · tsconfig.json · tailwind.config.js · postcss.config.js · .gitignore
│       └── src/
│           ├── main.tsx                     точка входа React
│           ├── App.tsx                      раскладка: сайдбар + сетка панелей
│           ├── config/
│           │   ├── dashboard.config.ts      конфиг проекта: подписи, палитры, состав панелей (необязателен)
│           │   └── index.ts                 слияние с DEFAULT_CONFIG, resolvePanels(), USER_PANELS_DEFINED
│           ├── types/
│           │   ├── balancelog.ts            типы BalanceLog v1 + normalizeSession() + adaptLegacyRun()
│           │   └── config.ts                DashboardConfig, PanelSpec, mergeConfig(), buildAutoPanels()
│           ├── utils/
│           │   ├── aggregate.ts             aggregateSessions(), markRepeats(), Aggregated.discovered
│           │   ├── autoPanels.ts            состав панелей по discovered для нулевой конфигурации
│           │   ├── palette.ts               colorFor(), PROJECT_COLORS
│           │   └── format.ts                formatValue() и подписи чисел
│           ├── store/                       zustand: загруженные сессии, фильтры, диапазон unit
│           ├── components/
│           │   ├── Sidebar.tsx              выбор логов, диапазон, фильтры политик и dimensions
│           │   ├── PanelRenderer.tsx        реестр type -> компонент панели
│           │   ├── charts/                  примитивы графиков (react-konva)
│           │   │   ├── ChartFrame.tsx       рамка: фон, заголовок, подзаголовок
│           │   │   ├── ChartAxes.tsx        оси, сетка, makeLinearTicks/makeIntegerTicks
│           │   │   ├── HoverTracker.tsx     DOM-обёртка над Stage: ближайшая точка и тултип
│           │   │   ├── ChartLegend.tsx      легенда категорий
│           │   │   ├── EmptyState.tsx       единый вид "No data" для панелей без данных
│           │   │   ├── chartMath.ts         шкалы, тики, раскладка серий
│           │   │   ├── chartTheme.ts        нейтральная тема графиков
│           │   │   └── usePanelScale.ts     подгонка Stage под размер панели
│           │   └── panels/                  13 панелей, именованный экспорт <Name>Panel
│           │       ├── panelUtils.tsx              общие хелперы панелей и PanelProps
│           │       ├── SuccessRatePanel.tsx        доля успехов по unit
│           │       ├── SummaryTablePanel.tsx       таблица: unit, попытки, winrate, метрики
│           │       ├── MetricLinePanel.tsx         линия средней метрики (+ вторая линия)
│           │       ├── BreakdownLinesPanel.tsx     мульти-линия по категориям разреза
│           │       ├── MatrixRowsPanel.tsx         график на каждый unit: bucket × категории
│           │       ├── MatrixHeatmapPanel.tsx      тепловая карта unit × bucket
│           │       ├── ChoiceTimelinePanel.tsx     когда внутри прогона делаются выборы
│           │       ├── SpendTablePanel.tsx         покупки перед прогоном: ключ, ранг, цена, частота
│           │       ├── EconomyBalancePanel.tsx     есть vs нужно из state_before
│           │       ├── PolicyComparePanel.tsx      сравнение политик: среднее ± std, winrate
│           │       ├── RunsTimelinePanel.tsx       прогресс метрики внутри цикла прохождения
│           │       ├── LeaderboardPanel.tsx        рейтинг по внешнему датасету
│           │       └── ScatterPanel.tsx            точечная диаграмма по внешнему датасету
│           └── styles/tailwind.css          базовые стили
│
├── examples/
│   └── hexstorm/                    пример на живом проекте
│       └── adapter.hexstorm.js              адаптер tower defense на Phaser: образец для своего проекта
│
└── logs/                            каталог логов по умолчанию (BalanceLog v1, один файл = одна сессия)
```

Каталог `logs/` может быть пустым: он наполняется первым же запуском бота.
Состав `src/components/panels/` задан `SPEC.md` §4.1 — тринадцать типов панелей, по файлу на тип.

---

## 4. Быстрый старт за 10 минут

Ниже — минимальный сквозной путь: подключить ядро, написать минимальный адаптер, получить первый лог,
поднять дашборд, увидеть первый график. Подробный разбор каждого шага с критериями приёмки —
в [`INTEGRATION.md`](INTEGRATION.md).

### Шаг 0. Разложить каркас в проекте (1 минута)

```bash
node _utils/BalanceBot/install.mjs D:/Games/MyGame
```

Установщик кладёт скиллы в `.claude/skills/`, движок и документы в `_balancebot/`, создаёт
`_balancebot/logs/`, пишет `balancebot.paths.json` и дописывает блок-протокол в `CLAUDE.md` проекта.
Идемпотентен: повторный запуск обновляет файлы и не дублирует блок. Проверить, ничего не записывая:
`node install.mjs <путь> --dry-run`.

### Шаг 1. Подключить ядро (1 минута)

Пять файлов ядра плюс свой адаптер — тегами в `index.html`, **после** загрузки самой игры
и только в отладочной сборке:

```html
<script src="_balancebot/core/balancebot-logger.js"></script>
<script src="_balancebot/core/balancebot-policy.js"></script>
<script src="_balancebot/core/balancebot-adapter.js"></script>
<script src="_balancebot/core/balancebot-core.js"></script>
<script src="_balancebot/core/balancebot-panel.js"></script>
<script src="_balancebot/adapter.mygame.js"></script>
```

Ядро — vanilla ES6 без сборщика: подключается тегами в любом браузерном движке. Игровой код на этом
шаге не меняется вообще.

### Шаг 2. Минимальный адаптер (4 минуты)

Файл `_balancebot/adapter.mygame.js`. Это единственное место, где живёт знание об игре.
Наследуемся от `BalanceAdapter`: базовый класс даёт безопасные дефолты для всего контракта, поэтому
переопределяется только то, что игра действительно умеет. Минимальный адаптер умеет три вещи —
назвать фазу, запустить прогон, отчитаться о нём. Действия (`getActions`) остаются пустыми: бот
просто гоняет уровни и замеряет исход.

```js
// Минимальный адаптер BalanceBot: фазы, запуск прогона, отчёт. Ходов пока нет.
(function () {
    const G = () => window.game || null;           // корень игры: сцена, стейт, что угодно

    class MyGameAdapter extends BalanceAdapter {
        constructor() { super({ id: 'mygame', version: '1.0.0' }); }

        // Фаза решает, что боту делать: ждать, играть или закрывать прогон.
        getPhase() {
            const g = G();
            if (!g) return 'boot';
            if (g.isLoading) return 'loading';
            if (g.runOver) return 'run_end';
            if (g.runActive) return 'run';
            return 'menu';
        }

        getState() {
            const g = G();
            if (!g) return BalanceAdapter.emptyState();
            return {
                unit: g.level | 0,
                step: g.wave | 0,
                resources: { gold: g.gold | 0 },
                entities: [],
                flags: { paused: !!g.paused },
            };
        }

        // Навигация — единственный способ бота стартовать и перезапускать прогон.
        navigate(intent) {
            const g = G();
            if (!g) return false;
            if (intent === 'start_run' || intent === 'retry') return !!g.startLevel(g.level | 0);
            if (intent === 'next_unit') return !!g.startLevel((g.level | 0) + 1);
            if (intent === 'to_menu') return !!g.toMenu();
            if (intent && typeof intent === 'object' && intent.unit != null) return !!g.startLevel(intent.unit | 0);
            return false;
        }

        // Отчёт = ровно те блоки, что уйдут в RunRecord. unit обязан быть числом.
        getRunReport() {
            const g = G();
            if (!g) return null;
            return {
                unit: g.level | 0,
                unit_label: 'L' + (g.level | 0),
                outcome: g.won ? 'win' : 'defeat',
                duration_ms: g.runTimeMs | 0,
                dimensions: { mode: 'story' },
                metrics: { kills: g.kills | 0, gold: g.gold | 0 },
            };
        }
    }

    window.BalanceBotAdapter = new MyGameAdapter();
})();
```

Проверить адаптер до запуска бота: `validateAdapter(window.BalanceBotAdapter)` вернёт
`{ ok, missing, warnings }` — список недостающих обязательных методов и предупреждения по
опциональным.

Три вещи, на которых спотыкаются чаще всего: `unit` — **число** (подпись идёт в `unit_label`);
`getPhase()` возвращает `loading`, пока сцена не готова (иначе бот стучится в мёртвую сцену);
ни один метод не выбрасывает исключение наружу — только `false` или `null`.

### Шаг 3. Первый лог (2 минуты)

Запустить игру, нажать **Start** на панели бота (она сама появляется поверх игры). Панель показывает
фазу, номер прогона и текущую политику. После трёх-четырёх прогонов нажать **Stop**.

Полный список опций запуска — в `engine/core/balancebot-config.example.js`. Типовой запуск без панели,
из консоли:

```js
window.balanceBot = new BalanceBot({
    adapter: window.BalanceBotAdapter,
    logger: new BalanceLogger({
        transport: 'fs',
        dir: '_balancebot/logs',
        project: { name: 'MyGame', version: '1.0.0', engine: 'phaser4' },
    }),
    mode: 'sequence',      // 'sequence' — по возрастанию unit, 'repeat' — один unit, 'single' — один прогон
    policy: 'Default',
    unitFrom: 1,
    unitTo: 10,
    speed: 1,
});
window.balanceBot.start();
```

Транспорт лога выбирается по среде: `fs` — NW.js / Electron / Node (`require('fs')`), `http` — браузер
(POST на `/api/ingest` дашборда), `download` — браузер без dev-сервера (файл падает в «Загрузки»).
Значение `'auto'` берёт первый доступный. Недоступный транспорт не роняет бота: логгер молча
становится no-op.

Приёмка шага: в `_balancebot/logs/` лежит файл `2026-08-18T12-00-00-000Z_sequence.json` с `"format":
"balancelog/1"` и непустым массивом `runs`, у каждой записи есть числовой `unit` и строковый `outcome`.

### Шаг 4. Дашборд (1 минута)

```
_balancebot/dashboard>  npm install
_balancebot/dashboard>  npm run dev
```

Или двойной клик по `Statistics.bat` в корне каркаса (`run.bat` в каталоге дашборда делает то же
самое): зависимости ставятся сами, браузер открывается на http://localhost:5180/.

### Шаг 5. Первый график (1 минута)

В сайдбаре выбрать свой лог. Конфиг на этом этапе не нужен вообще: дашборд сам находит ключи и строит
панели. Сразу видно `successRate` (доля побед по уровням), `summaryTable` и по одной линии на каждую
найденную метрику — то есть `kills` и `gold` из шага 2.

Когда картина сложится, оформление доводится в `dashboard/src/config/dashboard.config.ts`:

```ts
import type { DashboardConfig } from '@/types/config';

export const dashboardConfig: Partial<DashboardConfig> = {
    title: 'MyGame — баланс кампании',
    axis: { label: 'Уровень', min: 1, max: 30, step: 1 },
    outcomes: { success: ['win'], failure: ['defeat'], ignore: ['aborted'] },
    metrics: [
        { key: 'kills', label: 'Убийства', format: 'int' },
        { key: 'gold', label: 'Золото', format: 'compact' },
    ],
    panels: [
        { type: 'successRate', title: 'Win % по уровням', height: 260 },
        { type: 'summaryTable', columns: ['kills', 'gold'] },
        { type: 'metricLine', metric: 'gold', secondary: 'kills', title: 'Экономика' },
    ],
};

export default dashboardConfig;
```

Как только `panels` задан явно, авто-панели отключаются и состав определяется конфигом целиком.

---

## 5. Как использовать с Claude Code

`install.mjs` кладёт восемь скиллов в `.claude/skills/` целевого проекта и дописывает в его `CLAUDE.md`
протокол: перед правкой бота или дашборда читается соответствующий `SKILL.md`.

Первая фраза после установки:

```
Разверни BalanceBot в этом проекте. Начни со скилла balancebot-router.
```

Дальше — по таблице маршрутизации.

| Задача | Skill | Типичная формулировка |
|--------|-------|----------------------|
| Не знаю, с чего начать; задача задевает несколько частей | `balancebot-router` | «Разверни BalanceBot», «куда смотреть» |
| Разобрать чужой проект перед интеграцией: движок, точки входа, ось прогрессии | `balancebot-project-audit` | «Разбери проект и предложи ось unit» |
| Написать адаптер с нуля; добавить действия, выборы, отчёт | `balancebot-agent-adapter` | «Научи бота строить башни», «бот не видит конца прогона» |
| Решить, что писать в `metrics`, что в `breakdowns`, что в `matrices` | `balancebot-telemetry-schema` | «Хочу видеть урон по волнам», «добавь метрику» |
| Поднять дашборд, настроить `balancebot.paths.json`, написать первый конфиг | `balancebot-dashboard-setup` | «Дашборд пустой», «подключи логи» |
| Добавить новый тип панели или переписать существующую | `balancebot-panels-authoring` | «Нужна панель распределения времени» |
| Убедиться, что инструмент не попадёт в релиз и не сломает игру | `balancebot-isolation-safety` | «Проверь, что бот не едет в сборку» |
| Прочитать собранные данные и сделать вывод о балансе | `balancebot-balance-analysis` | «Где пик сложности», «почему уровень 14 проваливается» |

Правило простое: **сначала скилл, потом правка**. Кросс-модульная задача — несколько скиллов подряд,
в порядке от аудита к панелям.

---

## 6. Матрица применимости

Строки — движок и среда исполнения, столбцы — способ доставки логов до дашборда.
`+` работает как есть, `+/-` работает после доработки, `-` неприменимо.

| Движок / среда | `fs` | `http` ingest | `download` | Ядро бота | Что нужно доделать |
|----------------|:----:|:-------------:|:----------:|-----------|--------------------|
| Phaser 3/4, браузер | - | + | + | работает тегами `<script>` | ничего |
| Phaser 3/4 в NW.js / Electron | + | + | + | работает тегами `<script>` | ничего; `fs` — предпочтительный транспорт |
| PixiJS / три.js / собственный JS-движок | - | + | + | работает тегами `<script>` | ничего |
| Собственный JS-движок в Electron / Tauri | + | + | + | работает тегами `<script>` | для Tauri — `fs` через его API вместо `require('fs')` |
| Node-headless (симуляция боя без рендера) | + | + | - | `require()` модулей ядра | панель управления не нужна: запуск скриптом, `onTick` от собственного цикла |
| Unity WebGL | - | + | + | живёт в JS-обёртке страницы | мост C# ↔ JS: `SendMessage` внутрь, `[DllImport("__Internal")]` наружу; адаптер вызывает мост |
| Godot 4, web-экспорт | - | + | + | живёт в JS-обёртке страницы | мост через `JavaScriptBridge.eval` / `create_callback`; адаптер вызывает мост |
| Unity / Godot / Unreal, нативный десктоп | + | + | - | не запускается | порт цикла бота на C#/GDScript либо запись `BalanceLog v1` прямо из игры |
| Мобильная сборка, консоль | - | + | - | зависит от среды | `http`-ingest на dev-машину в одной сети либо ручной перенос файлов в `logs/` |

Три уточнения к матрице.

1. **Дашборд движко-независим полностью.** Его единственный вход — файл `BalanceLog v1`. Любая игра на
   любом языке, умеющая записать такой JSON, получает всю аналитику без единой правки дашборда.
   Ядро бота — удобство, а не обязательство.
2. **`fs` требует Node-совместимого `require`.** В чистом браузере его нет: там `http` (если поднят
   dev-сервер дашборда) или `download` (если не поднят).
3. **`http`-ingest требует запущенного дашборда** на `http://localhost:5180`. Имя файла генерирует
   сервер из `session_id` и `meta.mode`; имя из тела запроса игнорируется (`SPEC.md` §7.2).

---

## 7. Ограничения и не-цели

- **Не патчит игру.** Всё взаимодействие идёт через адаптер. Игровой код содержит только мягкие хуки
  вида `window.balanceBot?.hook?.(...)`, которые без каркаса — no-op.
- **Не хранит доменных словарей.** Ни списков врагов, ни таблиц предметов, ни конфигов уровней.
  Все ключи приезжают из логов; `discovered` строит по ним палитры и легенды.
- **Не выносит вердиктов.** Дашборд показывает распределения. Утверждение «уровень 14 слишком сложный»
  делает дизайнер, а не панель.
- **Не даёт статистической значимости.** Есть `avg`, `std`, `min`, `max`, `samples`. Доверительных
  интервалов, p-value и A/B-тестов нет — интерпретация на человеке.
- **Не заменяет живой плейтест.** Бот измеряет проходимость и экономику, а не удовольствие,
  читаемость и темп. Ошибка «бот проходит, человек нет» — нормальный результат, а не баг каркаса.
- **Не входит в релизную сборку.** Каркас — офлайн-инструмент. Если релиз перестал собираться без
  `_balancebot/`, изоляция нарушена: см. скилл `balancebot-isolation-safety`.
- **Не гарантирует человекоподобия.** Политика — взвешенный жадный выбор, а не обучение. Бот
  воспроизводит стратегию, которую ему задали, и делает это ровно, чего живой игрок не делает.
- **Одна ось прогрессии.** `unit` — число и единственная ось X. Двумерные прогрессии («глава × режим»)
  раскладываются в `dimensions` и фильтруются, но не рисуются двумя осями сразу.
