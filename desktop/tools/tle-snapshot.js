'use strict';
// Набор TLE на случай «нет кэша и нет сети» (vendor/tle/<группа>.txt) и он же — зеркало CelesTrak (ветка tle на GitHub).
// Формат файла: первая строка «# <источник> <время ISO>», дальше TLE как у CelesTrak.
// Группы берутся из index.html (GROUPS и CAT_GROUPS), чтобы списки не разъехались.
//
//   node tools/tle-snapshot.js                  → vendor/tle/: CelesTrak, иначе зеркало, иначе свежий кэш программы
//   node tools/tle-snapshot.js --out DIR --net-only   → только CelesTrak (для GitHub Actions); неудачная группа не трогается
//
// Правило CelesTrak: одну группу не чаще раза в 2 часа — скрипт запускать при сборке / по расписанию, не в цикле.
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.join(__dirname, '..', '..');
const CT = 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=tle&GROUP=';
const MIRROR = 'https://raw.githubusercontent.com/OlegChe77/sputniki-zemli/tle/';

function groups() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const g = /const GROUPS = (\[[^\]]*\]);/.exec(html), c = /const CAT_GROUPS = (\{[^\n]*\});/.exec(html);
  if (!g || !c) throw new Error('в index.html не найдены GROUPS / CAT_GROUPS');
  const list = Function('return ' + g[1])();
  for (const a of Object.values(Function('return ' + c[1])())) list.push(...a);
  return [...new Set(list)];
}

const isTLE = (t) => /^1 \d/m.test(t) && /^2 \d/m.test(t);
const body = (t) => t.replace(/\r/g, '').split('\n').filter((l) => !l.startsWith('#')).join('\n').trim() + '\n';

async function get(url, ms) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': 'Orbivia-tle-snapshot' } });
    const text = await r.text();
    if (!r.ok || !isTLE(text)) throw new Error('HTTP ' + r.status + ' ' + text.slice(0, 80).replace(/\s+/g, ' '));
    return text;
  } finally { clearTimeout(t); }
}

// кэш программы (%APPDATA%\sputniki-zemli\data-cache\g_<группа>.json) — настоящая папка и её копия, если сборку запускают из пакета MSIX
function cacheDirs() {
  const ad = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const la = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const out = [path.join(ad, 'sputniki-zemli', 'data-cache')];
  try { for (const p of fs.readdirSync(path.join(la, 'Packages'))) out.push(path.join(la, 'Packages', p, 'LocalCache', 'Roaming', 'sputniki-zemli', 'data-cache')); } catch { /* нет */ }
  return out.filter((d) => fs.existsSync(d));
}
function fromCache(g) {
  let best = null;
  for (const d of cacheDirs()) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(d, 'g_' + g + '.json'), 'utf8'));
      if (typeof j.text === 'string' && isTLE(j.text) && Number.isFinite(j.time) && (!best || j.time > best.time)) best = j;
    } catch { /* нет файла */ }
  }
  return best;
}

async function main() {
  const a = process.argv.slice(2);
  const out = a.includes('--out') ? path.resolve(a[a.indexOf('--out') + 1]) : path.join(ROOT, 'vendor', 'tle');
  const netOnly = a.includes('--net-only');
  fs.mkdirSync(out, { recursive: true });
  const res = {};
  let ctDown = 0;                      // CelesTrak дважды подряд не ответил — остальные группы к нему не ходят (иначе по 20–60 с на группу)
  for (const g of groups()) {
    let text = null, src = '', time = Date.now();
    try { if (ctDown >= 2) throw new Error('пропущен'); text = await get(CT + g, 60000); src = 'celestrak'; ctDown = 0; }
    catch (e) {
      if (e.message !== 'пропущен') { ctDown++; console.warn(`${g}: CelesTrak — ${e.name === 'AbortError' ? 'тайм-аут' : e.message}`); }
      if (!netOnly) {
        try {
          const m = await get(MIRROR + g + '.txt', 30000);
          const h = /^# (\S+) (\S+)/.exec(m); text = m; src = 'mirror:' + (h ? h[1] : '?'); time = h ? Date.parse(h[2]) || time : time;
        } catch (e2) {
          const c = fromCache(g);
          if (c) { text = c.text; src = 'cache'; time = c.time; }
        }
      }
    }
    const f = path.join(out, g + '.txt');
    if (text) {
      // кэш/зеркало старше уже лежащего набора — не затираем свежее старым
      const old = fs.existsSync(f) ? /^# \S+ (\S+)/.exec(fs.readFileSync(f, 'utf8')) : null;
      if (old && Date.parse(old[1]) > time) { res[g] = 'оставлен ' + old[1]; }
      else { fs.writeFileSync(f, `# celestrak ${new Date(time).toISOString()}\n` + body(text)); res[g] = src + ' ' + new Date(time).toISOString(); }
    } else res[g] = fs.existsSync(f) ? 'нет источника, оставлен старый' : 'НЕТ';
    if (src === 'celestrak') await new Promise((r) => setTimeout(r, 1500));
  }
  for (const [g, s] of Object.entries(res)) console.log(g.padEnd(22), s);
  if (!fs.existsSync(path.join(out, 'active.txt'))) { console.error('нет active.txt'); process.exit(1); }
  if (netOnly && !/^celestrak/.test(res.active)) process.exit(1);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { groups, main };
