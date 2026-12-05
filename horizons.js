/* NASA/JPL Horizons: список тел, разбор ответа, интерполяция, пересчёт J2000 → «на дату», запасная формула Луны.
 * Работает и в браузере (window.Horizons), и в Node (require) — для тестов. Сеть здесь не трогаем:
 * запросы к Horizons делает только оболочка Electron (у ssd.jpl.nasa.gov нет CORS). */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180;

  // step — шаг таблицы в минутах: у близких к Земле аппаратов частый, у дальних — суточный.
  const BODIES = [
    { id: '301',  name: 'Луна', nameEn: 'Moon', en: 'Moon', eyes: 'moon', step: 180, col: '#d9dde6', note: 'Естественный спутник Земли', noteEn: 'Natural satellite of the Earth' },
    { id: '-170', name: 'Джеймс Уэбб (JWST)', nameEn: 'James Webb (JWST)', en: 'James Webb Space Telescope', eyes: 'sc_jwst', step: 180, col: '#ffd23a', note: 'Орбита вокруг точки Лагранжа L2, за Землёй от Солнца', noteEn: 'Orbits the L2 Lagrange point, beyond the Earth from the Sun' },
    { id: '-21',  name: 'SOHO', en: 'Solar and Heliospheric Observatory', eyes: 'sc_soho', step: 180, col: '#ffb347', note: 'Наблюдает Солнце из точки Лагранжа L1', noteEn: 'Watches the Sun from the L1 Lagrange point' },
    { id: '-95',  name: 'TESS', en: 'Transiting Exoplanet Survey Satellite', eyes: 'sc_tess', step: 180, col: '#6dff9c', note: 'Охота за экзопланетами, вытянутая орбита вокруг Земли', noteEn: 'Hunts for exoplanets on an elongated orbit around the Earth' },
    { id: '-159', name: 'Europa Clipper', en: 'Europa Clipper', eyes: 'sc_europa_clipper', step: 180, col: '#5ad1ff', note: 'Летит к Юпитеру; в декабре 2026 — гравитационный манёвр у Земли', noteEn: 'On its way to Jupiter; Earth gravity assist in December 2026' },
    { id: '-96',  name: 'Parker Solar Probe', en: 'Parker Solar Probe', eyes: 'sc_parker_solar_probe', step: 1440, col: '#ff8a4a', note: 'Ближе всех подходит к Солнцу', noteEn: 'Comes closer to the Sun than any other spacecraft' },
    { id: '-74',  name: 'Mars Reconnaissance Orbiter', en: 'Mars Reconnaissance Orbiter', eyes: 'sc_mars_reconnaissance_orbiter', step: 1440, col: '#ff6b5a', note: 'На орбите Марса', noteEn: 'In orbit around Mars' },
    { id: '-53',  name: 'Mars Odyssey', en: 'Mars Odyssey', eyes: 'sc_mars_odyssey', step: 1440, col: '#ff7d6a', note: 'На орбите Марса с 2001 года', noteEn: 'In orbit around Mars since 2001' },
    { id: '-64',  name: 'OSIRIS-APEX', en: 'OSIRIS-REx / OSIRIS-APEX', eyes: 'sc_osiris_rex', step: 1440, col: '#c9b28a', note: 'Летит к астероиду Апофис (в Horizons значится как OSIRIS-REx)', noteEn: 'Heading to asteroid Apophis (listed in Horizons as OSIRIS-REx)' },
    { id: '-255', name: 'Psyche', en: 'Psyche', eyes: 'sc_psyche', step: 1440, col: '#b98cff', note: 'Летит к металлическому астероиду Психея', noteEn: 'Heading to the metal asteroid Psyche' },
    { id: '-49',  name: 'Lucy', en: 'Lucy', eyes: 'sc_lucy', step: 1440, col: '#8cc8ff', note: 'Облёт троянских астероидов Юпитера', noteEn: 'Flying past the Trojan asteroids of Jupiter' },
    { id: '-61',  name: 'Juno', en: 'Juno', eyes: 'sc_juno', step: 1440, col: '#a0e0c0', note: 'Исследует Юпитер', noteEn: 'Studies Jupiter' },
    { id: '-98',  name: 'New Horizons', en: 'New Horizons', eyes: 'sc_new_horizons', step: 1440, col: '#ffe08a', note: 'Пролетел Плутон, идёт к границе гелиосферы', noteEn: 'Flew past Pluto, heading for the edge of the heliosphere' },
    { id: '-23',  name: 'Pioneer 10', en: 'Pioneer 10', eyes: 'sc_pioneer_10', step: 1440, col: '#9aa7bd', note: 'Связь потеряна в 2003 году, положение — расчётное', noteEn: 'Contact lost in 2003; the position is computed' },
    { id: '-32',  name: 'Voyager 2', en: 'Voyager 2', eyes: 'sc_voyager_2', step: 1440, col: '#7ab8ff', note: 'В межзвёздном пространстве', noteEn: 'In interstellar space' },
    { id: '-31',  name: 'Voyager 1', en: 'Voyager 1', eyes: 'sc_voyager_1', step: 1440, col: '#ff9fd0', note: 'Самый далёкий объект, созданный людьми', noteEn: 'The most distant human-made object' }
  ];

  /** Разбор ответа Horizons API (JSON-строка или уже объект) → { rows:[{t,x,y,z,vx,vy,vz}] }, t — мс UTC, км и км/с, геоцентр, оси ICRF. */
  function parse(input) {
    const j = typeof input === 'string' ? JSON.parse(input) : input;
    if (j.error) throw new Error(String(j.error).slice(0, 160));
    const s = String(j.result || '');
    const a = s.indexOf('$$SOE'), b = s.indexOf('$$EOE');
    if (a < 0 || b < 0) throw new Error(s.split('\n').filter(Boolean).slice(0, 2).join(' ').slice(0, 160) || 'Horizons: пустой ответ');
    const rows = [];
    for (const line of s.slice(a + 5, b).split('\n')) {
      const f = line.split(',');
      if (f.length < 8) continue;
      const jd = parseFloat(f[0]), v = f.slice(2, 8).map(Number);
      if (!isFinite(jd) || v.some(x => !isFinite(x))) continue;
      // Horizons отдаёт время в TDB; TDB − UTC ≈ 69,2 с (для нашей точности достаточно константы)
      rows.push({ t: (jd - 2440587.5) * 864e5 - 69184, x: v[0], y: v[1], z: v[2], vx: v[3], vy: v[4], vz: v[5] });
    }
    if (!rows.length) throw new Error('Horizons: нет строк таблицы');
    return { rows };
  }

  /** Положение и скорость в момент t (мс): кубическая интерполяция Эрмита по таблице; вне таблицы — линейно от ближнего края. */
  function interp(rows, t) {
    const n = rows.length;
    if (n === 1 || t <= rows[0].t || t >= rows[n - 1].t) {
      const r = t <= rows[0].t ? rows[0] : rows[n - 1], dt = (t - r.t) / 1000;
      return [r.x + r.vx * dt, r.y + r.vy * dt, r.z + r.vz * dt, r.vx, r.vy, r.vz];
    }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rows[m].t <= t) lo = m; else hi = m; }
    const A = rows[lo], B = rows[hi], h = (B.t - A.t) / 1000, s = (t - A.t) / (B.t - A.t), s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    const d00 = (6 * s2 - 6 * s) / h, d10 = 3 * s2 - 4 * s + 1, d01 = (-6 * s2 + 6 * s) / h, d11 = 3 * s2 - 2 * s;
    const out = [];
    for (const k of ['x', 'y', 'z']) out.push(h00 * A[k] + h10 * h * A['v' + k] + h01 * B[k] + h11 * h * B['v' + k]);
    for (const k of ['x', 'y', 'z']) out.push(d00 * A[k] + d10 * A['v' + k] + d01 * B[k] + d11 * B['v' + k]);
    return out;
  }

  /** J2000 (ICRF) → средний экватор и равноденствие даты (прецессия IAU 1976); близко к системе TEME у satellite.js. Меняет v на месте. */
  function toDate(v, ms) {
    const T = ((ms / 864e5 + 2440587.5) - 2451545) / 36525, AS = D2R / 3600;
    const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) * AS;
    const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) * AS;
    const th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) * AS;
    const cz = Math.cos(zeta), sz = Math.sin(zeta), cZ = Math.cos(z), sZ = Math.sin(z), ct = Math.cos(th), st = Math.sin(th);
    const P = [cz * ct * cZ - sz * sZ, -sz * ct * cZ - cz * sZ, -st * cZ,
               cz * ct * sZ + sz * cZ, -sz * ct * sZ + cz * cZ, -st * sZ,
               cz * st, -sz * st, ct];
    for (const o of [0, 3]) {
      const x = v[o], y = v[o + 1], w = v[o + 2];
      v[o] = P[0] * x + P[1] * y + P[2] * w; v[o + 1] = P[3] * x + P[4] * y + P[5] * w; v[o + 2] = P[6] * x + P[7] * y + P[8] * w;
    }
    return v;
  }

  /** Запасное положение Луны (км, экватор даты) по сокращённой теории — точность порядка 0,2–0,3°, пока нет данных Horizons. */
  function moonApprox(ms) {
    const T = ((ms / 864e5 + 2440587.5) - 2451545) / 36525, S = x => Math.sin(x * D2R), C = x => Math.cos(x * D2R);
    const L = 218.3164477 + 481267.88123421 * T, D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T,
          Mp = 134.9633964 + 477198.8675055 * T, F = 93.2720950 + 483202.0175233 * T;
    const lon = L + 6.289 * S(Mp) + 1.274 * S(2 * D - Mp) + 0.658 * S(2 * D) + 0.214 * S(2 * Mp) - 0.186 * S(M) - 0.114 * S(2 * F)
      + 0.059 * S(2 * D - 2 * Mp) + 0.057 * S(2 * D - M - Mp) + 0.053 * S(2 * D + Mp) + 0.046 * S(2 * D - M) + 0.041 * S(M - Mp) - 0.035 * S(D) - 0.030 * S(M + Mp);
    const lat = 5.128 * S(F) + 0.281 * S(Mp + F) + 0.278 * S(Mp - F) + 0.173 * S(2 * D - F) + 0.055 * S(2 * D - Mp + F) + 0.046 * S(2 * D - Mp - F);
    const r = 385001 - 20905 * C(Mp) - 3699 * C(2 * D - Mp) - 2956 * C(2 * D) - 570 * C(2 * Mp) + 246 * C(2 * Mp - 2 * D) - 205 * C(M - 2 * D) - 171 * C(Mp + 2 * D);
    const eps = 23.439291 - 0.0130042 * T, cb = C(lat);
    const xe = r * cb * C(lon), ye = r * cb * S(lon), ze = r * S(lat);
    return [xe, ye * C(eps) - ze * S(eps), ye * S(eps) + ze * C(eps)];
  }

  const api = { BODIES, parse, interp, toDate, moonApprox };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Horizons = api;
})(typeof window !== 'undefined' ? window : globalThis);
