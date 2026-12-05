'use strict';
// Запросы к NASA/JPL Horizons (ssd.jpl.nasa.gov/api/horizons.api — открытый документированный API).
// Делаются только из оболочки: у сервера нет CORS, из браузера не получится. Наружу — только таблица векторов
// для одного тела; адрес и параметры собираем сами, из интерфейса принимаем лишь число-идентификатор и время.
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const MIN_GAP = 700;          // пауза между запросами, мс: JPL просит не засыпать сервис
const MAX_ROWS = 400;

const pad = (n) => String(n).padStart(2, '0');
const stamp = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };

/** Проверяет запрос из интерфейса и строит адрес. Бросает Error, если что-то не так. */
function buildUrl(req) {
  const id = String(req && req.id);
  if (!/^-?\d{1,7}$/.test(id)) throw new Error('bad id');
  const t0 = Number(req.start), t1 = Number(req.stop), step = Math.round(Number(req.stepMin));
  if (!(t0 > Date.UTC(1950, 0, 1) && t1 < Date.UTC(2200, 0, 1) && t1 > t0)) throw new Error('bad time range');
  if (!(step >= 1 && step <= 60 * 24 * 30)) throw new Error('bad step');
  if ((t1 - t0) / (step * 60000) > MAX_ROWS) throw new Error('too many rows');
  const q = {
    format: 'json', COMMAND: `'${id}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS', CENTER: `'500@399'`,
    REF_PLANE: `'FRAME'`, VEC_TABLE: `'2'`, VEC_LABELS: 'NO', CSV_FORMAT: 'YES', OUT_UNITS: `'KM-S'`,
    START_TIME: `'${stamp(t0)}'`, STOP_TIME: `'${stamp(t1)}'`, STEP_SIZE: `'${step}m'`,
  };
  const u = new URL(API);
  for (const k of Object.keys(q)) u.searchParams.set(k, q[k]);
  return u.toString();
}

function createNasa({ fetch, log = () => {}, gap = MIN_GAP }) {
  let chain = Promise.resolve(), last = 0;
  async function one(req) {
    const url = buildUrl(req);
    const wait = last + gap - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json' } });
    const text = await res.text();
    if (!res.ok) { log('horizons http', res.status); throw new Error('Horizons: HTTP ' + res.status); }
    return text;
  }
  // запросы идут строго по одному
  const horizons = (req) => { const p = chain.then(() => one(req)); chain = p.catch(() => {}); return p; };
  return { horizons };
}

module.exports = { createNasa, buildUrl };
