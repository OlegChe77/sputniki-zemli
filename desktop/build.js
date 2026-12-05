'use strict';
// Сборка: dist/Orbivia/ (exe + resources/app без asar) и dist/Orbivia-<версия>.zip.
// Запуск: node build.js   (из папки desktop; зависимости: npm install)
const fs = require('fs');
const path = require('path');
const { zipDirectory } = require('./zip');

const DESKTOP = __dirname;
const ROOT = path.join(DESKTOP, '..');
const DIST = path.join(ROOT, 'dist');
const NAME = 'Orbivia';
const KEEP_LOCALES = new Set(['en-US.pak', 'ru.pak']);
// Что из корня проекта попадает в программу. Добавляя в проект новые файлы (не вложенные в vendor/) — допишите сюда.
const ROOT_ITEMS = ['index.html', 'i18n.js', 'horizons.js', 'earth-tiles.js', 'VERSION', 'vendor'];
const DESKTOP_ITEMS = ['main.js', 'preload.js', 'updater.js', 'server.js', 'zip.js', 'spacetrack.js', 'nasa.js', 'icon.png'];

const version = fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();
if (!/^\d+(\.\d+){1,3}$/.test(version)) throw new Error('VERSION должен быть вида 1.0.0, а не «' + version + '»');

// package.json разработки держим в согласии с VERSION.
const devPkgPath = path.join(DESKTOP, 'package.json');
const devPkg = JSON.parse(fs.readFileSync(devPkgPath, 'utf8'));
if (devPkg.version !== version) {
  devPkg.version = version;
  fs.writeFileSync(devPkgPath, JSON.stringify(devPkg, null, 2) + '\n');
}

const rm = (p) => fs.rmSync(p, { recursive: true, force: true });

async function main() {
  const { packager } = require('@electron/packager');
  const electronVersion = require('electron/package.json').version;
  const stage = path.join(DIST, '.stage');
  const packOut = path.join(DIST, '.pack');
  const outDir = path.join(DIST, NAME);
  const zipPath = path.join(DIST, `${NAME}-${version}.zip`);
  rm(stage); rm(packOut); rm(outDir);
  fs.mkdirSync(stage, { recursive: true });

  // Встроенный набор TLE (vendor/tle) — первый запуск без кэша и без CelesTrak всё равно с объектами.
  console.log('набор TLE…');
  await require('./tools/tle-snapshot').main();
  const snapT = Date.parse((/^# \S+ (\S+)/.exec(fs.readFileSync(path.join(ROOT, 'vendor', 'tle', 'active.txt'), 'utf8')) || [])[1]);
  const snapD = (Date.now() - snapT) / 864e5;
  if (!(snapD < 30)) console.warn(`ВНИМАНИЕ: набор TLE старый (${Math.round(snapD)} сут) — обновить кэш программы или дождаться CelesTrak`);

  for (const it of ROOT_ITEMS) {
    const src = path.join(ROOT, it);
    if (!fs.existsSync(src)) throw new Error('нет ' + src);
    fs.cpSync(src, path.join(stage, it), { recursive: true });
  }
  for (const it of DESKTOP_ITEMS) fs.copyFileSync(path.join(DESKTOP, it), path.join(stage, it));
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({
    name: devPkg.name, productName: NAME, version, description: devPkg.description, author: NAME, main: 'main.js',
  }, null, 2) + '\n');

  console.log('electron', electronVersion, '→ упаковка…');
  const [built] = await packager({
    dir: stage,
    out: packOut,
    name: NAME,
    platform: 'win32',
    arch: 'x64',
    electronVersion,
    asar: false,
    prune: false,
    overwrite: true,
    icon: path.join(DESKTOP, 'icon.ico'),
    appVersion: version,
    win32metadata: { CompanyName: NAME, ProductName: NAME, FileDescription: NAME, OriginalFilename: NAME + '.exe' },
  });

  // Лишние языки Chromium убираем (≈40 МБ).
  const loc = path.join(built, 'locales');
  if (fs.existsSync(loc)) for (const f of fs.readdirSync(loc)) if (!KEEP_LOCALES.has(f)) fs.unlinkSync(path.join(loc, f));

  fs.renameSync(built, outDir);
  rm(packOut); rm(stage);

  const n = zipDirectory(outDir, NAME, zipPath);
  const mb = (fs.statSync(zipPath).size / 1048576).toFixed(1);
  console.log(`готово: ${outDir}\n        ${zipPath} (${n} записей, ${mb} МБ)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
