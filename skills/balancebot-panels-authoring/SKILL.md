---
name: balancebot-panels-authoring
description: Работа с панелями дашборда BalanceBot — подбор типа панели под вопрос баланса, настройка спека существующей панели, добавление НОВОГО типа панели (PanelSpec -> компонент по контракту PanelProps -> регистрация в PanelRenderer -> палитра/формат -> tsc). ОБЯЗАТЕЛЬНО использовать при любых правках в src/components/panels, src/components/charts и при расширении union PanelSpec, иначе панель ломает нулевую конфигурацию или падает на пустых данных.
---

# BalanceBot Панели дашборда

Панель — чистая функция от `Aggregated` и `DashboardConfig`. Она **не грузит данные**, **не знает домена игры** и **не падает**: на пустом наборе рисует рамку с текстом `No data`. Всё доменное приходит ключами из логов и подписями из конфига.

## Триггеры (когда читать этот skill)
- Нужен новый график/таблица на дашборде.
- Существующая панель показывает не то: не тот срез, не те цвета, не тот формат чисел.
- Расширяется union `PanelSpec` или реестр `PanelRenderer`.
- Панель падает, показывает пустоту при наличии данных, мигает при ресайзе.
- Нужен разбор внешнего датасета (`leaderboard`, `scatter`).

Обозначения: `<BB>` — каталог каркаса в проекте (`_balancebot/` после `install.mjs`, `_utils/BalanceBot/` в репозитории каркаса); `<DASH>` — корень дашборда (`<BB>/dashboard/`, в каркасе — `<BB>/engine/dashboard/`).

---

## 1. Вопрос баланса → тип панели

| Вопрос | Тип панели | Обязательные поля спека | Опционально |
|--------|-----------|--------------------------|-------------|
| Где стена сложности по прогрессии | `successRate` | — | `title`, `height` |
| Общая сводка по всем `unit` в цифрах | `summaryTable` | — | `title`, `columns` |
| Растёт ли величина вместе с `unit` | `metricLine` | `metric` | `secondary`, `title`, `height` |
| Из чего складывается величина (доли источников) | `breakdownLines` | `source` | `palette`, `title`, `height` |
| Как величина распределена **внутри** прогона (волны, комнаты, раунды) | `matrixRows` | `source` | `palette`, `outcome`, `title` |
| Где горячая точка в поле `unit` × bucket | `matrixHeatmap` | `source` | `title`, `height` |
| Когда и что бот выбирает в бою, какая опция доминирует | `choiceTimeline` | `group` | `title`, `height` |
| Что бот покупает перед прогоном и за сколько | `spendTable` | — | `groups`, `title`, `height` |
| Хватает ли валюты на то, что открыто | `economyBalance` | `have`, `need` | `title`, `height` |
| Зависит ли результат от стратегии бота | `policyCompare` | `metric` | `title`, `height` |
| Как метрика идёт внутри одного цикла прохождения | `runsTimeline` | `metric` | `title`, `height` |
| Рейтинг сущностей по внешним данным | `leaderboard` | `dataset`, `valueKey` | `labelKey`, `title`, `height` |
| Замеренное против проектного (две величины датасета) | `scatter` | `dataset`, `xKey`, `yKey` | `labelKey`, `title`, `height` |

Правило выбора источника: сравнение **между** `unit` → `metrics`; деление на категории → `breakdowns`; категории плюс внутренняя ось прогона → `matrices`.

Если ни один тип не отвечает на вопрос — сначала перепроверить, не решается ли он `spec`-настройкой существующей панели (раздел 2). Новый тип заводится только когда меняется **форма** данных, а не их подпись.

---

## 2. Настроить существующую панель

Правки идут в `<DASH>/dashboard.config.ts`, код панелей не трогается.

1. **Состав и порядок экрана** — массив `panels`. Как только он непустой, авто-панели по `discovered` отключаются: новые ключи логов придётся добавлять руками.
2. **Заголовок и высота** — `title`, `height` в спеке. Высота в пикселях; ширину даёт раскладка.
3. **Подпись и формат метрики** — `metrics: [{ key, label, format, agg, color }]`. Форматы: `int`, `float`, `percent`, `duration`, `compact`. Без записи метрика получает синтетическую спеку (`humanize(key)`, `compact`, `avg`).
4. **Цвета и порядок категорий** — `categories: { <палитра>: { label, order, colors } }`. Имя палитры = имя разреза/матрицы либо произвольное имя, переданное в `palette` спека. Ключи без записи получают детерминированный цвет по хешу — он стабилен между запусками, но не осмыслен.
5. **Подписи групп** `choices`/`spend` — `groups: { bonus: { label: 'Бонусы' } }`.
6. **Классификация исходов** — `outcomes.success/failure/ignore`. Влияет на `successRate`, `matricesByOutcome`, `policyCompare`.
7. **Фильтр перепрохождений** — `repeat.mode`: `watermark` (по умолчанию), `none`, `all`.

Проверка: перезагрузка страницы, `tsc --noEmit`.

---

## 3. Добавить НОВЫЙ тип панели

Пошагово, по файлам. Пропуск любого шага ломает либо типы, либо нулевую конфигурацию.

### Шаг 1 — вариант в union

`<DASH>/src/types/config.ts`, добавить в `PanelSpec` (обязательные поля — без `?`, всё оформительское — с `?`):

```ts
| { type: 'waveFunnel'; title?: string; source: string; bucketTo?: number; height?: number }
```

Правила именования: `type` — `camelCase`, короткий и предметный (`matrixRows`, не `rowsChart`). Поле-источник называется как в логе: `metric` для `metrics`, `source` для `breakdowns`/`matrices`, `group` для `choices`/`spend`, `dataset` для внешних данных. Новых имён для тех же ролей не изобретать.

### Шаг 2 — компонент

`<DASH>/src/components/panels/WaveFunnelPanel.tsx`. Контракт: **именованный** экспорт, без `default`, панель сама рендерит `Stage`.

```tsx
// Панель: воронка прохождения волн по unit. Источник — matrices[spec.source].
import { useMemo } from 'react';
import { Stage, Layer, Group, Rect, Text } from 'react-konva';
import { ChartFrame } from '@/components/charts/ChartFrame';
import { ChartAxes, makeIntegerTicks, makeLinearTicks } from '@/components/charts/ChartAxes';
import { HoverTracker, type HoverPoint } from '@/components/charts/HoverTracker';
import { colorFor, formatValue } from '@/utils/palette';
import type { PanelProps, PanelSpec } from '@/types/config';

type Spec = Extract<PanelSpec, { type: 'waveFunnel' }>;

export function WaveFunnelPanel({ spec, agg, config, width, height }: PanelProps<Spec>) {
  const title = spec.title ?? 'Wave funnel';

  // Тяжёлые пересчёты — только в useMemo, agg не мутируем.
  const rows = useMemo(() => {
    const out: { unit: number; buckets: { bucket: number; value: number }[] }[] = [];
    for (const unit of agg.units) {
      const u = agg.byUnit.get(unit);
      const matrix = u?.matrices[spec.source];
      if (!u || !matrix) continue;
      const buckets = Object.entries(matrix)
        // Bucket-ключи — строки-числа: сортировать численно, иначе "10" встанет перед "9".
        .map(([b, row]) => ({ bucket: Number(b), value: Object.values(row).reduce((s, v) => s + v, 0) }))
        .filter((b) => Number.isFinite(b.bucket))
        .sort((a, b) => a.bucket - b.bucket);
      if (buckets.length) out.push({ unit, buckets });
    }
    return out;
  }, [agg, spec.source]);

  // Пустые данные: рамка с "No data". Не null, не исключение.
  if (!rows.length) {
    return (
      <Stage width={width} height={height}>
        <Layer>
          <ChartFrame x={0} y={0} width={width} height={height} title={title}>
            <Text x={20} y={50} text="No data" fill="#9a9aa2" fontSize={12} />
          </ChartFrame>
        </Layer>
      </Stage>
    );
  }

  const padL = 56, padR = 18, padT = 58, padB = 44;
  const w = Math.max(1, width - padL - padR);
  const h = Math.max(1, height - padT - padB);
  const points: HoverPoint[] = [];   // заполняется вместе с отрисовкой

  return (
    <HoverTracker width={width} height={height} points={points}>
      <Stage width={width} height={height}>
        <Layer>
          <ChartFrame x={0} y={0} width={width} height={height} title={title} subtitle={config.axis.label}>
            <Group x={padL} y={padT}>
              {/* оси + геометрия */}
            </Group>
          </ChartFrame>
        </Layer>
      </Stage>
    </HoverTracker>
  );
}
```

### Шаг 3 — регистрация

`<DASH>/src/components/panels/PanelRenderer.tsx`: добавить запись в реестр `type -> компонент`. Реестр — единственное место связи; никаких `switch` в App. Неизвестный `type` реестр уже рисует плашкой с текстом ошибки — эту ветку не удалять.

### Шаг 4 — палитра и форматы

- Цвет категории: `colorFor(category, spec.palette, config)` — никогда не хардкодить цвет категории в компоненте.
- Числа в подписях и тултипах: `formatValue(value, metricSpecFor(config, key).format)`.
- Служебные цвета (сетка, фон, текст) — из общей палитры (`PROJECT_COLORS`), а не литералами вразнобой.

### Шаг 5 — авто-панель (опционально)

Если новый тип осмыслен на любых логах, добавить его в `buildAutoPanels()` (`src/types/config.ts`) по соответствующему ключу `discovered`. Ограничение на число авто-панелей на метрику соблюдать (`MAX_AUTO_METRIC_PANELS`), иначе экран разбухает на богатых логах.

### Шаг 6 — проверка

1. `cd <DASH> && node_modules/.bin/tsc --noEmit -p tsconfig.json` → `exit 0`.
2. Панель рисуется на реальном логе.
3. Панель рисует `No data` на логе без нужного ключа (проверить, подсунув другой файл, а не удаляя данные).
4. Ресайз окна: перерисовка без исключений и без «схлопывания» в нулевую ширину.
5. Тултип попадает в точку, значения совпадают с `summaryTable`.
6. Тёмный фон: текст читается, легенда не наезжает на график.

---

## 4. Правила рендера (жёсткие)

1. Только `react-konva` + `konva`. **Никаких внешних библиотек графиков** (recharts, chart.js, d3, victory, plotly) — стек фиксирован.
2. Панель рендерит `Stage` сама. `Stage` не вкладывать в `Stage`.
3. Hover — только через `HoverTracker` (DOM-обёртка **вокруг** `Stage`). Konva-события `onMouseMove` на фигурах для тултипов не использовать: они не дают приоритета ближайшей точки и ломаются при перекрытии.
4. Пустые данные → `ChartFrame` + `No data`. Возврат `null`, `undefined` или бросок исключения запрещены.
5. Панель не делает `fetch`/`axios`, не читает `localStorage`, не обращается к `window` за данными. Всё приходит через `props`. Внешние датасеты грузит store и кладёт в `agg`/props — панель их только рисует.
6. Панель не мутирует `agg` и `config`. Сортировки — по копии (`[...arr].sort()`).
7. Ось X — `unit` (число), а не индекс массива. Пропуски в `unit` должны оставаться пропусками.
8. Bucket-ключи матриц — строки-числа: сортировать `Number(a) - Number(b)`; нечисловые bucket'ы сортировать лексикографически и не смешивать с числовыми.
9. Защита от вырождения: одна точка по X, `min === max` по Y, `width/height` ≤ 0 — не должны давать деление на ноль, `NaN` в координатах и пустой canvas.
10. Тяжёлые агрегации — в `useMemo` с честным списком зависимостей (`agg`, поля `spec`, `config`).
11. Никакого доменного словаря в коде панели: ни списков врагов, ни названий уровней, ни «если ключ === 'boss'». Домен живёт в логах и конфиге.
12. Тексты интерфейса панели — короткие английские подписи по умолчанию; человекочитаемые имена берутся из конфига (`label`), а не хардкодятся.

---

## 5. Что где лежит в `Aggregated`

| Нужно | Где брать |
|-------|-----------|
| Список `unit` по возрастанию | `agg.units`, диапазон — `agg.range` |
| Данные одного `unit` | `agg.byUnit.get(unit)` → `AggregatedUnit` |
| Winrate | `u.attempts`, `u.successes`, `u.failures`, `u.successRate` (считаются ДО фильтра repeat) |
| Метрика | `u.metrics[key]` → `MetricStat { avg, sum, min, max, std, samples }` |
| Разрез | `u.breakdowns[source][category]` |
| Матрица | `u.matrices[source][bucket][category]` |
| Матрица только по победам/поражениям | `u.matricesByOutcome.success` / `.failure` |
| Состояние перед прогоном | `u.stateBefore[key]` → `MetricStat` |
| Выборы и покупки | `u.choices` / `u.spend` → `AggregatedEntry { group, key, label, count, cost, rank?, avgAtMs? }` |
| Сравнение стратегий | `agg.policyStats` → `PolicyStat { policy, count, avg, std, successRate }` |
| Прогресс внутри цикла | `agg.runsTimeline` → `RunPoint[][]` (`progressPercent`, `value`, `unit`, `recordedAt`) |
| Сырые прогоны и сессии | `agg.rawRuns`, `agg.sessions` |
| Какие ключи вообще есть | `agg.discovered` (`metrics`, `breakdowns`, `matrices`, `choiceGroups`, `spendGroups`, `stateKeys`, `categories`, `policies`, `outcomes`) |

Панель, которой нужен «список категорий для легенды», берёт его из `agg.discovered.categories[source]`, а порядок — из `config.categories[palette].order`.

---

## 6. Чеклист код-ревью новой панели

1. `PanelSpec` расширен, обязательные поля без `?`, имена ролей стандартные (`metric`/`source`/`group`/`dataset`).
2. Экспорт именованный `<Name>Panel`, `default` отсутствует.
3. Пропсы ровно `PanelProps<Spec>`; `Spec` получен через `Extract<PanelSpec, { type: '...' }>`.
4. Панель зарегистрирована в `PanelRenderer`, ветка «неизвестный тип» цела.
5. Пустые данные дают `ChartFrame` + `No data`.
6. Нет `fetch`, `window`, `localStorage`, таймеров, глобального состояния.
7. Нет мутаций `agg`/`config`; сортировки по копиям.
8. Цвета через `colorFor`, числа через `formatValue`; хардкод цветов категорий отсутствует.
9. Bucket'ы сортируются численно; ось X по `unit`, не по индексу.
10. Вырожденные случаи (1 точка, `min===max`, нулевая ширина) не дают `NaN`.
11. Hover через `HoverTracker`, точки покрывают все отрисованные элементы, тултип содержит `unit` и значение.
12. Тяжёлые расчёты в `useMemo`; зависимости полные.
13. Доменных терминов конкретной игры в коде нет.
14. Комментарии короткие, на русском: шапка файла до 10 строк, метод 1-3 строки.
15. `tsc --noEmit` → `exit 0`; в консоли браузера чисто на реальном и на пустом логе.

---

## 7. Частые ошибки

| Симптом | Причина | Лечение |
|---------|---------|---------|
| Панель исчезает при отсутствии данных | Возвращает `null` | Рисовать `ChartFrame` + `No data` |
| Столбцы идут подряд, хотя `unit` с пропусками | X считается по индексу массива | Масштабировать по значению `unit` |
| Волна 10 стоит левее волны 9 | Bucket'ы отсортированы как строки | `Number(a) - Number(b)` |
| Цвета категорий меняются между запусками | Цвет берётся из случайного/индексного источника | `colorFor(category, palette, config)` |
| Тултип не ловится у краёв | Точки `HoverTracker` не покрывают элементы, мал `radius`/`yBand` | Дать точке `radius` в полширины столбца, строкам — `yBand` |
| Панель мигает при ресайзе | Пересчёт вне `useMemo` либо `Stage` пересоздаётся | `useMemo`, стабильные ключи |
| `Warning: konva has no node with the type ...` | DOM-элемент внутри `Stage` | Внутри `Stage` только Konva-узлы; DOM — снаружи |
| Новая панель не появилась в нулевой конфигурации | Не добавлена в `buildAutoPanels` | Добавить либо задать явно в `panels` |
| Сломался `successRate` после правки агрегации | Попытки посчитаны после фильтра repeat | Порядок: `attempts/successes/failures` — ДО фильтра, остальное — после |

---

## Где смотреть
- `<DASH>/src/types/config.ts` — `PanelSpec`, `PanelProps`, `metricSpecFor`, `buildAutoPanels`, `resolvePanels`.
- `<DASH>/src/utils/aggregate.ts` — `Aggregated`, `AggregatedUnit`, `MetricStat`, `AggregatedEntry`.
- `<DASH>/src/components/charts/` — `ChartFrame`, `ChartAxes` (+`makeLinearTicks`, `makeIntegerTicks`), `HoverTracker`.
- `<DASH>/src/utils/palette.ts` — `colorFor`, `PROJECT_COLORS`, `formatValue`.
- `<DASH>/src/components/panels/PanelRenderer.tsx` — реестр типов.
- `<BB>/SPEC.md` — §4.1 таблица панелей, §4.3 правила, §6 примитивы графиков.
- Смежные skills: `balancebot-dashboard-setup` (конфиг и запуск), `balancebot-telemetry-schema` (какие данные вообще писать), `balancebot-balance-analysis` (что панель должна отвечать).
