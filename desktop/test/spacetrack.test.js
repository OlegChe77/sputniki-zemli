'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSpaceTrack, Q_CATALOG } = require('../spacetrack.js');

const ISS = '0 ISS (ZARYA)\n1 25544U 98067A   26337.50000000  .00010000  00000-0  18000-3 0  9990\n2 25544  51.6400 100.0000 0005000  50.0000 310.0000 15.50000000400000\n';
// «шифрование» для теста: просто разворот байтов — важно, что пароль не лежит в файле открытым текстом
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s).reverse(), decryptString: (b) => Buffer.from(b).reverse().toString() };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'st-'));

function fake(handler) {
  const calls = [];
  return { calls, post: async (url, body) => { const p = new URLSearchParams(body); calls.push({ url, identity: p.get('identity'), password: p.get('password'), query: p.get('query') }); return handler(p); } };
}
const okPost = (p) => ({ status: 200, text: p.get('password') === 'good' ? ISS : '{"Login":"Failed"}' });

test('вход: неверный пароль отклоняется и не запоминается', async () => {
  const f = fake(okPost), dir = tmp(), st = createSpaceTrack({ post: f.post, dir, safe });
  await assert.rejects(() => st.login('a@b.c', 'bad', true), (e) => e.code === 'AUTH' && e.key === 'st.e.badLogin');
  assert.equal(st.status().connected, false);
  assert.equal(fs.existsSync(path.join(dir, 'spacetrack.cred')), false);
});
test('вход: пароль шифруется на диске и переживает перезапуск; пароль в статус не попадает', async () => {
  const f = fake(okPost), dir = tmp();
  const st = createSpaceTrack({ post: f.post, dir, safe });
  const s = await st.login('a@b.c', 'good', true);
  assert.deepEqual([s.connected, s.user, s.saved], [true, 'a@b.c', true]);
  assert.ok(!JSON.stringify(s).includes('good'));
  assert.ok(!fs.readFileSync(path.join(dir, 'spacetrack.cred')).toString().includes('good'));
  const st2 = createSpaceTrack({ post: f.post, dir, safe });
  assert.equal(st2.status().user, 'a@b.c');
  st2.logout(); assert.equal(fs.existsSync(path.join(dir, 'spacetrack.cred')), false);
});
test('вход без «запомнить» ничего не пишет на диск', async () => {
  const dir = tmp(), st = createSpaceTrack({ post: fake(okPost).post, dir, safe });
  await st.login('a@b.c', 'good', false);
  assert.equal(fs.existsSync(path.join(dir, 'spacetrack.cred')), false);
  assert.equal(st.status().connected, true);
});
test('каталог: не чаще раза в час, даже после перезапуска', async () => {
  let t = 1_000_000_000_000; const f = fake(okPost), dir = tmp();
  const st = createSpaceTrack({ post: f.post, dir, safe, now: () => t });
  await st.login('a@b.c', 'good', true);
  assert.match(await st.catalog(), /^0 ISS/);
  assert.equal(f.calls.at(-1).query, Q_CATALOG);
  await assert.rejects(() => st.catalog(), (e) => e.code === 'RATE' && e.waitMs > 0 && e.key === 'st.e.hour');
  const st2 = createSpaceTrack({ post: f.post, dir, safe, now: () => t + 600e3 });
  await assert.rejects(() => st2.catalog(), (e) => e.code === 'RATE');
  t += 3601e3; assert.match(await st.catalog(), /^0 ISS/);
});
test('чужой ответ не принимается за каталог', async () => {
  const st = createSpaceTrack({ post: async () => ({ status: 200, text: '<html>maintenance</html>' }), dir: tmp(), safe });
  await assert.rejects(() => st.login('a', 'b', false), (e) => e.code === 'FORMAT' && e.key === 'st.e.format' && typeof e.arg === 'string');
});
