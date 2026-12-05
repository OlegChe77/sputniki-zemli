'use strict';
const { app, BrowserWindow, Menu, shell, ipcMain, net, safeStorage, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { startServer } = require('./server');
const { createUpdater } = require('./updater');
const { createSpaceTrack } = require('./spacetrack');
const { createNasa } = require('./nasa');

// Корень программы: в собранном виде index.html лежит рядом с main.js (resources/app), при запуске из desktop/ — на уровень выше.
const ROOT = fs.existsSync(path.join(__dirname, 'index.html')) ? __dirname : path.join(__dirname, '..');
const DEV = !app.isPackaged;
const BG = '#02040a';

// Данные (IndexedDB-кэш CelesTrak, логи, файлы обновления) — в постоянной папке пользователя, не рядом с программой.
// Имя папки фиксированное, ASCII: не зависит от названия exe.
app.setPath('userData', path.join(app.getPath('appData'), 'sputniki-zemli'));
const USER_DATA = app.getPath('userData');
const LOG_FILE = path.join(USER_DATA, 'main.log');
const PORT_FILE = path.join(USER_DATA, 'port.txt');

function log(...a) {
  const line = new Date().toISOString() + ' [' + process.pid + '] ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n';
  try { fs.mkdirSync(USER_DATA, { recursive: true }); fs.appendFileSync(LOG_FILE, line); } catch { /* журнал не критичен */ }
}

// WebGL на видеокарте: аппаратное ускорение не отключаем, обход чёрного списка драйверов для старых карт.
// Если с обходом видеокарта падала (GPU_SAFE_FILE свежее 3 суток) — чёрный список Chromium не обходим.
const GPU_SAFE_FILE = path.join(USER_DATA, 'gpu-safe.txt');
const GPU_SAFE = (() => { try { return Date.now() - fs.statSync(GPU_SAFE_FILE).mtimeMs < 3 * 864e5; } catch { return false; } })();
if (!GPU_SAFE) app.commandLine.appendSwitch('ignore-gpu-blocklist');
// Нет видеокарты/драйвера (виртуальная машина, удалённый рабочий стол, Windows Sandbox) — WebGL на процессоре (SwiftShader).
// Это только запасной путь: при рабочей видеокарте Chromium его не берёт. Без флага Chromium 137+ запасной WebGL не даёт.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

// Один экземпляр.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win = null;
let origin = '';
let updater = null;
let srv = null;

// Второй запуск не открывает своё окно (и свой сервер), а показывает уже открытое.
app.on('second-instance', () => {
  log('second instance -> focus');
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.focus();
  }
});

function readPort() {
  try { const p = parseInt(fs.readFileSync(PORT_FILE, 'utf8'), 10); return p > 1024 && p < 65536 ? p : 0; } catch { return 0; }
}

/** Порты прошлых origin, у которых есть кэш IndexedDB, — от большего кэша к меньшему. */
function cachedPorts() {
  const dir = path.join(USER_DATA, 'IndexedDB');
  const size = (d) => { try { return fs.readdirSync(d).reduce((s, f) => s + fs.statSync(path.join(d, f)).size, 0); } catch { return 0; } };
  try {
    return fs.readdirSync(dir)
      .map((n) => /^http_127\.0\.0\.1_(\d+)\.indexeddb\.leveldb$/.exec(n))
      .filter(Boolean)
      .map((m) => ({ port: +m[1], size: size(path.join(dir, m[0])) }))
      .filter((x) => x.port > 1024 && x.port < 65536)
      .sort((a, b) => b.size - a.size)
      .map((x) => x.port);
  } catch { return []; }
}

function isHttps(u) {
  try { return new URL(u).protocol === 'https:'; } catch { return false; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: BG,
    title: 'Orbivia',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: ['--app-version=' + updater.version],
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => { win.show(); log('window shown'); });
  win.on('closed', () => { win = null; });

  // Внешние ссылки — в системный браузер, только https; внутри окна остаёмся на своём адресе.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttps(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin + '/')) {
      e.preventDefault();
      if (isHttps(url)) shell.openExternal(url);
    }
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (DEV && input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
  });
  // Страница упала (сбой драйвера, нехватка памяти) — перезагружаем, но не больше 2 раз за 2 минуты: иначе пустое окно.
  const crashes = [];
  win.webContents.on('render-process-gone', (_e, d) => {
    log('renderer gone', d);
    if (d.reason === 'clean-exit' || !win || win.isDestroyed()) return;
    const t = Date.now();
    while (crashes.length && t - crashes[0] > 120000) crashes.shift();
    crashes.push(t);
    if (crashes.length <= 2) setTimeout(() => { if (win && !win.isDestroyed()) win.reload(); }, 1000);
    else log('renderer: too many crashes, no reload');
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => log('load failed', code, desc, url));

  win.loadURL(origin + '/index.html');
}

/** IPC только от своей страницы (свой origin). */
function trusted(e) {
  try { return !!origin && String(e.senderFrame && e.senderFrame.url).startsWith(origin + '/'); } catch { return false; }
}

// Видеокарта упала дважды за сессию при обходе чёрного списка — перезапуск без обхода (на 3 суток).
let gpuCrashes = 0;
app.on('child-process-gone', (_e, d) => {
  if (d.type !== 'GPU') return;
  log('gpu gone', d);
  if (d.reason === 'clean-exit' || GPU_SAFE || ++gpuCrashes < 2) return;
  try { fs.writeFileSync(GPU_SAFE_FILE, new Date().toISOString()); } catch { /* ignore */ }
  log('gpu: relaunch without ignore-gpu-blocklist');
  app.relaunch();
  app.exit(0);
});

function setupUpdater() {
  updater = createUpdater({
    appRoot: ROOT,
    installDir: path.dirname(process.execPath),
    exePath: process.execPath,
    dataDir: path.join(USER_DATA, 'update'),
    fetch: (url, o) => net.fetch(url, o),
    spawn,
    pid: process.pid,
    canInstall: !DEV,
    log,
    quit: () => { setTimeout(() => app.exit(0), 300); },
  });
  ipcMain.handle('updater:check', (e, force) => (trusted(e) ? updater.check({ force: force === true }) : null));
  ipcMain.handle('updater:install', async (e) => {
    if (!trusted(e)) throw new Error('denied');
    try {
      await updater.install((p) => { if (!e.sender.isDestroyed()) e.sender.send('updater:progress', p); });
    } catch (err) {
      log('install failed:', err && err.message);
      // код ошибки (NOWRITE — папка в Program Files) — в начале текста: через IPC доходит только message
      throw new Error((err && err.code ? '[' + err.code + '] ' : '') + String((err && err.message) || err));
    }
  });
}

// Свои источники данных: Space-Track (вход пользователя) и NASA/JPL Horizons. Запросы идут отсюда, а не из страницы:
// у обоих серверов нет CORS. В ответ интерфейсу — {ok, ...}: свойства ошибок через IPC не доезжают.
function setupSources() {
  const guard = (fn) => async (e, ...a) => {
    if (!trusted(e)) return { ok: false, code: 'DENIED', error: 'denied' };
    try { return { ok: true, ...(await fn(...a)) }; }
    catch (err) { return { ok: false, code: err && err.code || 'ERR', error: String((err && err.message) || err), waitMs: err && err.waitMs, key: err && err.key, arg: err && err.arg }; }
  };
  const st = createSpaceTrack({
    dir: USER_DATA, safe: safeStorage, log,
    post: async (url, body) => {
      const r = await net.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(180000) });
      return { status: r.status, text: await r.text() };
    },
  });
  ipcMain.handle('st:status', guard(async () => ({ status: st.status() })));
  ipcMain.handle('st:login', guard(async (u, p, remember) => ({ status: await st.login(u, p, !!remember) })));
  ipcMain.handle('st:logout', guard(async () => ({ status: st.logout() })));
  ipcMain.handle('st:catalog', guard(async () => ({ text: await st.catalog() })));
  // Файловый кэш: копия IndexedDB страницы, не зависит от порта (origin). Ключи вида g:active, st:gp, h:-170.
  const CACHE_DIR = path.join(USER_DATA, 'data-cache'); // не 'cache': в Windows это та же папка, что Chromium-овская 'Cache'
  const cacheFile = (k) => {
    if (typeof k !== 'string' || !/^[a-z]{1,4}:[A-Za-z0-9._-]{1,64}$/.test(k)) { const e = new Error('bad key'); e.code = 'BAD_KEY'; throw e; }
    return path.join(CACHE_DIR, k.replace(':', '_') + '.json');
  };
  ipcMain.handle('cache:get', guard(async (k) => {
    try { return { value: JSON.parse(await fs.promises.readFile(cacheFile(k), 'utf8')) }; }
    catch (e) { if (e.code === 'BAD_KEY') throw e; return { value: null }; }
  }));
  ipcMain.handle('cache:set', guard(async (k, v) => {
    const f = cacheFile(k);
    if (v == null) { await fs.promises.rm(f, { force: true }); return {}; }
    const s = JSON.stringify(v);
    if (s.length > 64 * 1024 * 1024) throw new Error('too big');
    await fs.promises.mkdir(CACHE_DIR, { recursive: true });
    const tmp = f + '.' + process.pid + '.tmp';
    await fs.promises.writeFile(tmp, s);
    await fs.promises.rename(tmp, f);
    return {};
  }));
  const nasa = createNasa({ fetch: (url, o) => net.fetch(url, o), log });
  ipcMain.handle('nasa:horizons', guard(async (req) => ({ text: await nasa.horizons(req) })));
}

// Ярлык на рабочем столе: ставится один раз, при первом запуске (установки нет — программа из ZIP).
// Удалил пользователь — не возвращаем. Ярлык остался, а exe переехал (папку перенесли) — переводим ярлык на новый exe.
// Запуск прямо из архива (exe во временной папке) ярлык не ставит: та папка исчезнет.
const SHORTCUT_FLAG = path.join(USER_DATA, 'shortcut.txt');
function desktopShortcut() {
  if (process.platform !== 'win32' || DEV) return;
  const exe = process.execPath;
  const tmp = path.resolve(app.getPath('temp')).toLowerCase() + path.sep;
  if (exe.toLowerCase().startsWith(tmp)) { log('shortcut skip: temp', exe); return; }
  let lnk;
  try { lnk = path.join(app.getPath('desktop'), 'Orbivia.lnk'); } catch (e) { log('shortcut: no desktop', e.message); return; }
  const opts = { target: exe, cwd: path.dirname(exe), icon: exe, iconIndex: 0, description: 'Orbivia' };
  try {
    if (!fs.existsSync(SHORTCUT_FLAG)) {
      let same = false;
      try { same = path.resolve(shell.readShortcutLink(lnk).target).toLowerCase() === exe.toLowerCase(); } catch { /* ярлыка нет */ }
      if (!same && !shell.writeShortcutLink(lnk, 'create', opts) && !shell.writeShortcutLink(lnk, 'replace', opts)) throw new Error('writeShortcutLink failed');
      fs.mkdirSync(USER_DATA, { recursive: true });
      fs.writeFileSync(SHORTCUT_FLAG, exe);
      log('shortcut created', lnk);
    } else if (fs.existsSync(lnk)) {
      const t = shell.readShortcutLink(lnk).target;
      if (t && !fs.existsSync(t)) { shell.writeShortcutLink(lnk, 'update', opts); fs.writeFileSync(SHORTCUT_FLAG, exe); log('shortcut retargeted', t, '->', exe); }
    }
  } catch (e) { log('shortcut error', e.message); }
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  desktopShortcut();
  // Странице не нужны ни камера, ни геолокация, ни уведомления: всё запрещаем (по умолчанию Electron многое разрешает молча).
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => { log('permission denied', perm); cb(false); });
  session.defaultSession.setPermissionCheckHandler(() => false);
  setupUpdater();
  setupSources();
  const saved = readPort();
  srv = await startServer(ROOT, saved, { fallbackPorts: cachedPorts(), log });
  origin = `http://127.0.0.1:${srv.port}`;
  // Порт запоминаем: origin не должен меняться между запусками, иначе IndexedDB-кэш не найдётся.
  // Запасной порт (основной так и не освободился) не запоминаем: в следующий раз — снова основной, с его кэшем.
  if (!saved || srv.usedPreferred) {
    try { fs.writeFileSync(PORT_FILE + '.tmp', String(srv.port)); fs.renameSync(PORT_FILE + '.tmp', PORT_FILE); } catch { /* ignore */ }
  }
  log('start', { version: updater.version, gpuSafe: GPU_SAFE, port: srv.port, savedPort: saved, root: ROOT, packaged: app.isPackaged, userData: USER_DATA });
  createWindow();

  // Фоновая сверка версии; результат интерфейс получает и событием, и через appUpdater.check()
  // (тот же запрос или его результат — updater.check() сам не ходит в сеть дважды).
  setTimeout(async () => {
    const info = await updater.check();
    if (info && win && !win.isDestroyed()) win.webContents.send('updater:available', info);
  }, 4000);
});

app.on('window-all-closed', () => app.quit());
// Порт освобождаем сразу, не дожидаясь конца процесса: следующий запуск получит тот же порт.
app.on('will-quit', () => { if (srv) srv.close(); });
