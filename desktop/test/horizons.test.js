'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('../../horizons.js');
const { buildUrl, createNasa } = require('../nasa.js');

// Строки в формате ответа Horizons (Луна, геоцентр, ICRF, км и км/с), сняты с настоящего сервиса.
const SAMPLE = JSON.stringify({ result: '...\n$$SOE\n2461377.154166667, A.D. 2026-Dec-02 15:42:00.0000, -3.837204920987689E+05,  2.448611668366481E+04, -9.949822708707745E+03, -9.964993240185500E-02, -8.968354748400000E-01,  1.2E-01,\n2461377.279166667, A.D. 2026-Dec-02 18:42:00.0000, -3.839E+05, 2.0E+04, -9.9E+03, -0.1, -0.9, 0.1,\n$$EOE\n...' });

test('parse: строки таблицы, время в UTC', () => {
  const { rows } = H.parse(SAMPLE);
  assert.equal(rows.length, 2);
  assert.ok(Math.abs(rows[0].x + 383720.492) < 0.01);
  // JD 2461377.154166667 TDB = 2026-12-02 15:42 TDB ≈ 15:40:51 UTC
  assert.equal(new Date(rows[0].t).toISOString().slice(0, 16), '2026-12-02T15:40');
});
test('parse: ошибки Horizons понятны', () => {
  assert.throws(() => H.parse(JSON.stringify({ result: 'No ephemeris for target "X" after A.D. 2026' })), /No ephemeris/);
  assert.throws(() => H.parse(JSON.stringify({ error: 'bad' })), /bad/);
});
test('interp: Эрмит по круговому движению точен, вне таблицы — по скорости', () => {
  const w = 2 * Math.PI / 100, R = 1000, rows = [];
  for (let t = 0; t <= 100; t += 10) rows.push({ t: t * 1000, x: R * Math.cos(w * t), y: R * Math.sin(w * t), z: 0, vx: -R * w * Math.sin(w * t), vy: R * w * Math.cos(w * t), vz: 0 });
  const v = H.interp(rows, 33_000);
  assert.ok(Math.hypot(v[0] - R * Math.cos(w * 33), v[1] - R * Math.sin(w * 33)) < 1);   // шаг 36° — Эрмит ошибается не больше 0,1% радиуса
  assert.ok(Math.abs(Math.hypot(v[3], v[4]) - R * w) < 0.05);
  const e = H.interp(rows, 110_000); assert.ok(Math.abs(e[0] - (rows[10].x + rows[10].vx * 10)) < 1e-9);
});
test('toDate: прецессия за 26 лет ≈ 0,33° по прямому восхождению', () => {
  const v = [1, 0, 0, 0, 0, 0]; H.toDate(v, Date.UTC(2026, 11, 3));
  assert.ok(Math.abs(Math.atan2(v[1], v[0]) * 180 / Math.PI - 0.33) < 0.03);
});
test('moonApprox близко к Horizons', () => {
  const j = require('fs').existsSync(process.env.HZ_MOON || '') ? JSON.parse(require('fs').readFileSync(process.env.HZ_MOON, 'utf8')) : null;
  if (!j) return;                   // сверка с живыми данными — только если файл дан (HZ_MOON=...)
  const { rows } = H.parse(j);
  let worst = 0;
  for (const r of rows) {
    const v = H.toDate([r.x, r.y, r.z, 0, 0, 0], r.t), m = H.moonApprox(r.t);
    const ang = Math.acos((v[0] * m[0] + v[1] * m[1] + v[2] * m[2]) / Math.hypot(v[0], v[1], v[2]) / Math.hypot(...m)) * 180 / Math.PI;
    worst = Math.max(worst, ang);
  }
  assert.ok(worst < 0.5, 'расхождение ' + worst);
});

test('nasa.buildUrl: проверяет вход и собирает адрес Horizons', () => {
  const u = buildUrl({ id: '-170', start: Date.UTC(2026, 11, 2, 15, 42), stop: Date.UTC(2026, 11, 7, 15, 42), stepMin: 180 });
  assert.ok(u.startsWith('https://ssd.jpl.nasa.gov/api/horizons.api?'));
  assert.match(decodeURIComponent(u), /COMMAND='-170'/);
  assert.match(decodeURIComponent(u), /START_TIME='2026-12-02[ +]15:42'/);
  assert.throws(() => buildUrl({ id: "301'; DROP", start: 1e12 + 1e12, stop: 2e12, stepMin: 60 }), /bad id/);
  assert.throws(() => buildUrl({ id: '301', start: Date.UTC(2026, 0, 1), stop: Date.UTC(2026, 0, 2), stepMin: 0 }), /bad step/);
  assert.throws(() => buildUrl({ id: '301', start: Date.UTC(2026, 0, 1), stop: Date.UTC(2030, 0, 2), stepMin: 1 }), /too many/);
});
test('nasa: запросы идут по одному с паузой', async () => {
  const stamps = [];
  const n = createNasa({ gap: 50, fetch: async () => { stamps.push(Date.now()); return { ok: true, status: 200, text: async () => '{}' }; } });
  const q = { id: '301', start: Date.UTC(2026, 0, 1), stop: Date.UTC(2026, 0, 2), stepMin: 60 };
  await Promise.all([n.horizons(q), n.horizons(q), n.horizons(q)]);
  assert.ok(stamps[1] - stamps[0] >= 45 && stamps[2] - stamps[1] >= 45);
});
