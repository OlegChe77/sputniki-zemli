'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const arg = process.argv.find((a) => a.startsWith('--app-version='));
const version = arg ? arg.slice('--app-version='.length) : '0';

// Контракт с интерфейсом:
//   appUpdater.version          — текущая версия (строка)
//   appUpdater.check()          — Promise<null | {version, notes}>; null: новой версии нет или нет сети
//                                 повтор в течение 15 мин — из кэша; check({force: true}) — ручная проверка заново
//   appUpdater.install()        — Promise<void>; скачивает релиз, закрывает программу, подменяет файлы, запускает заново
//   appUpdater.onProgress(cb)   — cb({stage: 'download'|'unpack'|'apply', received, total, percent}); возвращает функцию отписки
//   appUpdater.onAvailable(cb)  — cb({version, notes}) один раз после фоновой проверки при запуске (необязательно)
contextBridge.exposeInMainWorld('appUpdater', {
  version,
  check: (o) => ipcRenderer.invoke('updater:check', !!(o && o.force)),
  install: () => ipcRenderer.invoke('updater:install'),
  onProgress(cb) {
    if (typeof cb !== 'function') return () => {};
    const h = (_e, p) => cb(p);
    ipcRenderer.on('updater:progress', h);
    return () => ipcRenderer.removeListener('updater:progress', h);
  },
  onAvailable(cb) {
    if (typeof cb !== 'function') return () => {};
    const h = (_e, p) => cb(p);
    ipcRenderer.on('updater:available', h);
    return () => ipcRenderer.removeListener('updater:available', h);
  },
});

// Источники данных (ответ всегда {ok, ...}; пароль обратно в страницу не возвращается):
//   appSpaceTrack.status() / login(user, pass, remember) / logout() / catalog()
//   appNasa.horizons({id, start, stop, stepMin}) → {ok, text} — таблица векторов JPL Horizons
contextBridge.exposeInMainWorld('appSpaceTrack', {
  status: () => ipcRenderer.invoke('st:status'),
  login: (u, p, remember) => ipcRenderer.invoke('st:login', String(u), String(p), !!remember),
  logout: () => ipcRenderer.invoke('st:logout'),
  catalog: () => ipcRenderer.invoke('st:catalog'),
});
// Файловый кэш (копия IndexedDB, не зависит от порта/origin): appCache.get(key) → значение | null; set(key, value|null)
contextBridge.exposeInMainWorld('appCache', {
  get: async (k) => { const r = await ipcRenderer.invoke('cache:get', String(k)); return r && r.ok ? r.value : null; },
  set: async (k, v) => { const r = await ipcRenderer.invoke('cache:set', String(k), v); if (!r || !r.ok) throw new Error((r && r.error) || 'cache'); },
});
contextBridge.exposeInMainWorld('appNasa', {
  horizons: (req) => ipcRenderer.invoke('nasa:horizons', { id: String(req.id), start: +req.start, stop: +req.stop, stepMin: +req.stepMin }),
});
