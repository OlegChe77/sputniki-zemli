'use strict';
// Юнит-тесты без сети: версии, разбор ZIP, проверка путей, check()/install() на заглушках, реальный запуск скрипта подмены.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const U = require('../updater');
const { buildZip, readEntries, readEntry } = require('../zip');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'szu-'));
const B = (s) => Buffer.from(s);
const TOP = 'Orbivia/';
const goodItems = (ver) => [
  { name: TOP },
  { name: TOP + 'Orbivia.exe', data: B('EXE-' + ver) },
  { name: TOP + 'resources/app/index.html', data: B('<html>' + ver + '</html>') },
  { name: TOP + 'resources/app/VERSION', data: B(ver + '\n') },
  { name: TOP + 'resources/app/main.js', data: B('// main ' + ver) },
  { name: TOP + 'resources/app/vendor/lib.js', data: B('x'.repeat(5000)) },
];

test('версии: разбор и сравнение', () => {
  assert.deepStrictEqual(U.parseVersion('v1.2.3'), [1, 2, 3]);
  assert.strictEqual(U.parseVersion('1.0.0-beta'), null);
  assert.strictEqual(U.parseVersion('latest'), null);
  assert.strictEqual(U.parseVersion(''), null);
  const c = U.compareVersions;
  assert.strictEqual(c('1.0.1', '1.0.0'), 1);
  assert.strictEqual(c('1.0.0', '1.0.1'), -1);
  assert.strictEqual(c('1.10.0', '1.9.9'), 1); // не строковое сравнение
  assert.strictEqual(c('v2', '1.99.99'), 1);
  assert.strictEqual(c('1.0', '1.0.0'), 0);
  assert.strictEqual(c('1.0.0.1', '1.0.0'), 1);
  assert.strictEqual(c('мусор', '1.0.0'), -1);
});

test('VERSION читается; нет файла → "0"', () => {
  const d = tmp();
  assert.strictEqual(U.readVersionFile(d), '0');
  fs.writeFileSync(path.join(d, 'VERSION'), ' 1.4.2 \r\n');
  assert.strictEqual(U.readVersionFile(d), '1.4.2');
});

test('«Что нового» из тела релиза', () => {
  const body = '## Что нового\n- **Облака**: новые текстуры\n- Быстрее запуск. Подробности\n\n## Установка\n- распаковать';
  assert.deepStrictEqual(U.newsFromBody(body), ['Облака', 'Быстрее запуск']);
  assert.deepStrictEqual(U.newsFromBody('просто текст'), []);
  assert.deepStrictEqual(U.newsFromBody("## What's new\n- **Clouds**: new textures\n\n## Install\n- unzip"), ['Clouds']);
  assert.deepStrictEqual(U.newsFromBody('## What’s New\n- Faster start'), ['Faster start']);
});

test('zip: запись и чтение (кириллица, каталоги, сжатие)', () => {
  const buf = buildZip(goodItems('1.1.0'));
  const es = readEntries(buf);
  assert.strictEqual(es.length, 6);
  const e = es.find((x) => x.name === TOP + 'resources/app/vendor/lib.js');
  assert.ok(e.compSize < e.size);
  assert.strictEqual(readEntry(buf, e).toString(), 'x'.repeat(5000));
  assert.ok(es.some((x) => x.name === TOP + 'Orbivia.exe'));
  const cyr = readEntries(buildZip([{ name: 'Спутники Земли/Спутники Земли.exe', data: B('e') }]));
  assert.strictEqual(cyr[0].name, 'Спутники Земли/Спутники Земли.exe');
});

test('zip: повреждённые данные отвергаются', () => {
  const buf = Buffer.from(buildZip(goodItems('1.1.0')));
  const e = readEntries(buf).find((x) => x.name.endsWith('main.js'));
  buf[e.offset + 30 + Buffer.byteLength(e.name) + 2] ^= 0xff; // портим содержимое
  assert.throws(() => readEntry(buf, readEntries(buf).find((x) => x.name.endsWith('main.js'))), /контрольная сумма|inflate|incorrect/i);
  assert.throws(() => readEntries(B('not a zip at all, definitely not')), /не ZIP/);
});

test('plan: верхняя папка снимается, пути внутри папки программы', () => {
  const plan = U.planUpdate(readEntries(buildZip(goodItems('1.1.0'))));
  const rels = plan.map((p) => p.rel).sort();
  assert.deepStrictEqual(rels, ['resources/app/VERSION', 'resources/app/index.html', 'resources/app/main.js',
    'resources/app/vendor/lib.js', 'Orbivia.exe'].sort());
});

test('plan: архив без верхней папки тоже принимается', () => {
  const items = goodItems('1.1.0').filter((i) => !i.name.endsWith('/')).map((i) => ({ ...i, name: i.name.slice(TOP.length) }));
  assert.strictEqual(U.planUpdate(readEntries(buildZip(items))).length, 5);
});

test('plan: опасные пути и неполный архив', () => {
  for (const bad of ['../evil.txt', 'a/../../evil.txt', '/abs.txt', 'C:/win.txt', 'a/C:evil', 'a\\..\\..\\evil.txt']) {
    const items = [...goodItems('1.1.0'), { name: bad.startsWith('a') ? TOP + bad : bad, data: B('x') }];
    assert.throws(() => U.planUpdate(readEntries(buildZip(items))), /опасный путь/, bad);
  }
  const noIndex = goodItems('1.1.0').filter((i) => !i.name.endsWith('index.html'));
  assert.throws(() => U.planUpdate(readEntries(buildZip(noIndex))), /нет resources\/app\/index\.html/);
  assert.throws(() => U.planUpdate([]), /пуст/);
});

test('plan: пользовательские папки (KEEP) не затрагиваются', () => {
  const items = [...goodItems('1.1.0'), { name: TOP + 'data/user.json', data: B('{}') }];
  assert.ok(!U.planUpdate(readEntries(buildZip(items))).some((p) => p.rel.startsWith('data/')));
});

// ---- check() / install() на заглушках
const jsonRes = (obj, status = 200) => ({ ok: status < 400, status, json: async () => obj });
const release = (tag, url) => ({
  tag_name: tag, body: '## Что нового\n- **Новое**: что-то',
  assets: [{ name: 'x.txt', browser_download_url: 'https://github.com/' + U.GITHUB_REPO + '/releases/download/' + tag + '/x.txt' },
    { name: 'Sputniki.zip', size: 1, browser_download_url: url || 'https://github.com/' + U.GITHUB_REPO + '/releases/download/' + tag + '/Sputniki.zip' }],
});
function mkUpdater(extra) {
  const appRoot = tmp();
  fs.writeFileSync(path.join(appRoot, 'VERSION'), '1.0.0\n');
  return { appRoot, dataDir: path.join(tmp(), 'update'), installDir: tmp(), exePath: 'C:\\x\\app.exe', canInstall: true, ...extra };
}

test('check: новее → {version, notes}; та же или старее → null', async () => {
  const mk = (tag) => U.createUpdater(mkUpdater({ fetch: async () => jsonRes(release(tag)) }));
  assert.deepStrictEqual(await mk('v1.1.0').check(), { version: '1.1.0', notes: 'Новое' });
  assert.strictEqual(await mk('v1.0.0').check(), null);
  assert.strictEqual(await mk('v0.9.9').check(), null);
  assert.strictEqual(await mk('nightly').check(), null);
});

test('check: сеть/HTTP-ошибки — null без исключений; чужой адрес ассета отвергается', async () => {
  assert.strictEqual(await U.createUpdater(mkUpdater({ fetch: async () => { throw new Error('ENOTFOUND'); } })).check(), null);
  assert.strictEqual(await U.createUpdater(mkUpdater({ fetch: async () => jsonRes({}, 404) })).check(), null);
  assert.strictEqual(await U.createUpdater(mkUpdater({ fetch: async () => jsonRes({ tag_name: 'v2.0.0', assets: [] }) })).check(), null);
  const evil = release('v2.0.0', 'https://evil.example.com/Sputniki.zip');
  assert.strictEqual(await U.createUpdater(mkUpdater({ fetch: async () => jsonRes(evil) })).check(), null);
  const evil2 = release('v2.0.0', 'https://github.com/' + U.GITHUB_REPO + '.evil/releases/download/v2/x.zip');
  assert.strictEqual(await U.createUpdater(mkUpdater({ fetch: async () => jsonRes(evil2) })).check(), null);
});

test('check: один запрос на запуск — одновременные и повторные вызовы общие, force идёт заново', async () => {
  let n = 0, t = 1e6;
  const logs = [];
  const u = U.createUpdater(mkUpdater({
    now: () => t, log: (...a) => logs.push(a.join(' ')),
    fetch: async () => { n++; await new Promise((r) => setTimeout(r, 20)); return jsonRes({}, 403); },
  }));
  // main.js (через 4 с) и страница (appUpdater.check) — почти одновременно
  const [a, b] = await Promise.all([u.check(), u.check()]);
  assert.strictEqual(a, null); assert.strictEqual(b, null);
  assert.strictEqual(n, 1);
  t += 60e3; await u.check();
  assert.strictEqual(n, 1, 'повтор в течение CHECK_TTL — из кэша');
  assert.strictEqual(logs.filter((l) => l.startsWith('update check')).length, 1);
  await u.check({ force: true });
  assert.strictEqual(n, 2, 'ручная проверка идёт в сеть');
  t += U.CHECK_TTL + 1; await u.check();
  assert.strictEqual(n, 3, 'после CHECK_TTL — заново');
  // результат «есть новая» тоже отдаётся из кэша
  let m = 0;
  const v = U.createUpdater(mkUpdater({ fetch: async () => { m++; return jsonRes(release('v1.1.0')); } }));
  assert.deepStrictEqual(await v.check(), { version: '1.1.0', notes: 'Новое' });
  assert.deepStrictEqual(await v.check(), { version: '1.1.0', notes: 'Новое' });
  assert.strictEqual(m, 1);
});

function stubFetch(tag, zipBuf) {
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    if (url.includes('api.github.com')) return jsonRes(release(tag));
    const chunks = [zipBuf.subarray(0, 1000), zipBuf.subarray(1000)];
    let i = 0;
    return { ok: true, status: 200, headers: { get: () => String(zipBuf.length) }, body: { getReader: () => ({ read: async () => (i < chunks.length ? { done: false, value: new Uint8Array(chunks[i++]) } : { done: true }) }) } };
  };
  f.calls = calls;
  return f;
}

test('install: скачивание → распаковка в stage → запуск скрипта → выход', async () => {
  const zip = buildZip(goodItems('1.1.0'));
  const f = stubFetch('v1.1.0', zip);
  let spawned = null, quit = 0;
  const o = mkUpdater({ fetch: f, spawn: (cmd, args, so) => { spawned = { cmd, args, so }; return { unref() {} }; }, quit: () => quit++ });
  const u = U.createUpdater(o);
  const prog = [];
  await u.install((p) => prog.push(p.stage));
  assert.strictEqual(quit, 1);
  assert.ok(prog.includes('download') && prog.includes('unpack') && prog.includes('apply'));
  assert.match(spawned.cmd, /powershell\.exe$/i);
  assert.ok(spawned.args.includes('-File') && spawned.args.includes(o.installDir) && spawned.args.includes(o.exePath));
  assert.strictEqual(spawned.so.detached, true);
  assert.strictEqual(spawned.args[spawned.args.indexOf('-NewExe') + 1], 'Orbivia.exe');
  const stage = path.join(o.dataDir, 'stage');
  assert.strictEqual(fs.readFileSync(path.join(stage, 'Orbivia.exe'), 'utf8'), 'EXE-1.1.0');
  assert.strictEqual(fs.readFileSync(path.join(stage, 'resources/app/index.html'), 'utf8'), '<html>1.1.0</html>');
  assert.strictEqual(fs.readFileSync(path.join(stage, 'resources/app/vendor/lib.js'), 'utf8').length, 5000);
  assert.ok(fs.existsSync(path.join(o.dataDir, 'apply-update.ps1')));
  assert.ok(!fs.existsSync(path.join(o.installDir, '.write-test')));
});

test('install: версия внутри архива не совпала с релизом / битый архив / dev-режим — ошибка, программа не закрывается', async () => {
  let quit = 0, spawned = 0;
  const base = { spawn: () => { spawned++; }, quit: () => quit++ };
  await assert.rejects(() => U.createUpdater(mkUpdater({ ...base, fetch: stubFetch('v1.2.0', buildZip(goodItems('1.1.0'))) })).install(), /не совпадает/);
  await assert.rejects(() => U.createUpdater(mkUpdater({ ...base, fetch: stubFetch('v1.2.0', buildZip([{ name: 'a/x', data: B('1') }])) })).install(), /в архиве нет/);
  await assert.rejects(() => U.createUpdater(mkUpdater({ ...base, fetch: stubFetch('v1.2.0', B('мусор'.repeat(50))) })).install(), /ZIP/);
  await assert.rejects(() => U.createUpdater(mkUpdater({ ...base, canInstall: false, fetch: stubFetch('v1.2.0', buildZip(goodItems('1.2.0'))) })).install(), /разработки/);
  await assert.rejects(() => U.createUpdater(mkUpdater({ ...base, fetch: stubFetch('v1.0.0', buildZip(goodItems('1.0.0'))) })).install(), /новой версии нет/);
  assert.strictEqual(quit, 0);
  assert.strictEqual(spawned, 0);
});

test('скрипт подмены (реальный PowerShell): файлы заменены, app зеркалится, откат при сбое не нужен, exe перезапущен', { skip: process.platform !== 'win32' }, async () => {
  const root = tmp();
  const install = path.join(root, 'Папка с пробелами');
  const stage = path.join(root, 'stage');
  const w = (base, rel, s) => { const p = path.join(base, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
  // установленная версия
  w(install, 'resources/app/VERSION', '1.0.0'); w(install, 'resources/app/old-only.js', 'old'); w(install, 'resources/app/index.html', 'old');
  w(install, 'locales/ru.pak', 'keep-me'); w(install, 'data/user.txt', 'mine');
  // новая версия; «exe» — cmd-файл, который пишет метку запуска
  const marker = path.join(root, 'started.txt');
  w(stage, 'resources/app/VERSION', '1.1.0'); w(stage, 'resources/app/index.html', 'new'); w(stage, 'app.cmd', `@echo started> "${marker}"\r\n`);
  const script = path.join(root, 'apply.ps1');
  fs.writeFileSync(script, '\ufeff' + U.relaunchScript(), 'utf8');
  const log = path.join(root, 'u.log');
  const dead = cp.spawn(process.execPath, ['-e', '0']); // уже завершающийся процесс, роль закрывающегося приложения
  await new Promise((r) => dead.on('exit', r));
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-ProcId', String(dead.pid),
    '-Stage', stage, '-Install', install, '-Exe', path.join(install, 'app.cmd'), '-Backup', path.join(root, 'backup'), '-Log', log];
  const r = cp.spawnSync('powershell.exe', args, { encoding: 'utf8', timeout: 90000 });
  assert.strictEqual(r.status, 0, r.stderr);
  const rd = (rel) => fs.readFileSync(path.join(install, ...rel.split('/')), 'utf8');
  assert.strictEqual(rd('resources/app/VERSION'), '1.1.0');
  assert.strictEqual(rd('resources/app/index.html'), 'new');
  assert.ok(!fs.existsSync(path.join(install, 'resources/app/old-only.js')), 'устаревший файл app удалён');
  assert.strictEqual(rd('locales/ru.pak'), 'keep-me');
  assert.strictEqual(rd('data/user.txt'), 'mine');
  assert.ok(fs.existsSync(path.join(install, 'app.cmd')));
  for (let i = 0; i < 40 && !fs.existsSync(marker); i++) await new Promise((x) => setTimeout(x, 250));
  assert.ok(fs.existsSync(marker), 'exe перезапущен');
  assert.match(fs.readFileSync(log, 'utf8'), /updated/);
  assert.ok(!fs.existsSync(stage), 'stage убран');
});

test('скрипт подмены: exe в архиве с новым именем — записан под старым, копия с новым именем убрана, запущен старый путь', { skip: process.platform !== 'win32' }, async () => {
  const root = tmp();
  const install = path.join(root, 'Спутники Земли');
  const stage = path.join(root, 'stage');
  const w = (base, rel, s) => { const p = path.join(base, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
  const marker = path.join(root, 'started.txt');
  w(install, 'resources/app/VERSION', '1.0.0'); w(install, 'Спутники Земли.cmd', `@echo old> "${marker}"\r\n`);
  const newCmd = `@echo new> "${marker}"\r\n`;
  w(stage, 'resources/app/VERSION', '1.1.0'); w(stage, 'Orbivia.cmd', newCmd);
  const script = path.join(root, 'apply.ps1');
  fs.writeFileSync(script, '﻿' + U.relaunchScript(), 'utf8');
  const log = path.join(root, 'u.log');
  const dead = cp.spawn(process.execPath, ['-e', '0']);
  await new Promise((r) => dead.on('exit', r));
  const r = cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-ProcId', String(dead.pid),
    '-Stage', stage, '-Install', install, '-Exe', path.join(install, 'Спутники Земли.cmd'), '-Backup', path.join(root, 'backup'), '-Log', log,
    '-NewExe', 'Orbivia.cmd'], { encoding: 'utf8', timeout: 90000 });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(install, 'Orbivia.cmd')), 'второго exe нет');
  assert.strictEqual(fs.readFileSync(path.join(install, 'Спутники Земли.cmd'), 'utf8'), newCmd, 'старое имя — новый exe');
  for (let i = 0; i < 40 && !(fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim()); i++) await new Promise((x) => setTimeout(x, 250));
  assert.strictEqual(fs.readFileSync(marker, 'utf8').trim(), 'new');
  assert.match(fs.readFileSync(log, 'utf8'), /exe copied: Orbivia\.cmd/);
});

const CRLF = String.fromCharCode(13, 10);
// Общая обвязка: запустить скрипт подмены над папками root/install и root/stage.
async function runScript(root, install, stage, exeName, { pid, extra = [] } = {}) {
  const script = path.join(root, 'apply.ps1');
  fs.writeFileSync(script, '﻿' + U.relaunchScript(), 'utf8');
  const log = path.join(root, 'u.log');
  if (!pid) { const dead = cp.spawn(process.execPath, ['-e', '0']); await new Promise((r) => dead.on('exit', r)); pid = dead.pid; }
  const r = cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-ProcId', String(pid),
    '-Stage', stage, '-Install', install, '-Exe', path.join(install, exeName), '-Backup', path.join(root, 'backup'), '-Log', log, ...extra],
  { encoding: 'utf8', timeout: 90000 });
  assert.strictEqual(r.status, 0, r.stderr);
  return fs.readFileSync(log, 'utf8');
}

test('скрипт подмены: сбой второго шага — откат и корня, и app; данные пользователя целы', { skip: process.platform !== 'win32' }, async () => {
  const root = tmp();
  const install = path.join(root, 'inst');
  const stage = path.join(root, 'stage');
  const w = (base, rel, s) => { const p = path.join(base, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
  w(install, 'resources/app/VERSION', '1.0.0'); w(install, 'lib.dll', 'old-dll'); w(install, 'app.cmd', '@exit' + CRLF); w(install, 'data/user.txt', 'mine');
  // в stage нет resources/app: первый шаг (корень) пройдёт, второй (app) — ошибка robocopy
  w(stage, 'lib.dll', 'new-dll'); w(stage, 'new-only.dll', 'x');
  const log = await runScript(root, install, stage, 'app.cmd');
  const rd = (rel) => fs.readFileSync(path.join(install, ...rel.split('/')), 'utf8');
  assert.match(log, /rollback/);
  assert.strictEqual(rd('lib.dll'), 'old-dll', 'среда Electron откатилась');
  assert.ok(!fs.existsSync(path.join(install, 'new-only.dll')), 'новые файлы корня убраны');
  assert.strictEqual(rd('resources/app/VERSION'), '1.0.0');
  assert.strictEqual(rd('data/user.txt'), 'mine');
  assert.doesNotMatch(log, /updated/);
});

test('скрипт подмены: программа не закрылась — файлы не трогаются', { skip: process.platform !== 'win32' }, async () => {
  const root = tmp();
  const install = path.join(root, 'inst');
  const stage = path.join(root, 'stage');
  const w = (base, rel, s) => { const p = path.join(base, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
  w(install, 'resources/app/VERSION', '1.0.0'); w(install, 'app.cmd', '@exit' + CRLF);
  w(stage, 'resources/app/VERSION', '1.1.0');
  const alive = cp.spawn(process.execPath, ['-e', 'setTimeout(()=>{},20000)']);
  try {
    const log = await runScript(root, install, stage, 'app.cmd', { pid: alive.pid, extra: ['-WaitSec', '1'] });
    assert.match(log, /still running, update skipped/);
    assert.strictEqual(fs.readFileSync(path.join(install, 'resources', 'app', 'VERSION'), 'utf8'), '1.0.0');
  } finally { alive.kill(); }
});
