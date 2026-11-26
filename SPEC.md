# BalanceBot — нормативная спецификация

Версия контракта: **BalanceLog v1** (`"format": "balancelog/1"`).
Документ нормативный: имена полей, типы и правила из него копируются в код дословно.

---

## 1. Назначение и границы

### Что даёт каркас

BalanceBot — переносимый каркас автоматического плейтеста и разбора баланса, состоящий из трёх сущностей:

| Сущность | Путь | Что это |
|----------|------|---------|
| Алгоритм | `ALGORITHM.md` | Движко-независимая методология: как бот принимает решения, как замеряется прогрессия |
| Навык | `skills/` | `SKILL.md` для Claude Code: пошаговое развёртывание системы в чужом проекте |
| Движок | `engine/` | `engine/core` — бот (vanilla JS, без зависимостей); `engine/dashboard` — просмотрщик (Vite + TS + React + Konva + Zustand + Tailwind) |

Каркас закрывает три задачи:

1. **Прогон** — бот сам играет в игру, повторяя одни и те же ситуации сотни раз.
2. **Замер** — каждый прогон превращается в запись `RunRecord` строгого формата.
3. **Разбор** — дашборд агрегирует записи по оси прогрессии и рисует панели.

### Ключевая идея универсальности

**Доменная модель игры не зашита в код каркаса.** Она живёт в двух местах:

- в **формате лога** `BalanceLog v1` — как данные (`metrics`, `breakdowns`, `matrices`, `choices`, `spend`);
- в **`dashboard.config.ts`** — как оформление (подписи, цвета, порядок, форматы, состав панелей).

Отсюда обязательное требование: **дашборд работает в нулевой конфигурации**. Если конфиг пуст —
ключи метрик, категорий и матриц обнаруживаются автоматически из логов (`Aggregated.discovered`),
панели строятся по дефолтному набору. Конфиг только уточняет представление; он никогда не является
условием запуска.

### Чего каркас не делает

- Не читает и не патчит внутренности игры. Всё взаимодействие — через **адаптер** (`§3`).
- Не хранит доменных словарей врагов/предметов/уровней. Ключи приходят из логов.
- Не принимает решений за дизайнера: дашборд показывает распределения, не выносит вердиктов.
- Не является частью релизной сборки. Каркас — офлайн-инструмент; игровой код не должен от него зависеть.
- Не реализует статистическую значимость, доверительные интервалы и A/B-тесты. Есть `avg`, `std`,
  `samples` — интерпретация на дизайнере.

---

## 2. BalanceLog v1

Один файл = одна сессия бота (Start → Stop). Имя файла: `<ISO-timestamp>_<mode>.json`,
где ISO-timestamp с заменой `:` и `.` на `-` (пример: `2026-08-18T12-00-00-000Z_story.json`).

### 2.1 Полный пример

```json
{
  "format": "balancelog/1",
  "session_id": "2026-08-18T12-00-00-000Z",
  "started_at": "2026-08-18T12:00:00.000Z",
  "ended_at": "2026-08-18T12:41:12.000Z",
  "project": { "name": "HEXSTORM", "version": "0.20.39", "engine": "phaser4" },
  "meta": { "mode": "story", "policy": "Primal", "seed": null, "speed": 1 },
  "events": [ { "t": 1715000000, "type": "run_started", "run": 3 } ],
  "runs": [
    {
      "run_id": "2026-08-18T12-00-00-000Z#0",
      "unit": 3,
      "unit_label": "L3",
      "outcome": "win",
      "policy": "Primal",
      "duration_ms": 145000,
      "dimensions": { "chapter": 1, "difficulty": "normal", "mode": "story" },
      "metrics": { "kills": 87, "income_total": 500 },
      "breakdowns": { "income_by_source": { "buildings": 320, "enemies": 180 } },
      "matrices": { "damage_by_wave": { "0": { "interceptor": 120, "arrow": 45 } } },
      "choices": [ { "group": "bonus", "key": "cannon", "at_ms": 12000, "cost": 0, "label": "Cannon" } ],
      "spend": [ { "group": "skill", "key": "hull", "rank": 1, "cost": 200, "label": "Hull" } ],
      "state_before": { "currency": 2992, "needed_total": 5200, "deficit": 2208 },
      "recorded_at": "2026-08-18T12:02:25.000Z"
    }
  ]
}
```

### 2.2 Поля сессии

| Имя | Тип | Обяз. | Семантика | Пример |
|-----|-----|-------|-----------|--------|
| `format` | `string` | да | Литерал `"balancelog/1"`. Отсутствие поля = legacy-лог (`§2.7`) | `"balancelog/1"` |
| `session_id` | `string` | да | Идентификатор сессии; на практике — ISO-таймстамп старта с заменой `:`/`.` на `-`. Совпадает с началом имени файла | `"2026-08-18T12-00-00-000Z"` |
| `started_at` | `string` (ISO 8601) | да | Момент старта сессии | `"2026-08-18T12:00:00.000Z"` |
| `ended_at` | `string` (ISO 8601) | нет | Момент штатного завершения. Отсутствует, если сессия оборвалась | `"2026-08-18T12:41:12.000Z"` |
| `project` | `object` | нет | Паспорт проекта. Поля `name`, `version`, `engine` — строки; произвольные добавления разрешены | `{ "name": "HEXSTORM", ... }` |
| `meta` | `object` | нет | Паспорт запуска: `mode`, `policy` (строки), `seed` (`string \| number \| null`), `speed` (`number`, множитель ускорения). Произвольные добавления разрешены | `{ "mode": "story", "speed": 5 }` |
| `events` | `SessionEvent[]` | нет (деф. `[]`) | Хронология сессии: `{ t: number, type: string, ... }`. `t` — `Date.now()` в мс. Свободные поля payload | см. ниже |
| `runs` | `RunRecord[]` | да | Записи прогонов в порядке выполнения | см. `§2.3` |

`SessionEvent`:

| Имя | Тип | Обяз. | Семантика |
|-----|-----|-------|-----------|
| `t` | `number` | да | Unix-время в мс (`Date.now()`) |
| `type` | `string` | да | Тип события: `run_started`, `run_finished`, `choice_made`, `purchase`, произвольный |
| `…` | любой | нет | Payload события; сохраняется как есть |

### 2.3 Поля прогона (`RunRecord`)

| Имя | Тип | Обяз. | Семантика | Пример |
|-----|-----|-------|-----------|--------|
| `run_id` | `string` | нет | Уникальный ключ прогона. Если не задан — генерируется как `${session_id}#${index}` | `"…#0"` |
| `unit` | `number` | **да** | **Позиция на оси прогрессии**: номер уровня / этажа / матча / волны-цели. Единственная ось X всех агрегатов. Всегда число — строковые ярлыки идут в `unit_label` | `3` |
| `unit_label` | `string` | нет | Человекочитаемая подпись единицы. По умолчанию строится из `unit` | `"L3"` |
| `outcome` | `string` | **да** | Исход прогона. Классификация success/failure задаётся конфигом (`§4`), не форматом | `"win"` |
| `policy` | `string` | нет | Имя политики (стратегии) бота, с которой сыгран прогон | `"Primal"` |
| `duration_ms` | `number` | нет | Длительность прогона в мс игрового времени (с учётом `meta.speed`) | `145000` |
| `dimensions` | `Record<string, string \| number \| boolean \| null>` | нет (деф. `{}`) | Произвольные срезы для фильтрации: глава, сложность, режим, сид | `{ "chapter": 1 }` |
| `metrics` | `Record<string, number>` | нет (деф. `{}`) | **Плоская** карта. Всё, что усредняется по `unit` | `{ "kills": 87 }` |
| `breakdowns` | `Record<string, Record<string, number>>` | нет (деф. `{}`) | **1 уровень вложенности**: имя разреза → категория → число | `{ "income_by_source": { "buildings": 320 } }` |
| `matrices` | `Record<string, Record<string, Record<string, number>>>` | нет (деф. `{}`) | **2 уровня**: имя матрицы → bucket → категория → число. Bucket — внутренняя ось прогона (волна, тик, минута, круг) | `{ "damage_by_wave": { "0": { "arrow": 45 } } }` |
| `choices` | `ChoiceEntry[]` | нет (деф. `[]`) | Что бот выбрал **внутри** прогона | см. ниже |
| `spend` | `SpendEntry[]` | нет (деф. `[]`) | Что бот купил **перед** прогоном (мета-прокачка) | см. ниже |
| `state_before` | `Record<string, number>` | нет (деф. `{}`) | Числовое состояние перед прогоном: валюта, дефицит, стоимость всего открытого | `{ "currency": 2992 }` |
| `recorded_at` | `string` (ISO) | нет | Момент записи прогона. Используется для сортировки и `runsTimeline` | `"2026-08-18T12:02:25.000Z"` |

`ChoiceEntry` — выбор внутри прогона:

| Имя | Тип | Обяз. | Семантика |
|-----|-----|-------|-----------|
| `group` | `string` | да | Класс выбора: `bonus`, `perk`, `item`, `card`, `shop` |
| `key` | `string` | да | Идентификатор выбранного варианта |
| `at_ms` | `number` | нет | Момент выбора от начала прогона, мс |
| `cost` | `number` | нет | Цена выбора во внутриигровой валюте (`0` для бесплатных) |
| `label` | `string` | нет | Подпись для UI; при отсутствии берётся `key` |

`SpendEntry` — покупка перед прогоном:

| Имя | Тип | Обяз. | Семантика |
|-----|-----|-------|-----------|
| `group` | `string` | да | Класс покупки: `skill`, `boost`, `unlock`, `equipment` |
| `key` | `string` | да | Идентификатор покупки |
| `rank` | `number` | нет | Ранг/уровень после покупки. Разные ранги одного ключа агрегируются раздельно |
| `cost` | `number` | нет | Списанная валюта |
| `label` | `string` | нет | Подпись для UI |

### 2.4 Инварианты формата

1. `unit` — **число** и **единственная** ось X. Любое строковое представление живёт в `unit_label`.
2. `metrics` — плоские числа. Ни объектов, ни массивов, ни строк.
3. `breakdowns` — ровно один уровень вложенности. Нужен второй — это `matrices`.
4. `matrices` — ровно два уровня. Ключ bucket — строка; если bucket числовой (волна), пишется как строка-число (`"0"`, `"12"`) и сортируется численно.
5. Все листья `breakdowns`/`matrices`/`metrics`/`state_before` — конечные числа. `NaN`/`Infinity` не пишутся.
6. `outcome` — строка, не булево. Классификация — забота конфига.
7. Отсутствующий блок = `{}` или `[]`, но не `null`. Загрузчик всё равно подставляет пустышку.

### 2.5 Правила совместимости

- **Неизвестные поля не теряются.** Парсер сохраняет любые дополнительные ключи как на уровне сессии,
  так и на уровне прогона и элементов `choices`/`spend`/`events`.
- **Отсутствующие блоки не ломают.** `metrics`, `breakdowns`, `matrices`, `dimensions`, `state_before` → `{}`;
  `choices`, `spend`, `events`, `runs` → `[]`.
- **Новые ключи внутри блоков** — не изменение формата. Добавление метрики `leaks` или матрицы
  `spawn_by_wave` подхватывается дашбордом автоматически через `Aggregated.discovered`.
- **Ошибка типа не роняет загрузку.** Нечисловое значение в `metrics` отбрасывается, запись остаётся.
- **Запись без `unit`** отбрасывается: без оси X она не агрегируется. Все прочие дефекты переживаемы.

### 2.6 Как ложатся типовые жанры

Одна и та же схема покрывает разные жанры — меняется только смысл, который кладут в поля.

#### Tower defense

| Поле | Содержимое |
|------|------------|
| `unit` | номер миссии/карты кампании |
| `outcome` | `win` / `defeat` |
| `metrics` | `kills`, `income_total`, `leaks`, `buildings_lost`, `base_hp_left` |
| `breakdowns` | `income_by_source` (постройки/враги), `kills_by_enemy` |
| `matrices` | `damage_by_wave` (bucket = номер волны, категория = тип врага), `spawn_by_wave` |
| `choices` | `group: "bonus"` — подобранные в бою усиления, `at_ms` = игровое время подбора |
| `spend` | `group: "skill"` (ноды дерева), `group: "boost"` (снаряжение) — куплено перед миссией |
| `state_before` | `currency`, `needed_total`, `deficit` — экономика меты перед миссией |

#### Roguelike (забег по этажам)

| Поле | Содержимое |
|------|------------|
| `unit` | номер этажа/глубина, на которой завершился забег (или достигнутый этаж как цель) |
| `outcome` | `win` / `death` / `escape` |
| `metrics` | `hp_left`, `gold`, `damage_taken`, `damage_dealt`, `rooms_cleared` |
| `breakdowns` | `damage_by_source` (кто бил игрока), `gold_by_source` |
| `matrices` | `damage_by_room` (bucket = номер комнаты, категория = источник урона) |
| `choices` | `group: "item"` / `group: "perk"` — что взял на алтарях и в сундуках |
| `spend` | `group: "unlock"` — мета-разблокировки между забегами |
| `state_before` | `meta_currency`, `unlocked_count` |

#### Match-3

| Поле | Содержимое |
|------|------------|
| `unit` | номер уровня |
| `outcome` | `win` / `out_of_moves` / `out_of_time` |
| `metrics` | `moves_left`, `score`, `boosters_used`, `cascades` |
| `breakdowns` | `score_by_combo` (тройки/четвёрки/бомбы), `blockers_cleared` |
| `matrices` | `score_by_move_bucket` (bucket = десятка ходов, категория = тип комбо) |
| `choices` | `group: "booster"` — какие бустеры применены и на каком ходу (`at_ms` или ход в `meta`) |
| `spend` | `group: "shop"` — докупленные ходы/жизни перед уровнем |
| `state_before` | `coins`, `lives` |

#### Автобаттлер

| Поле | Содержимое |
|------|------------|
| `unit` | достигнутый раунд или ранг лобби |
| `outcome` | `win` / `top4` / `lose` |
| `metrics` | `hp_left`, `gold_spent`, `max_streak`, `board_value` |
| `breakdowns` | `damage_by_unit`, `gold_by_source` (проценты/стрик/победы) |
| `matrices` | `board_value_by_round` (bucket = раунд, категория = класс юнита) |
| `choices` | `group: "shop"` — купленные юниты и предметы, `cost` = цена в золоте |
| `spend` | `group: "unlock"` — мета-прогресс, если он есть |
| `state_before` | `currency` |

#### Гонка

| Поле | Содержимое |
|------|------------|
| `unit` | номер трассы в чемпионате |
| `outcome` | `win` / `place` / `dnf` |
| `metrics` | `total_ms`, `lap_best_ms`, `crashes`, `place` |
| `breakdowns` | `time_by_sector` |
| `matrices` | `speed_by_checkpoint` (bucket = чекпоинт, категория = номер круга) |
| `choices` | `group: "setup"` — выбранные шины/аэродинамика перед стартом гонки |
| `spend` | `group: "equipment"` — апгрейды машины, купленные до заезда |
| `state_before` | `currency`, `car_rating` |

#### Idle / incremental

| Поле | Содержимое |
|------|------------|
| `unit` | номер престиж-круга или порядковый milestone |
| `outcome` | `reached` / `stalled` |
| `metrics` | `time_to_milestone_ms`, `prestige_currency`, `peak_rate` |
| `breakdowns` | `production_by_source` (генераторы) |
| `matrices` | `income_by_minute` (bucket = минута прогона, категория = источник) |
| `choices` | `group: "upgrade"` — порядок покупки апгрейдов внутри круга, `at_ms` = момент |
| `spend` | `group: "prestige"` — престиж-апгрейды перед кругом |
| `state_before` | `prestige_currency`, `multiplier` |

**Общее правило подбора:** если величина сравнивается между `unit` — это `metrics`; если она делится на
категории — `breakdowns`; если категории ещё и разложены по внутреннему времени прогона — `matrices`.

### 2.7 Legacy-логи

Лог **без** поля `format` принимается, если у записей есть `unit | level` и `outcome | result`.
Загрузчик нормализует такие записи через `adaptLegacyRun()` (`engine/dashboard/src/types/balancelog.ts`).
Точная карта переноса HEXSTORM-логов задокументирована таблицей в шапке этого файла и повторена в `§8.2`.

---

## 3. Контракт адаптера

`engine/core/balancebot-adapter.js`. Бот **никогда** не трогает внутренности игры напрямую — только через
адаптер. Адаптер пишется под конкретный проект и является единственным местом, где живёт знание об игре.

### 3.1 Сигнатуры

```js
{
  id: 'hexstorm',            // string, идентификатор адаптера
  version: '1.0.0',          // string, версия адаптера

  attach(bot),               // подписка на тик/события игры, сохранение ссылки на бота
  detach(),                  // полная отписка, возврат игры в исходное состояние

  getPhase(),                // -> 'boot' | 'menu' | 'loading' | 'run' | 'run_end' | 'unknown'
  getState(),                // -> { unit, step, resources: {}, entities: [], flags: {} }
  getActions(),              // -> [ { id, kind, cost, target, meta } ]  допустимые ходы СЕЙЧАС
  applyAction(action),       // -> boolean, выполнить ход

  navigate(intent),          // -> boolean; intent: 'start_run' | 'retry' | 'next_unit' | 'to_menu' | { unit }

  getRunReport(),            // -> { unit, unit_label, outcome, duration_ms, dimensions,
                             //      metrics, breakdowns, matrices, state_before }

  setSpeed(x),               // -> boolean, ускорение прогона (опционально)

  getPendingChoice(),        // -> { group, options: [{ key, label, meta }] } | null
  applyChoice(index),        // -> boolean

  onTick(cb), offTick(cb)    // источник тика; если не реализован — бот использует setInterval
}
```

Смысл структур:

- `getState().unit` — текущая позиция на оси прогрессии; `step` — внутренний счётчик прогона
  (волна, комната, раунд); `resources` — числовая карта ресурсов; `entities` — массив живых сущностей
  (для скоринга действий); `flags` — булевы признаки состояния.
- `getActions()[].kind` — класс действия (`build`, `upgrade`, `sell`, `repair`, `buy`, `move`).
  Политика взвешивает именно `kind` и `key`/`meta`. `cost` — цена в текущей валюте прогона,
  `target` — куда применяется (координата, слот, id сущности).
- `getRunReport()` возвращает **ровно те блоки**, что кладутся в `RunRecord`. Блоки `choices`/`spend`
  собирает сам бот (он их и делал), поэтому адаптер их не возвращает.

### 3.2 Обязательные гарантии

1. **Чистая отписка.** `detach()` снимает все подписки, таймеры и monkey-patch'и. После `detach()`
   игра ведёт себя так, как будто бота не было. Повторный `detach()` безопасен.
2. **Ни одного исключения наружу.** Любая внутренняя ошибка гасится и превращается в `false` (для
   действий) или `null` / пустую структуру (для геттеров). Упавший адаптер не должен ронять тик бота.
3. **Нулевая зависимость игры от бота.** Игровой код содержит только мягкие хуки вида
   `scene?.balanceHook?.add?.(...)` и `typeof window.BalanceBotPanel === 'function'`.
   Без каркаса они — no-op.
4. **Идемпотентность геттеров.** `getPhase()`, `getState()`, `getActions()` не меняют состояние игры.
5. **Дешевизна.** Геттеры вызываются каждый тик (по умолчанию раз в 250 мс) — тяжёлые обходы кешируются.

### 3.3 Типовые ошибки интеграции

| Ошибка | Симптом | Лечение |
|--------|---------|---------|
| `unit` возвращается строкой (`"L3"`) | Ось X пустая, все агрегаты схлопнуты в один столбец | `unit` — число; подпись в `unit_label` |
| `getPhase()` отдаёт `run` на экране загрузки | Бот шлёт действия в мёртвую сцену, тихие исключения | Фаза `loading`, пока сцена не готова |
| `applyAction()` возвращает `true` до завершения анимации | Бот дублирует постройки, тратит валюту дважды | Возвращать `false`, пока действие в процессе; убирать действие из `getActions()` |
| `detach()` не снимает подписку на сцену | После рестарта тик идёт дважды, скорость решений удваивается | Хранить ссылки на слушателей, снимать явно |
| `getRunReport()` вызван после уничтожения сцены | Отчёт из нулей, «пустые» уровни в логах | Копить данные в адаптере по ходу прогона, отчёт собирать из буфера |
| Адаптер бросает исключение | Тик бота обрывается, сессия зависает | Все методы в `try/catch`, наружу — `false`/`null` |
| Логгер обращается к игре напрямую | Каркас перестаёт быть переносимым | Логгер знает только `RunRecord`, игру — только адаптер |
| `getActions()` возвращает недопустимые ходы | Бот «стучится» в закрытые действия, тик уходит впустую | Фильтровать по реальной доступности (цена, разблокировка, зона) |

---

## 4. DashboardConfig

`engine/dashboard/src/types/config.ts`. Конфиг **необязателен**: `mergeConfig({})` даёт рабочий
`DEFAULT_CONFIG`, дашборд стартует на голых логах.

```ts
export interface DashboardConfig {
  title: string;
  axis: { label: string; min?: number; max?: number; step?: number };
  outcomes?: { success?: string[]; failure?: string[]; ignore?: string[] };
  repeat?: { mode: 'none' | 'watermark' | 'all' };
  metrics?: MetricSpec[];
  categories?: Record<string, CategorySpec>;
  groups?: Record<string, { label: string; color?: string }>;
  panels?: PanelSpec[];
  sources?: { datasets?: Record<string, string> };
}
export interface MetricSpec { key: string; label?: string; color?: string; format?: 'int' | 'float' | 'percent' | 'duration' | 'compact'; agg?: 'avg' | 'sum' | 'max' | 'min'; }
export interface CategorySpec { label?: string; order?: string[]; colors?: Record<string, string>; }
```

| Поле | Назначение | Поведение по умолчанию |
|------|-----------|------------------------|
| `title` | Заголовок приложения | `"BalanceBot"` |
| `axis.label` | Подпись оси X | `"Unit"` |
| `axis.min` / `axis.max` | Диапазон фильтра прогонов; вне диапазона запись = repeat | Границы берутся из данных |
| `axis.step` | Шаг тиков оси | `1` |
| `outcomes.success` | Значения `outcome`, считающиеся успехом | `['win','victory','success']` |
| `outcomes.failure` | Явный список провалов | Пусто = всё, что не success и не ignore |
| `outcomes.ignore` | Значения, полностью исключаемые из агрегатов | `[]` |
| `repeat.mode` | Фильтр перепрохождений: `watermark` (по ватерлинии), `none` (не фильтровать), `all` (фильтровать всё вне диапазона) | `'watermark'` |
| `metrics` | Подписи/цвета/форматы метрик | Пусто — метрики берутся из `discovered.metrics`, формат `compact` |
| `categories` | Палитры и порядок для `breakdowns` и `matrices`. Ключ = имя разреза или матрицы либо имя палитры | Пусто — цвет по детерминированному хешу ключа |
| `groups` | Подписи и цвета для `choices[].group` и `spend[].group` | Пусто — используется сам `group` |
| `panels` | Состав и порядок панелей | `successRate` + `summaryTable`, дальше авто-панели по `discovered` |
| `sources.datasets` | Именованные внешние датасеты (см. `§7`) | `{}` |

### 4.1 Типы панелей (13 штук)

Каждая панель принимает `PanelProps`:

```ts
export interface PanelProps<S = PanelSpec> { spec: S; agg: Aggregated; config: DashboardConfig; width: number; height: number; }
```

| # | `type` | Обязательные поля | Что рисует |
|---|--------|-------------------|------------|
| 1 | `successRate` | — | Гистограмма доли успехов по `unit`; число попыток подписью |
| 2 | `summaryTable` | — | Таблица: `unit`, попытки, winrate, выбранные метрики |
| 3 | `metricLine` | `metric` | Линия средней метрики по `unit`; `secondary` — вторая линия |
| 4 | `breakdownLines` | `source` | Мульти-линия по категориям одного `breakdowns[source]` |
| 5 | `matrixRows` | `source` | По строке-графику на каждый `unit`: bucket по X, категории — линии |
| 6 | `matrixHeatmap` | `source` | Тепловая карта: `unit` × bucket, цвет = сумма по категориям |
| 7 | `choiceTimeline` | `group` | Когда внутри прогона бот делает выборы данной группы (`at_ms` по X) |
| 8 | `spendTable` | — | Таблица покупок перед каждым `unit`: ключ, ранг, цена, частота |
| 9 | `economyBalance` | `have`, `need` | Две линии из `state_before`: сколько есть vs сколько нужно |
| 10 | `policyCompare` | `metric` | Сравнение политик: среднее ± std, winrate |
| 11 | `runsTimeline` | `metric` | Прогресс метрики внутри каждого цикла прохождения (%-шкала) |
| 12 | `leaderboard` | `dataset`, `valueKey` | Рейтинг по внешнему датасету (`sources.datasets`) |
| 13 | `scatter` | `dataset`, `xKey`, `yKey` | Точечная диаграмма по внешнему датасету |

Полное объединение:

```ts
export type PanelSpec =
  | { type: 'successRate'; title?: string; height?: number }
  | { type: 'summaryTable'; title?: string; columns?: string[] }
  | { type: 'metricLine'; title?: string; metric: string; secondary?: string; height?: number }
  | { type: 'breakdownLines'; title?: string; source: string; palette?: string; height?: number }
  | { type: 'matrixRows'; title?: string; source: string; palette?: string; outcome?: 'success' | 'failure' }
  | { type: 'matrixHeatmap'; title?: string; source: string; height?: number }
  | { type: 'choiceTimeline'; title?: string; group: string; height?: number }
  | { type: 'spendTable'; title?: string; groups?: string[]; height?: number }
  | { type: 'economyBalance'; title?: string; have: string; need: string; height?: number }
  | { type: 'policyCompare'; title?: string; metric: string; height?: number }
  | { type: 'runsTimeline'; title?: string; metric: string; height?: number }
  | { type: 'leaderboard'; title?: string; dataset: string; valueKey: string; labelKey?: string; height?: number }
  | { type: 'scatter'; title?: string; dataset: string; xKey: string; yKey: string; labelKey?: string; height?: number };
```

### 4.2 Примеры спеков

```ts
{ type: 'successRate', title: 'Win % по уровням', height: 260 }
{ type: 'summaryTable', columns: ['kills', 'income_total', 'duration_sec'] }
{ type: 'metricLine', metric: 'income_total', secondary: 'reward', title: 'Экономика' }
{ type: 'breakdownLines', source: 'income_by_enemy', palette: 'enemies', height: 300 }
{ type: 'matrixRows', source: 'damage_by_wave', palette: 'enemies', outcome: 'failure' }
{ type: 'matrixHeatmap', source: 'damage_by_wave', height: 340 }
{ type: 'choiceTimeline', group: 'bonus', title: 'Подобранные бонусы' }
{ type: 'spendTable', groups: ['skill', 'boost'], height: 420 }
{ type: 'economyBalance', have: 'currency', need: 'needed_total' }
{ type: 'policyCompare', metric: 'kills' }
{ type: 'runsTimeline', metric: 'reward' }
{ type: 'leaderboard', dataset: 'danger', valueKey: 'danger', labelKey: 'enemy' }
{ type: 'scatter', dataset: 'danger', xKey: 'measured', yKey: 'designed', labelKey: 'enemy' }
```

### 4.3 Правила панелей

- Каждая панель — **именованный** экспорт `<Name>Panel`, default-экспорта нет.
- Панель рендерит свой `Stage` сама.
- На пустых данных панель рисует `ChartFrame` с текстом `"No data"`. Она **не возвращает `null`** и не падает.
- `PanelRenderer.tsx` — реестр `type -> компонент`; неизвестный `type` рисует плашку с текстом ошибки.

---

## 5. Aggregated

`engine/dashboard/src/utils/aggregate.ts`.

```ts
export interface MetricStat { avg: number; sum: number; min: number; max: number; std: number; samples: number; }
export interface AggregatedEntry { group: string; key: string; label: string; count: number; cost: number; rank?: number; avgAtMs?: number; }
export interface AggregatedUnit {
  unit: number; label: string;
  attempts: number; successes: number; failures: number; successRate: number;
  metrics: Record<string, MetricStat>;
  breakdowns: Record<string, Record<string, number>>;
  matrices: Record<string, Record<string, Record<string, number>>>;
  matricesByOutcome: { success: Record<string, Record<string, Record<string, number>>>; failure: Record<string, Record<string, Record<string, number>>> };
  stateBefore: Record<string, MetricStat>;
  choices: AggregatedEntry[];
  spend: AggregatedEntry[];
  samples: number;
}
export interface PolicyStat { policy: string; count: number; avg: number; std: number; successRate: number; }
export interface RunPoint { progressPercent: number; value: number; unit: number; recordedAt: string; }
export interface Aggregated {
  byUnit: Map<number, AggregatedUnit>;
  units: number[];
  range: { min: number; max: number };
  runsTimeline: RunPoint[][];
  policyStats: PolicyStat[];
  rawRuns: RunRecord[];
  sessions: SessionFile[];
  discovered: { metrics: string[]; breakdowns: string[]; matrices: string[]; choiceGroups: string[]; spendGroups: string[]; stateKeys: string[]; categories: Record<string, string[]>; policies: string[]; outcomes: string[] };
}
export interface AggregateOptions { unitFrom: number; unitTo: number; includeRepeats: boolean; policies?: string[] | null; dimensions?: Record<string, string | number> | null; }
export function aggregateSessions(sessions: SessionFile[], opts: AggregateOptions, config: DashboardConfig): Aggregated;
```

`discovered` — то, что делает нулевую конфигурацию рабочей: список найденных ключей метрик, разрезов,
матриц, групп выборов и покупок, ключей `state_before`, а также `categories` — карта
`имя разреза/матрицы → список встреченных категорий` (для построения палитр и легенд).

### 5.1 Правило `markRepeats()`

Обобщение `markFarm` из статистики HEXSTORM. Записи проходят по хронологии (`recorded_at`), и для каждой
решается, считать ли её перепрохождением (repeat):

1. Прогон с `unit` вне `[unitFrom, unitTo]` — **repeat**.
2. Успешный прогон на `unit <= watermark` (эта высота уже была взята в текущем цикле) — **repeat**.
3. Успешный прогон на `unit > watermark` — не repeat, `watermark = unit`.
4. **Падение `unit` ниже предыдущего сбрасывает watermark** (`watermark = unitFrom - 1`): бот начал новый
   цикл прохождения, и записи нового цикла — полноценные попытки, а не фарм.
5. **Провалы никогда не помечаются repeat.** Поражение — всегда валидная попытка.
6. При `includeRepeats = true` фильтр выключен целиком: `markRepeats` возвращает массив `false`.

`repeat.mode` из конфига управляет строгостью: `'watermark'` — правила 1-5 (по умолчанию);
`'none'` — фильтр отключён, эквивалент `includeRepeats = true`; `'all'` — repeat только по правилу 1
(вне диапазона), внутри диапазона считаются все прогоны.

### 5.2 Правило подсчёта попыток

**`attempts` / `successes` / `failures` считаются ДО применения фильтра repeat.** Остальные накопители
(`metrics`, `breakdowns`, `matrices`, `stateBefore`, `choices`, `spend`) — после.

Причина: в режиме перепрохождения одного `unit` (замер winrate) *все* записи, кроме первой победы, —
формально repeat. Если считать winrate после фильтра, он всегда вырождается в 100 %. Разделение
накопителей даёт корректный winrate и при этом не засоряет средние значениями фарм-прогонов.

`successRate = attempts ? successes / attempts * 100 : 0`.

Классификация исхода:

```
outcome ∈ config.outcomes.ignore  -> запись отбрасывается целиком
outcome ∈ config.outcomes.success -> success
outcome ∈ config.outcomes.failure -> failure
иначе                             -> failure
```

---

## 6. Примитивы графиков

`engine/dashboard/src/components/charts/`. Props приведены дословно.

### ChartFrame

```ts
props { x: number; y: number; width: number; height: number; title: string; subtitle?: string; bg?: string } + children
```
`react-konva` `Group`: фон со скруглением, заголовок, подзаголовок, дети рисуются поверх.

### ChartAxes

```ts
props {
  x: number; y: number; width: number; height: number;
  xTicks: Tick[]; yTicks: Tick[];
  xMin: number; xMax: number; yMin: number; yMax: number;
  xLabel?: string; yLabel?: string;
  color?: string; gridColor?: string;
}
type Tick = { value: number; label: string };
```
Экспортирует помощники: `makeLinearTicks(min, max, count?)`, `makeIntegerTicks(min, max)`.

### HoverTracker

```ts
props { width: number; height: number; points: HoverPoint[]; maxDistance?: number } + children
type HoverPoint = { x: number; y: number; radius?: number; label: ReactNode; yBand?: { top: number; bottom: number } };
```
DOM-обёртка над `Stage`: ловит движение мыши, ищет ближайшую точку (с учётом `radius`/`yBand`),
рисует маркер и тултип поверх канваса.

### Palette

`engine/dashboard/src/utils/palette.ts`:

```ts
colorFor(category: string, paletteName: string | undefined, config: DashboardConfig): string
PROJECT_COLORS: Record<string, string>
formatValue(value: number, format?: MetricSpec['format']): string
```

`colorFor` разрешает цвет в порядке: `config.categories[paletteName].colors[category]` →
`config.categories[category]?.colors` → детерминированный хеш-фолбэк (одинаковый цвет для одного ключа
между запусками). Дефолтная палитра нейтральная, не брендовая.

---

## 7. Dev-сервер

`engine/dashboard/vite.config.ts`, порт **5180**.

Пути берутся из `engine/dashboard/balancebot.paths.json` (относительно корня дашборда):

```json
{
  "logsDir": "../../logs",
  "datasets": { "example": "../../examples/hexstorm/sample-dataset.json" }
}
```

### 7.1 Эндпоинты

| Метод | URL | Ответ |
|-------|-----|-------|
| `GET` | `/api/logs` | JSON-массив имён `*.json` в `logsDir` (отсортирован) |
| `GET` | `/api/log?file=<name>` | Содержимое одного лога |
| `DELETE` | `/api/log?file=<name>` | Удаление лога, `204` |
| `POST` | `/api/ingest` | Приём лога из браузерной игры (транспорт `'http'`); тело — `SessionFile`, записывается в `logsDir` |
| `GET` | `/api/datasets` | Массив имён датасетов из `paths.json` |
| `GET` | `/api/dataset?name=<key>` | Содержимое датасета по ключу |

### 7.2 Безопасность путей (обязательна)

Для любого параметра, попадающего в путь:

1. `path.basename(name)` — срезает директории и `..`.
2. Проверка регуляркой `^[a-z0-9_.\-]+\.json$` (регистронезависимо) — иначе `404`.
3. `path.join(dir, name)` и проверка `resolved.startsWith(dir + path.sep)` — иначе `400`.

Для `/api/ingest` имя файла **генерируется сервером** из `session_id` + `meta.mode` и проходит те же три
проверки; имя из тела запроса не используется. Для `/api/dataset` путь берётся только по **ключу** из
`paths.json` — произвольные пути из запроса не принимаются.

---

## 8. Версионирование контракта

### 8.1 Правила расширения

Изменения, **не ломающие** логи (мажорная версия остаётся `balancelog/1`):

- Добавление новых ключей внутрь `metrics`, `breakdowns`, `matrices`, `dimensions`, `state_before`.
- Добавление новых значений `outcome` (при синхронном обновлении `config.outcomes`).
- Добавление новых `group` в `choices` / `spend`.
- Добавление новых типов событий в `events`.
- Добавление новых необязательных полей в объекты (все `additionalProperties: true`).
- Добавление новых типов панелей в `PanelSpec` (объединение расширяемо).

Изменения, **ломающие** формат (требуют `balancelog/2` и ветки в загрузчике):

- Смена типа `unit` (например, на строку) или появление второй оси прогрессии.
- Переход `outcome` в булево или в объект.
- Появление третьего уровня вложенности в `breakdowns` или четвёртого в `matrices`.
- Нечисловые листья в `metrics` / `matrices` / `state_before`.
- Переименование любого поля из таблиц `§2.2` и `§2.3`.

Порядок мажорного апгрейда: новая константа `"balancelog/2"` → ветка в `normalizeSession()` →
`adaptV1Run()` рядом с `adaptLegacyRun()` → обновление `schema/balancelog.schema.json` (новый файл, старый
остаётся) → обновление `SPEC.md`. Старые логи продолжают читаться всегда: удаление ветки нормализации
запрещено.

### 8.2 Карта legacy-маппинга (HEXSTORM AutoBot → BalanceLog v1)

| Legacy (`levels[]`) | BalanceLog v1 |
|---------------------|---------------|
| `level` | `unit` (+ `unit_label = "L<level>"`) |
| `result` (`victory`/`defeat`) | `outcome` |
| `strategy` | `policy` (и `meta.policy` из `meta.strategy`) |
| `session_time_ms` | `duration_ms`, `metrics.duration_sec` |
| `enemies_killed` | `metrics.kills` |
| `tears.from_buildings` | `metrics.income_from_buildings`, `breakdowns.income_by_source.buildings` |
| `tears.from_enemies` | `metrics.income_from_enemies`, `breakdowns.income_by_source.enemies` |
| `tears.total` | `metrics.income_total` |
| `tears.from_enemies_by_type` | `breakdowns.income_by_enemy` |
| `rewarded_tears` | `metrics.reward` |
| `damage_by_wave` | `matrices.damage_by_wave` |
| `depot_bonuses[] {type, gameTimeMs}` | `choices[] { group:'bonus', key:type, at_ms:gameTimeMs }` |
| `upgrades_purchased_before_level` (массив или `{purchases,total_spent}`) | `spend[] { group:'skill', key:upgrade\|key\|name, rank:newLevel\|new_level, cost }` + `metrics.spend_skill_total` |
| `boosts_purchased_before_level.{purchases,total_spent}` | `spend[] { group:'boost', key, cost }` + `metrics.spend_boost_total` |
| `meta_phase_snapshot.meta_currency` | `state_before.currency` |
| `meta_phase_snapshot.*` (остальные) | `state_before.*` одноимённо |
| `meta_upgrades.upgrades` | `breakdowns.meta_upgrades` |
| `challenge_id` / `isChallenge` | `dimensions.challenge_id` / `dimensions.mode = 'challenge'` |
| `wave_reached` | `metrics.wave_reached`; при отсутствии `level` — фолбэк для `unit` |
| `recorded_at` | `recorded_at` |
| `levels[]` | `runs[]` |
| `meta.mode`, `meta.strategy` | `meta.mode`, `meta.policy` |

---

## 9. Стиль

- Документация и `SKILL.md` — на русском.
- Комментарии в коде — короткие, на русском: шапка файла до 10 строк, метод 1-3 строки.
- Без эмодзи.
- Ядро бота: vanilla ES6+, IIFE, публикация в `globalThis`/`window`, без сборщика и зависимостей.
- Дашборд: TypeScript strict.
- Дефолтная палитра нейтральная, не брендовая.
