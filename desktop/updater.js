'use strict';
// Самообновление: сверка VERSION с последним релизом на GitHub, загрузка ZIP, подмена файлов программы
// после выхода и перезапуск. Образец — updater.py из «Окна в мир». Только встроенные модули Node;
// electron сюда не подключается (всё внешнее передаётся в createUpdater), поэтому логика проверяется юнит-тестом.
const fs = require('fs');
const path = require('path');
const { readEntries, readEntry } = require('./zip');

// ---- единственное место, где задаётся репозиторий релизов ----
const GITHUB_REPO = 'OlegChe77/sputniki-zemli';

const UA = 'sputniki-zemli-updater';
const TAG_RE = /^v?(\d{1,4}(?:\.\d{1,4}){0,3})$/;
// Первые компоненты путей внутри папки программы, которые обновление не трогает.
const KEEP = new Set(['data']);
// Без этих файлов архив считается чужим/битым.
const REQUIRED = ['resources/app/index.html', 'resources/app/VERSION', 'resources/app/main.js'];
// Сколько держать результат сверки: повторные check() без force за это время в сеть не ходят.
const CHECK_TTL = 15 * 60 * 1000;
const MAX_ZIP = 600 * 1024 * 1024;
const MAX_UNPACKED = 1500 * 1024 * 1024;

const apiUrl = (repo) => `https://api.github.com/repos/${repo}/releases/latest`;
const downloadPrefix = (repo) => `https://github.com/${repo}/releases/download/`;

/** 'v1.2.3' → [1,2,3]; null, если это не номер версии. */
function parseVersion(s) {
  const m = TAG_RE.exec(String(s == null ? '' : s).trim());
  return m ? m[1].split('.').map(Number) : null;
}

/** -1 / 0 / 1; непонятная версия считается самой старой. */
function compareVersions(a, b) {
  const x = parseVersion(a) || [], y = parseVersion(b) || [];
  if (!x.length && !y.length) return 0;
  if (!x.length) return -1;
  if (!y.length) return 1;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

function readVersionFile(dir) {
  try {
    const v = fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim();
    return parseVersion(v) ? v : '0';
  } catch { return '0'; }
}

/** Из тела релиза («## Что нового» или «## What's new») — пункты списка, коротко, по строке. Нет раздела — пусто. */
function newsFromBody(body) {
  const sec = /^#+[ \t]*(?:Что нового|What['’]s new)[ \t]*$([\s\S]*?)(?=^#+[ \t]|(?![\s\S]))/im.exec(String(body || ''));
  const out = [];
  for (const line of (sec ? sec[1] : '').split(/\r?\n/)) {
    const m = /^\s*[-*]\s+(.+)/.exec(line);
    if (!m) continue;
    let t = m[1].trim();
    const b = /^\*\*(.+?)\*\*/.exec(t);
    t = b ? b[1] : t.split(/[:.]\s|[:.]$/)[0];
    t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/^[ :.]+|[ :.]+$/g, '');
    if (t) out.push(t.slice(0, 80));
  }
  return out.slice(0, 8);
}

/**
 * Разбирает список записей ZIP: [{entry, rel}], где rel — путь внутри папки программы (с '/').
 * Единственная верхняя папка архива снимается; опасные пути и пропускаемое отсекаются.
 */
function planUpdate(entries) {
  const files = entries.filter((e) => !e.isDir);
  if (!files.length) throw new Error('архив пуст');
  if (files.reduce((s, e) => s + e.size, 0) > MAX_UNPACKED) throw new Error('архив распаковывается в слишком большой объём');
  const norm = (n) => n.replace(/\\/g, '/');
  const firsts = new Set(files.map((e) => norm(e.name).split('/')[0]));
  const strip = firsts.size === 1 && files.every((e) => norm(e.name).includes('/'));
  const out = [];
  for (const e of files) {
    let rel = norm(e.name);
    if (strip) rel = rel.slice(rel.indexOf('/') + 1);
    const parts = rel.split('/');
    if (rel.startsWith('/') || parts.some((p) => !p || p === '.' || p === '..' || p.includes(':') || p.includes('\0'))) {
      throw new Error('опасный путь в архиве: ' + e.name.slice(0, 80));
    }
    if (KEEP.has(parts[0])) continue;
    out.push({ entry: e, rel });
  }
  const have = new Set(out.map((o) => o.rel));
  for (const need of REQUIRED) if (!have.has(need)) throw new Error('в архиве нет ' + need);
  return out;
}

/** Распаковывает план в пустую папку stage. */
function extractPlan(zipBuf, plan, stage) {
  fs.rmSync(stage, { recursive: true, force: true });
  const root = path.resolve(stage);
  for (const { entry, rel } of plan) {
    const dst = path.resolve(root, ...rel.split('/'));
    if (!dst.startsWith(root + path.sep)) throw new Error('путь вне папки: ' + rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, readEntry(zipBuf, entry));
  }
}

/** Текст PowerShell-скрипта подмены. Параметры — через param(), в текст ничего не подставляется. */
function relaunchScript() {
  return `param([int]$ProcId,[string]$Stage,[string]$Install,[string]$Exe,[string]$Backup,[string]$Log,[string]$NewExe,[int]$WaitSec = 60)
$ErrorActionPreference = 'Continue'
function W($m) { try { Add-Content -LiteralPath $Log -Value ((Get-Date -Format s) + ' ' + $m) -Encoding UTF8 } catch {} }
function RC($src, $dst, $mode, $xd) {
  $a = @($src, $dst, $mode, '/IS', '/IT', '/R:10', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP')
  if ($xd) { $a += @('/XD', $xd) }
  & robocopy @a | Out-Null
  return $LASTEXITCODE
}
W "start, wait pid $ProcId"
try { Wait-Process -Id $ProcId -Timeout $WaitSec -ErrorAction SilentlyContinue } catch {}
Start-Sleep -Seconds 1
$app = Join-Path $Install 'resources\\app'
$stApp = Join-Path $Stage 'resources\\app'
$ok = $false; $copied = $false
try {
  if (Get-Process -Id $ProcId -ErrorAction SilentlyContinue) {
    # программа не закрылась (зависла): в занятые файлы не пишем, обновление пропускаем
    W 'process still running, update skipped'
  } else {
    # резервная копия всей папки программы (кроме данных пользователя): откат — обоих шагов
    if (Test-Path -LiteralPath $Backup) { Remove-Item -LiteralPath $Backup -Recurse -Force }
    $b = RC $Install $Backup '/MIR' 'data'
    if ($b -ge 8) { W "backup failed: $b" } else {
      $copied = $true
      $c1 = RC $Stage $Install '/E' $stApp
      $c2 = RC $stApp $app '/MIR' $null
      W "robocopy: $c1 / $c2"
      $ok = ($c1 -lt 8) -and ($c2 -lt 8)
      # exe в архиве назван иначе (переименование программы): новый exe пишем под старым именем (его запускает
      # пользователь), копию с новым именем убираем — иначе два exe по ~240 МБ
      if ($ok -and $NewExe -and ($NewExe -ne (Split-Path -Leaf $Exe))) {
        $ne = Join-Path $Install $NewExe
        if (Test-Path -LiteralPath $ne) {
          try { Copy-Item -LiteralPath $ne -Destination $Exe -Force; Remove-Item -LiteralPath $ne -Force; W ('exe copied: ' + $NewExe) }
          catch { W ('exe copy failed: ' + $_); $ok = $false }
        }
      }
    }
  }
} catch { W ('exception: ' + $_); $ok = $false }
if ($copied -and -not $ok) {
  W 'error, rollback'
  $r = RC $Backup $Install '/MIR' 'data'
  W "rollback: $r"
}
if ($ok) { W 'updated' }
try { Start-Process -FilePath $Exe -WorkingDirectory $Install } catch { W ('start failed: ' + $_) }
Start-Sleep -Seconds 2
foreach ($d in @($Stage, $Backup)) { try { Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue } catch {} }
`;
}

/**
 * opts:
 *  repo        'владелец/репозиторий' (по умолчанию GITHUB_REPO)
 *  appRoot     папка с VERSION (в собранной программе — resources/app)
 *  installDir  папка с exe (куда ставится обновление)
 *  exePath     путь к exe для перезапуска
 *  dataDir     рабочая папка обновления (userData/update)
 *  fetch       fetch-совместимая функция
 *  spawn       child_process.spawn-совместимая функция
 *  quit        вызывается, когда всё готово и приложение надо закрыть
 *  canInstall  false в режиме разработки
 *  pid, log
 *  now         часы для теста (по умолчанию Date.now)
 */
function createUpdater(opts) {
  const repo = opts.repo || GITHUB_REPO;
  const log = opts.log || (() => {});
  const doFetch = opts.fetch || globalThis.fetch;
  const version = readVersionFile(opts.appRoot);
  let release = null;
  let busy = false;
  // Одна сверка на запуск: и main.js, и страница зовут check() почти одновременно, а лимит GitHub API
  // без ключа — 60 запросов в час. Идущий запрос отдаётся всем; готовый результат — CHECK_TTL.
  let pending = null, last = null, lastAt = 0;
  const now = opts.now || Date.now;

  /** check() — из кэша, если сверка была меньше CHECK_TTL назад; check({force: true}) — заново (ручная проверка). */
  function check(o) {
    const force = !!(o && o.force);
    if (pending) return pending;
    if (!force && lastAt && now() - lastAt < CHECK_TTL) return Promise.resolve(last);
    pending = fetchLatest().then((r) => { last = r; lastAt = now(); pending = null; return r; });
    return pending;
  }

  async function fetchLatest() {
    try {
      const res = await doFetch(apiUrl(repo), {
        headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) { log('update check: HTTP', res.status); return null; }
      const rel = await res.json();
      const tag = String(rel.tag_name || '');
      if (!parseVersion(tag)) { log('update check: bad tag', tag.slice(0, 40)); return null; }
      const latest = tag.replace(/^v/, '');
      if (compareVersions(latest, version) <= 0) { release = null; log('update check: up to date', latest); return null; }
      // Скачиваем только файл релиза нашего репозитория.
      const asset = (rel.assets || []).find((a) => /\.zip$/i.test(String(a.name || '')) &&
        String(a.browser_download_url || '').startsWith(downloadPrefix(repo)));
      if (!asset) { log('update check: no zip asset in release', tag); return null; }
      release = { version: latest, url: asset.browser_download_url, size: asset.size || 0 };
      log('update check: available', latest);
      return { version: latest, notes: newsFromBody(rel.body).join('\n') };
    } catch (e) {
      log('update check failed:', e && e.message);
      return null;
    }
  }

  async function download(rel, onProgress) {
    const res = await doFetch(rel.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15 * 60 * 1000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('content-length')) || rel.size || 0;
    if (total > MAX_ZIP) throw new Error('архив слишком большой');
    const chunks = [];
    let got = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (got > MAX_ZIP) throw new Error('архив слишком большой');
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.length));
      onProgress({ stage: 'download', received: got, total, percent: total ? Math.min(100, Math.round(got * 100 / total)) : null });
    }
    return Buffer.concat(chunks);
  }

  async function install(onProgress = () => {}) {
    if (!opts.canInstall) throw new Error('обновление недоступно в режиме разработки');
    if (busy) throw new Error('обновление уже идёт');
    busy = true;
    try {
      if (!release && !(await check({ force: true }))) throw new Error('новой версии нет');
      const rel = release;
      const buf = await download(rel, onProgress);

      onProgress({ stage: 'unpack', percent: null });
      const plan = planUpdate(readEntries(buf));
      const stage = path.join(opts.dataDir, 'stage');
      fs.mkdirSync(opts.dataDir, { recursive: true });
      extractPlan(buf, plan, stage);
      const inside = readVersionFile(path.join(stage, 'resources', 'app'));
      // exe в корне архива (если он один): при смене имени программы скрипт запишет его и под старым именем
      const exes = plan.filter((p) => !p.rel.includes('/') && /\.exe$/i.test(p.rel));
      const newExe = exes.length === 1 ? exes[0].rel : '';
      if (inside !== rel.version) throw new Error(`версия в архиве (${inside}) не совпадает с релизом (${rel.version})`);
      // Права на запись в папку программы — проверяем до закрытия приложения.
      const probe = path.join(opts.installDir, '.write-test');
      try { fs.writeFileSync(probe, ''); fs.unlinkSync(probe); }
      catch { throw Object.assign(new Error('нет прав на запись в папку программы: ' + opts.installDir), { code: 'NOWRITE' }); }

      onProgress({ stage: 'apply', percent: 100 });
      const script = path.join(opts.dataDir, 'apply-update.ps1');
      fs.writeFileSync(script, '\ufeff' + relaunchScript(), 'utf8');
      const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const child = opts.spawn(ps, [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script,
        '-ProcId', String(opts.pid || process.pid),
        '-Stage', stage, '-Install', opts.installDir, '-Exe', opts.exePath,
        '-Backup', path.join(opts.dataDir, 'backup'), '-Log', path.join(opts.dataDir, 'update.log'),
        ...(newExe ? ['-NewExe', newExe] : []),
      ], { detached: true, stdio: 'ignore', windowsHide: true });
      if (child && child.unref) child.unref();
      log('update', rel.version, 'staged, restarting');
      if (opts.quit) opts.quit();
    } finally {
      busy = false;
    }
  }

  return { version, check, install };
}

module.exports = {
  GITHUB_REPO, KEEP, REQUIRED, CHECK_TTL,
  parseVersion, compareVersions, readVersionFile, newsFromBody, planUpdate, extractPlan, relaunchScript, createUpdater,
};
