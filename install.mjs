#!/usr/bin/env node
// Установщик каркаса BalanceBot в целевой проект.
// Раскладывает движок, скиллы и протокол так, чтобы Claude Code сам их нашёл.
// Запуск:  node install.mjs <путь-к-проекту> [--dry-run] [--skills-only] [--no-protocol]
// Идемпотентен: повторный запуск обновляет файлы и не дублирует блок в CLAUDE.md.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(fileURLToPath(import.meta.url));
const MARK_BEGIN = '<!-- BALANCEBOT:BEGIN -->';
const MARK_END = '<!-- BALANCEBOT:END -->';

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const target = path.resolve(argv.find((a) => !a.startsWith('--')) || process.cwd());
const dry = flags.has('--dry-run');
const skillsOnly = flags.has('--skills-only');
const noProtocol = flags.has('--no-protocol');

const log = (s) => console.log(s);
const changes = [];

function copyDir(from, to) {
    if (!fs.existsSync(from)) return 0;
    let n = 0;
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        const src = path.join(from, entry.name);
        const dst = path.join(to, entry.name);
        if (entry.isDirectory()) {
            if (!dry) fs.mkdirSync(dst, { recursive: true });
            n += copyDir(src, dst);
        } else {
            if (!dry) {
                fs.mkdirSync(path.dirname(dst), { recursive: true });
                fs.copyFileSync(src, dst);
            }
            n += 1;
        }
    }
    return n;
}

function ensureDir(p) {
    if (!dry) fs.mkdirSync(p, { recursive: true });
}

// Блок-протокол для CLAUDE.md целевого проекта: без него Claude не знает,
// что перед правкой автобота/дашборда надо читать SKILL.md.
function protocolBlock(botDir) {
    const rel = path.relative(target, botDir).replace(/\\/g, '/');
    return `${MARK_BEGIN}
## BalanceBot — автобот и статистика баланса

Инструментарий автоматического прохождения и аналитики баланса. В релизный билд не входит.

### ПРОТОКОЛ (обязательно до правок бота или дашборда)

1. Определить задачу по таблице ниже.
2. Прочитать соответствующий \`.claude/skills/<skill>/SKILL.md\` полностью.
3. Следовать его чеклистам. Кросс-модульная задача — читать несколько skills подряд.

| Задача | Skill |
|--------|-------|
| С чего начать, куда идти | \`balancebot-router\` |
| Разобрать проект перед интеграцией | \`balancebot-project-audit\` |
| Написать или расширить адаптер бота | \`balancebot-agent-adapter\` |
| Спроектировать или изменить телеметрию | \`balancebot-telemetry-schema\` |
| Поднять или настроить дашборд | \`balancebot-dashboard-setup\` |
| Добавить или изменить панель | \`balancebot-panels-authoring\` |
| Изоляция от релиза, безопасность | \`balancebot-isolation-safety\` |
| Прочитать данные и сделать вывод о балансе | \`balancebot-balance-analysis\` |

### Раскладка

- \`${rel}/core/\` — ядро бота (vanilla JS, без зависимостей). Не редактировать: игровое живёт в адаптере.
- \`${rel}/adapter.*.js\` — адаптер под этот проект. Единственная точка связи с игрой.
- \`${rel}/dashboard/\` — веб-дашборд (Vite+React). Запуск: \`run.bat\` или \`npm run dev\`.
- \`${rel}/logs/\` — логи прогонов, формат BalanceLog v1.
- \`${rel}/SPEC.md\` — нормативный контракт формата, адаптера и панелей. Источник истины.

### Инварианты

1. Игра не зависит от бота — только мягкие хуки (\`window.balanceBot?.x?.()\`).
2. Всё игровое — через адаптер. В \`core/\` не должно быть терминов конкретной игры.
3. Логируется сырое, агрегируется в дашборде.
4. Имена полей лога менять нельзя без миграции — старые логи должны читаться.
${MARK_END}`;
}

function patchClaudeMd(botDir) {
    const file = path.join(target, 'CLAUDE.md');
    const block = protocolBlock(botDir);
    let next;
    let verb;
    if (fs.existsSync(file)) {
        const cur = fs.readFileSync(file, 'utf8');
        if (cur.includes(MARK_BEGIN) && cur.includes(MARK_END)) {
            const re = new RegExp(`${MARK_BEGIN}[\\s\\S]*?${MARK_END}`);
            next = cur.replace(re, block);
            verb = 'обновлён блок в';
        } else {
            next = `${cur.trimEnd()}\n\n${block}\n`;
            verb = 'блок добавлен в';
        }
    } else {
        next = `# Проект\n\n${block}\n`;
        verb = 'создан';
    }
    if (!dry) fs.writeFileSync(file, next, 'utf8');
    changes.push(`${verb} CLAUDE.md`);
}

function writePaths(dashDir, botDir) {
    const file = path.join(dashDir, 'balancebot.paths.json');
    const logsRel = path
        .relative(dashDir, path.join(botDir, 'logs'))
        .replace(/\\/g, '/');
    const data = { logsDir: logsRel || '../logs', datasets: {} };
    if (!dry) fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
    changes.push(`balancebot.paths.json -> logsDir: ${data.logsDir}`);
}

// ---------------------------------------------------------------- запуск

if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    console.error(`[balancebot] Каталог не найден: ${target}`);
    process.exit(1);
}
if (path.resolve(target) === path.resolve(SRC)) {
    console.error('[balancebot] Целевой проект совпадает с каталогом каркаса. Укажи путь к проекту.');
    process.exit(1);
}

log(`[balancebot] Установка в: ${target}`);
if (dry) log('[balancebot] РЕЖИМ ПРОСМОТРА: ничего не записывается');

// 1. Скиллы -> .claude/skills/ (там Claude Code находит их сам)
const skillsSrc = path.join(SRC, 'skills');
const skillsDst = path.join(target, '.claude', 'skills');
ensureDir(skillsDst);
const nSkills = copyDir(skillsSrc, skillsDst);
changes.push(`скиллы: ${nSkills} файлов -> .claude/skills/`);

// 2. Движок и документация -> _balancebot/
const botDir = path.join(target, '_balancebot');
if (!skillsOnly) {
    ensureDir(botDir);
    const nCore = copyDir(path.join(SRC, 'engine', 'core'), path.join(botDir, 'core'));
    changes.push(`ядро бота: ${nCore} файлов -> _balancebot/core/`);

    const dashDir = path.join(botDir, 'dashboard');
    const nDash = copyDir(path.join(SRC, 'engine', 'dashboard'), dashDir);
    changes.push(`дашборд: ${nDash} файлов -> _balancebot/dashboard/`);

    ensureDir(path.join(botDir, 'logs'));
    changes.push('создан каталог _balancebot/logs/');

    for (const doc of ['SPEC.md', 'ALGORITHM.md', 'INTEGRATION.md', 'README.md', 'README_DEV.md']) {
        const from = path.join(SRC, doc);
        if (!fs.existsSync(from)) continue;
        if (!dry) fs.copyFileSync(from, path.join(botDir, doc));
        changes.push(`документ ${doc} -> _balancebot/`);
    }

    // Батник запуска кладём рядом с dashboard/ — он сам находит каталог дашборда.
    const batFrom = path.join(SRC, 'Statistics.bat');
    if (fs.existsSync(batFrom)) {
        if (!dry) fs.copyFileSync(batFrom, path.join(botDir, 'Statistics.bat'));
        changes.push('Statistics.bat -> _balancebot/');
    }
    if (fs.existsSync(path.join(SRC, 'schema'))) {
        copyDir(path.join(SRC, 'schema'), path.join(botDir, 'schema'));
        changes.push('схема -> _balancebot/schema/');
    }
    writePaths(dashDir, botDir);
}

// 3. Протокол в CLAUDE.md — чтобы скиллы читались до правок, а не после
if (!noProtocol) patchClaudeMd(botDir);

log('');
changes.forEach((c) => log(`  + ${c}`));
log('');
log('[balancebot] Дальше — открой Claude Code в проекте и скажи:');
log('');
log('    Разверни BalanceBot в этом проекте. Начни со скилла balancebot-router.');
log('');
log('Он разберёт проект, напишет адаптер под твою игру и настроит дашборд.');
if (dry) log('\n[balancebot] Это был просмотр. Повтори без --dry-run, чтобы записать.');
