// Dev-сервер дашборда BalanceBot (порт 5180).
// Пути к логам и датасетам берутся из balancebot.paths.json относительно корня дашборда.
// Эндпоинты: /api/logs, /api/log (GET+DELETE), /api/ingest (POST), /api/datasets, /api/dataset.
// Любое имя файла проходит три проверки: basename -> regexp -> resolved внутри каталога.

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';

const ROOT = path.resolve(__dirname);
const BALANCEBOT_ROOT = path.resolve(ROOT, '..', '..');
const PATHS_FILE = path.join(ROOT, 'balancebot.paths.json');

const FILE_NAME_RE = /^[a-z0-9_.\-]+\.json$/i;
const MAX_BODY_BYTES = 32 * 1024 * 1024;

interface PathsConfig {
  logsDir: string;
  datasets: Record<string, string>;
}

/** Читает balancebot.paths.json на каждый запрос: новый датасет не требует рестарта. */
function readPathsConfig(): PathsConfig {
  const fallback: PathsConfig = { logsDir: '../../logs', datasets: {} };
  try {
    const raw = fsSync.readFileSync(PATHS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PathsConfig>;
    const datasets: Record<string, string> = {};
    if (parsed.datasets && typeof parsed.datasets === 'object') {
      for (const [key, value] of Object.entries(parsed.datasets)) {
        if (typeof value === 'string' && value) datasets[key] = value;
      }
    }
    return {
      logsDir: typeof parsed.logsDir === 'string' && parsed.logsDir ? parsed.logsDir : fallback.logsDir,
      datasets,
    };
  } catch {
    return fallback;
  }
}

function logsDir(): string {
  return path.resolve(ROOT, readPathsConfig().logsDir);
}

/** Безопасный путь внутри каталога: basename + regexp + проверка выхода за каталог. */
function safeJoin(dir: string, rawName: string): { file: string } | { status: number; message: string } {
  const name = path.basename(String(rawName || ''));
  if (!FILE_NAME_RE.test(name)) return { status: 404, message: 'Not Found' };
  const file = path.join(dir, name);
  if (!file.startsWith(dir + path.sep)) return { status: 400, message: 'Bad Path' };
  return { file };
}

/** Имя лога для /api/ingest строится сервером: тело запроса имя не задаёт. */
function ingestFileName(sessionId: unknown, mode: unknown): string {
  const clean = (v: unknown, fallback: string): string => {
    const s = String(v ?? '').replace(/[^a-z0-9_.\-]/gi, '-').replace(/^-+|-+$/g, '');
    return s || fallback;
  };
  const stamp = clean(sessionId, new Date().toISOString().replace(/[:.]/g, '-'));
  return `${stamp}_${clean(mode, 'run')}.json`;
}

function sendJson(res: ServerResponse, data: unknown, status = 200): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.end(typeof data === 'string' ? data : JSON.stringify(data));
}

function sendText(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(message);
}

/** Читает тело запроса с ограничением размера. */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function balancebotDevServer(): Plugin {
  return {
    name: 'balancebot-dev-server',
    configureServer(server) {
      // Список логов.
      server.middlewares.use('/api/logs', async (_req, res) => {
        try {
          const dir = logsDir();
          await fs.mkdir(dir, { recursive: true });
          const files = await fs.readdir(dir);
          sendJson(res, files.filter((f) => f.toLowerCase().endsWith('.json')).sort());
        } catch (err) {
          sendText(res, 500, String(err));
        }
      });

      // Один лог: чтение и удаление.
      server.middlewares.use('/api/log', async (req, res) => {
        try {
          const url = new URL(req.url || '', 'http://localhost');
          const guard = safeJoin(logsDir(), url.searchParams.get('file') || '');
          if ('status' in guard) {
            sendText(res, guard.status, guard.message);
            return;
          }
          if (req.method === 'DELETE') {
            await fs.unlink(guard.file);
            res.statusCode = 204;
            res.end();
            return;
          }
          sendJson(res, await fs.readFile(guard.file, 'utf8'));
        } catch {
          sendText(res, 404, 'Not Found');
        }
      });

      // Приём лога из браузерной игры (транспорт 'http' у логгера).
      server.middlewares.use('/api/ingest', async (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }
        if (req.method !== 'POST') {
          sendText(res, 405, 'Method Not Allowed');
          return;
        }
        try {
          const body = await readBody(req);
          const parsed = JSON.parse(body) as Record<string, unknown>;
          const meta = (parsed.meta ?? {}) as Record<string, unknown>;
          const dir = logsDir();
          await fs.mkdir(dir, { recursive: true });
          const guard = safeJoin(dir, ingestFileName(parsed.session_id, meta.mode));
          if ('status' in guard) {
            sendText(res, guard.status, guard.message);
            return;
          }
          await fs.writeFile(guard.file, JSON.stringify(parsed, null, 2), 'utf8');
          sendJson(res, { ok: true, file: path.basename(guard.file) });
        } catch (err) {
          sendText(res, 400, String(err));
        }
      });

      // Имена внешних датасетов из paths.json.
      server.middlewares.use('/api/datasets', (_req, res) => {
        sendJson(res, Object.keys(readPathsConfig().datasets).sort());
      });

      // Один датасет: путь берётся только по ключу из paths.json.
      server.middlewares.use('/api/dataset', async (req, res) => {
        try {
          const url = new URL(req.url || '', 'http://localhost');
          const name = String(url.searchParams.get('name') || '');
          const rel = readPathsConfig().datasets[name];
          if (!rel) {
            sendText(res, 404, 'Not Found');
            return;
          }
          const file = path.resolve(ROOT, rel);
          if (!FILE_NAME_RE.test(path.basename(file))) {
            sendText(res, 400, 'Bad Path');
            return;
          }
          sendJson(res, await fs.readFile(file, 'utf8'));
        } catch {
          sendText(res, 404, 'Not Found');
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), balancebotDevServer()],
  resolve: {
    alias: {
      '@': path.resolve(ROOT, 'src'),
    },
  },
  server: {
    port: 5180,
    strictPort: false,
    fs: {
      allow: [ROOT, BALANCEBOT_ROOT],
    },
  },
  publicDir: false,
});
