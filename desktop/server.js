'use strict';
// Локальный статический HTTP-сервер: только 127.0.0.1, только чтение, только внутри корня программы.
// Только встроенные модули Node.
const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary',
};

// Что не отдаём никогда: служебные папки и файлы самой оболочки.
const DENY_DIRS = new Set(['desktop', 'dist', 'node_modules']);   // скрытые папки (с точки) отсекает resolveSafe
const DENY_ROOT_FILES = new Set(['main.js', 'preload.js', 'updater.js', 'server.js', 'spacetrack.js', 'nasa.js', 'zip.js', 'package.json', 'package-lock.json']);

/** Превращает URL-путь в абсолютный путь файла внутри root или null, если нельзя. */
function resolveSafe(root, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return null; }
  if (p.includes('\0') || p.includes('\\')) return null;
  const parts = p.split('/').filter(Boolean);
  if (parts.some((s) => s === '..' || s === '.' || s.startsWith('.') || s.includes(':'))) return null;
  if (parts.length && DENY_DIRS.has(parts[0].toLowerCase())) return null;
  if (parts.length === 1 && DENY_ROOT_FILES.has(parts[0].toLowerCase())) return null;
  const abs = path.resolve(root, ...parts);
  const rootAbs = path.resolve(root);
  if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) return null;
  return abs;
}

/**
 * Запускает сервер. preferredPort — порт прошлого запуска (чтобы origin, а значит и IndexedDB, не менялся);
 * если занят — ждём и повторяем (opts.retries × opts.retryDelay), потом opts.fallbackPorts, потом любой свободный.
 * Возвращает { server, port, usedPreferred, close() }.
 */
function startServer(root, preferredPort, opts = {}) {
  const rootAbs = path.resolve(root);
  let port = 0;

  const handler = (req, res) => {
    const send = (code, msg) => {
      res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(msg);
    };
    // Защита от DNS rebinding: принимаем только обращения по своему адресу.
    const host = String(req.headers.host || '');
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(403, 'forbidden');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'method not allowed');

    let pathname;
    try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; } catch { return send(400, 'bad request'); }
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = resolveSafe(rootAbs, pathname);
    if (!file) return send(403, 'forbidden');

    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return send(404, 'not found');
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      // no-cache + ETag: браузер переспрашивает, но неизменённые файлы (текстуры ~17 МБ) не читаются заново — 304.
      const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
        return res.end();
      }
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': st.size,
        'Cache-Control': 'no-cache',
        ETag: etag,
        'Last-Modified': st.mtime.toUTCString(),
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') return res.end();
      const rs = fs.createReadStream(file);
      rs.on('error', () => res.destroy());
      rs.pipe(res);
    });
  };

  const listen = (p) => new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once('error', reject);
    server.listen(p, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server);
    });
  });

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const retries = opts.retries ?? 20;          // ~10 с: успевает закрыться прошлый экземпляр
  const retryDelay = opts.retryDelay ?? 500;
  const say = opts.log || (() => {});

  return (async () => {
    let server = null;
    let usedPreferred = false;
    let waited = false;
    if (preferredPort) {
      // Порт занят (чаще всего — ещё не закрылся прошлый экземпляр): ждём и пробуем тот же порт снова,
      // иначе сменится origin и потеряется кэш IndexedDB.
      for (let i = 0; i <= retries && !server; i++) {
        try { server = await listen(preferredPort); usedPreferred = true; } catch (e) {
          if (i === 0) say('port busy', { port: preferredPort, code: e.code });
          if (e.code !== 'EADDRINUSE' || i === retries) break; // EACCES и т. п. ожиданием не лечится
          waited = true;
          await wait(retryDelay);
        }
      }
      if (usedPreferred && waited) say('port ok', { port: preferredPort });
    }
    // Запасные порты — те, у которых уже есть свой кэш (папки IndexedDB прошлых origin), потом любой свободный.
    for (const p of (opts.fallbackPorts || [])) {
      if (server) break;
      if (p === preferredPort) continue;
      try { server = await listen(p); } catch { server = null; }
    }
    if (!server) server = await listen(0);
    port = server.address().port;
    const close = () => new Promise((r) => {
      if (server.closeAllConnections) server.closeAllConnections();
      server.close(() => r());
    });
    return { server, port, usedPreferred, close };
  })();
}

module.exports = { startServer, resolveSafe, MIME };
