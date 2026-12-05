'use strict';
// Space-Track.org: вход пользователя своей учётной записью и загрузка полного каталога (gp, свежие элементы).
// Логин и пароль у каждого свои; хранятся только на этом компьютере, зашифрованными через Electron safeStorage
// (на Windows — DPAPI). В интерфейс пароль не возвращается никогда, наружу уходит только на space-track.org.
// Запрос и вход — одним POST на /ajaxauth/login с параметром query (так описано в правилах сервиса), cookie не нужны.
const fs = require('fs');
const path = require('path');

const BASE = 'https://www.space-track.org';
const LOGIN = BASE + '/ajaxauth/login';
// Весь каталог: все не сошедшие с орбиты объекты, у которых элементы обновлялись за последние 30 суток.
const Q_CATALOG = BASE + '/basicspacedata/query/class/gp/decay_date/null-val/epoch/%3Enow-30/orderby/norad_cat_id%20asc/format/3le';
const Q_CHECK = BASE + '/basicspacedata/query/class/gp/NORAD_CAT_ID/25544/format/3le';
const MIN_INTERVAL = 3600e3;  // правило Space-Track: каталог (gp) — не чаще раза в час

class StError extends Error { constructor(code, msg, extra) { super(msg); this.code = code; Object.assign(this, extra); } }

function createSpaceTrack({ post, dir, safe, log = () => {}, now = () => Date.now() }) {
  const credFile = path.join(dir, 'spacetrack.cred');
  const metaFile = path.join(dir, 'spacetrack.json');
  let cred = null, saved = false, lastOk = 0;

  try { lastOk = JSON.parse(fs.readFileSync(metaFile, 'utf8')).lastOk || 0; } catch { /* нет файла — не было запросов */ }
  try {
    if (safe.isEncryptionAvailable() && fs.existsSync(credFile)) {
      const j = JSON.parse(safe.decryptString(fs.readFileSync(credFile)));
      if (j && j.u && j.p) { cred = { u: String(j.u), p: String(j.p) }; saved = true; }
    }
  } catch (e) { log('spacetrack: не удалось прочитать сохранённый вход'); }

  const status = () => ({ connected: !!cred, user: cred ? cred.u : '', saved, canSave: !!safe.isEncryptionAvailable(), lastOk });

  function forgetFile() { try { fs.unlinkSync(credFile); } catch { /* уже нет */ } }
  function saveMeta() { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(metaFile, JSON.stringify({ lastOk })); } catch { /* не критично */ } }

  async function ask(c, query) {
    const body = new URLSearchParams({ identity: c.u, password: c.p, query }).toString();
    let r;
    try { r = await post(LOGIN, body); } catch (e) { const a = String(e && e.message || e); throw new StError('NET', 'Нет связи со Space-Track: ' + a, { key: 'st.e.net', arg: a }); }
    const t = String(r.text || '');
    if (/"Login"\s*:\s*"Failed"/i.test(t)) throw new StError('AUTH', 'Space-Track не принял логин или пароль.', { key: 'st.e.badLogin' });
    if (r.status === 401 || r.status === 403) throw new StError('AUTH', 'Space-Track отказал в доступе (HTTP ' + r.status + ').', { key: 'st.e.denied', arg: r.status });
    if (r.status === 429) throw new StError('RATE', 'Space-Track просит не спешить (слишком много запросов).', { key: 'st.e.rate' });
    if (r.status >= 400) throw new StError('HTTP', 'Space-Track вернул ошибку HTTP ' + r.status + '.', { key: 'st.e.http', arg: r.status });
    if (!/^\s*(0 [^\r\n]*\r?\n)?1 \d{5}/.test(t)) { const a = t.replace(/\s+/g, ' ').slice(0, 140); throw new StError('FORMAT', 'Неожиданный ответ Space-Track: ' + a, { key: 'st.e.format', arg: a }); }
    return t;
  }

  /** Проверяет вход небольшим запросом (одна строка элементов МКС). remember — сохранить зашифрованно. */
  async function login(u, p, remember) {
    u = String(u || '').trim(); p = String(p || '');
    if (!u || !p) throw new StError('AUTH', 'Введите логин и пароль.', { key: 'st.e.empty' });
    if (u.length > 200 || p.length > 200) throw new StError('AUTH', 'Слишком длинные логин или пароль.', { key: 'st.e.long' });
    await ask({ u, p }, Q_CHECK);
    cred = { u, p };
    if (remember && safe.isEncryptionAvailable()) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(credFile, safe.encryptString(JSON.stringify(cred)));
      saved = true;
    } else { forgetFile(); saved = false; }
    return status();
  }

  function logout() { cred = null; saved = false; forgetFile(); return status(); }

  /** Полный каталог в формате 3LE. Чаще раза в час не отдаёт (даже если интерфейс потерял кэш). */
  async function catalog() {
    if (!cred) throw new StError('AUTH', 'Сначала войдите в Space-Track.', { key: 'st.e.noLogin' });
    const wait = lastOk + MIN_INTERVAL - now();
    if (wait > 0) throw new StError('RATE', 'Каталог запрашивали меньше часа назад.', { waitMs: wait, key: 'st.e.hour' });
    const text = await ask(cred, Q_CATALOG);
    lastOk = now(); saveMeta();
    return text;
  }

  return { status, login, logout, catalog };
}

module.exports = { createSpaceTrack, StError, MIN_INTERVAL, LOGIN, Q_CATALOG };
