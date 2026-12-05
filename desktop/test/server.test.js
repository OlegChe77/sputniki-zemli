'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { startServer, resolveSafe } = require('../server');

const get = (port, p, headers = {}, method = 'GET') => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (x) => {
    const c = []; x.on('data', (d) => c.push(d)); x.on('end', () => res({ status: x.statusCode, type: x.headers['content-type'], body: Buffer.concat(c) }));
  });
  r.on('error', rej); r.end();
});

test('сервер: статика, mime, запреты', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'szs-'));
  const root = path.join(base, 'root');
  fs.mkdirSync(path.join(root, 'vendor', 'img'), { recursive: true });
  fs.mkdirSync(path.join(root, 'desktop'), { recursive: true });
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'index.html'), '<html>ok</html>');
  fs.writeFileSync(path.join(root, 'vendor', 'a.js'), 'var a=1');
  fs.writeFileSync(path.join(root, 'vendor', 'img', 'e.jpg'), 'jpg');
  fs.writeFileSync(path.join(root, 'vendor', 'img', 'e.png'), 'png');
  fs.writeFileSync(path.join(root, 'main.js'), 'secret');
  fs.writeFileSync(path.join(root, 'desktop', 'x.js'), 'secret');
  fs.writeFileSync(path.join(root, '.git', 'config'), 'secret');
  fs.writeFileSync(path.join(base, 'outside.txt'), 'outside');
  const s = await startServer(root, 0);
  try {
    assert.ok(s.port > 0);
    const ok = (p) => get(s.port, p);
    let r = await ok('/'); assert.strictEqual(r.status, 200); assert.match(r.type, /text\/html/); assert.strictEqual(r.body.toString(), '<html>ok</html>');
    r = await ok('/index.html'); assert.strictEqual(r.status, 200);
    r = await ok('/vendor/a.js'); assert.match(r.type, /text\/javascript/);
    r = await ok('/vendor/img/e.jpg'); assert.strictEqual(r.type, 'image/jpeg');
    r = await ok('/vendor/img/e.png'); assert.strictEqual(r.type, 'image/png');
    for (const bad of ['/main.js', '/desktop/x.js', '/.git/config', '/../outside.txt', '/%2e%2e/outside.txt', '/vendor/..%2f..%2foutside.txt', '/vendor/%5c..%5c..%5coutside.txt', '/vendor/..\\..\\outside.txt']) {
      r = await ok(bad); assert.ok([400, 403, 404].includes(r.status), bad + ' → ' + r.status); assert.notStrictEqual(r.body.toString(), 'outside');
    }
    assert.strictEqual((await ok('/nope.html')).status, 404);
    assert.strictEqual((await ok('/vendor')).status, 404); // каталог
    assert.strictEqual((await get(s.port, '/index.html', {}, 'POST')).status, 405);
    assert.strictEqual((await get(s.port, '/index.html', { Host: 'evil.com' })).status, 403); // rebinding
    assert.strictEqual((await get(s.port, '/index.html', {}, 'HEAD')).status, 200);
    // повторный запуск с занятым предпочтительным портом → другой порт
    const s2 = await startServer(root, s.port, { retries: 2, retryDelay: 20 });
    assert.notStrictEqual(s2.port, s.port); assert.strictEqual(s2.usedPreferred, false); await s2.close();
  } finally { await s.close(); }
  assert.strictEqual(resolveSafe('/r', '/a/../b'), null);
});

test('сервер: занятый порт — ждём его, потом запасные порты', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'szs-'));
  fs.writeFileSync(path.join(root, 'index.html'), 'ok');
  // «прошлый экземпляр» держит порт и закрывается через 300 мс
  const old = await startServer(root, 0);
  const port = old.port;
  setTimeout(() => old.close(), 300);
  const logs = [];
  const s = await startServer(root, port, { retries: 20, retryDelay: 100, log: (...a) => logs.push(a[0]) });
  try {
    assert.strictEqual(s.port, port); assert.strictEqual(s.usedPreferred, true);
    assert.deepStrictEqual(logs, ['port busy', 'port ok']);
    assert.strictEqual((await get(s.port, '/')).body.toString(), 'ok');
    // порт так и не освободился → запасной порт из списка (свободный), а не случайный
    const free = await startServer(root, 0); const fp = free.port; await free.close();
    const s3 = await startServer(root, port, { retries: 1, retryDelay: 20, fallbackPorts: [port, fp] });
    assert.strictEqual(s3.port, fp); assert.strictEqual(s3.usedPreferred, false); await s3.close();
  } finally { await s.close(); }
});
