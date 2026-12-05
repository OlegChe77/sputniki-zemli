// Детальная Земля по тайлам: для каждого слоя (снимки, высоты, ночные огни) и каждого уровня приближения —
// окно K×K тайлов вокруг точки под камерой (clipmap). Тайлы лежат в массиве текстур по кругу (тайл x,y → ячейка x mod K, y mod K),
// поэтому при сдвиге окна догружаются только новые тайлы. Шейдер сам выбирает уровень по размеру пикселя на поверхности
// и смешивает соседние уровни; где тайла нет — берётся уровень грубее, в конце — общая текстура 8192.
const R = 6378137, D2R = Math.PI / 180;

// снимки: EOX Sentinel-2 cloudless 2016 (CC BY 4.0, любое использование); слои 2017+ — CC BY-NC-SA (только некоммерческое)
export const LAYERS = [
  { id: 'day', proj: 'merc', T: 256, K: 8, zMin: 6, zMax: 12, fmt: 'rgb', bias: 0.4,
    url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg` },
  { id: 'hgt', proj: 'merc', T: 256, K: 6, zMin: 7, zMax: 11, fmt: 'height', bias: 0.0,
    url: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png` },
  { id: 'ngt', proj: 'geo', T: 512, K: 4, zMin: 5, zMax: 7, fmt: 'night', bias: 0.3,
    url: (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_Black_Marble/default/2016-01-01/500m/${z}/${y}/${x}.png` }
];

/* ---------- кэш тайлов в IndexedDB (у GIBS no-store, а EOX просит не нагружать сервер) ---------- */
// предел — по объёму (тайл GIBS ~220 КБ, EOX ~13 КБ) и по числу; вытесняются давно не смотренные (t обновляется при чтении)
const CACHE_MAX = 12000, CACHE_BYTES = 300 * 2 ** 20, TOUCH_MS = 864e5;
let dbP = null;
const db = () => dbP ||= new Promise(res => {
  try {
    const r = indexedDB.open('sat-tiles', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('t').createIndex('t', 't');
    r.onsuccess = () => res(r.result); r.onerror = () => res(null);
  } catch (_) { res(null); }
});
async function cacheGet(k) {
  const d = await db(); if (!d) return null;
  const v = await new Promise(res => { try { const q = d.transaction('t').objectStore('t').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch (_) { res(null); } });
  if (!v || !(v.b instanceof Blob)) return null;
  if (Date.now() - v.t > TOUCH_MS) cacheRaw(k, { ...v, t: Date.now() });     // смотрели — отодвигаем от вытеснения (не чаще раза в сутки)
  return v.b;
}
async function cacheRaw(k, v) {
  const d = await db(); if (!d) return;
  try { const st = d.transaction('t', 'readwrite').objectStore('t'); v ? st.put(v, k) : st.delete(k); } catch (_) { }
}
let puts = 0;
async function cachePut(k, b) {
  await cacheRaw(k, { b, t: Date.now(), n: b.size });
  if (++puts % 100 === 0) prune();
}
const cacheDel = k => cacheRaw(k, null);
// вытеснение: от давно не смотренных, пока не уложимся в 85 % предела по объёму и по числу
async function prune() {
  const d = await db(); if (!d) return;
  try {
    const st = d.transaction('t', 'readwrite').objectStore('t'), idx = st.index('t');
    let cnt = 0, bytes = 0;
    const sum = idx.openCursor();
    sum.onsuccess = () => {
      const r = sum.result;
      if (r) { cnt++; bytes += r.value.n || r.value.b?.size || 0; return r.continue(); }
      if (cnt <= CACHE_MAX * 0.85 && bytes <= CACHE_BYTES * 0.85) return;
      const del = idx.openCursor();
      del.onsuccess = () => {
        const c = del.result; if (!c || (cnt <= CACHE_MAX * 0.85 && bytes <= CACHE_BYTES * 0.85)) return;
        cnt--; bytes -= c.value.n || c.value.b?.size || 0; c.delete(); c.continue();
      };
    };
  } catch (_) { }
}

/* ---------- координаты тайлов ---------- */
const span = z => 288 / 2 ** z;                       // GIBS EPSG:4326: тайл уровня z — 288°/2^z
function tileXY(L, z, lon, lat) {                      // радианы → дробные координаты тайла
  if (L.proj === 'merc') {
    const n = 2 ** z, s = Math.max(-0.99999, Math.min(0.99999, Math.sin(lat)));
    return [(lon / (2 * Math.PI) + 0.5) * n, (0.5 - Math.atanh(s) / (2 * Math.PI)) * n];
  }
  const sp = span(z); return [(lon / D2R + 180) / sp, (90 - lat / D2R) / sp];
}
const tilesX = (L, z) => L.proj === 'merc' ? 2 ** z : Math.round(360 / span(z));
const tilesY = (L, z) => L.proj === 'merc' ? 2 ** z : Math.round(180 / span(z));
// желаемый уровень при размере пикселя w метров на широте lat
function zWant(L, lat, w) {
  const m = L.proj === 'merc' ? 2 * Math.PI * R * Math.cos(lat) : 288 * D2R * R;
  return Math.log2(m / (L.T * w)) + L.bias;
}

/* ---------- половинные float для высот ---------- */
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function toHalf(v) {
  f32[0] = v; const x = u32[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) return s; if (e >= 31) return s | 0x7c00; return s | (e << 10) | (m >>> 13);
}

export function createEarthTiles(THREE, renderer) {
  const gl = renderer.getContext(), state = renderer.state;
  const floatLin = !!gl.getExtension('OES_texture_float_linear');
  const work = new OffscreenCanvas(512, 512).getContext('2d', { willReadFrequently: true });
  // видеопамять (~180 МБ на все слои) — только когда слой впервые понадобится (приближение); до того — заглушка 1×1
  const makeTex = (L, size, layersN) => {
    const t = gl.createTexture();
    state.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, L.ifmt, size, size, layersN);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    L.glTex = t; renderer.properties.get(L.tex).__webglTexture = t;
  };
  const alloc = L => { const old = L.glTex; makeTex(L, L.S, L.n); gl.deleteTexture(old); L.alloc = true; };
  const layers = LAYERS.map(cfg => {
    const L = { ...cfg, n: cfg.zMax - cfg.zMin + 1 }; L.S = L.K * L.T;
    L.ifmt = L.fmt === 'rgb' ? gl.SRGB8_ALPHA8 : L.fmt === 'night' ? gl.R8 : floatLin ? gl.R32F : gl.R16F;
    L.tex = new THREE.Texture();                      // version 0 → three не загружает его сам, а просто привязывает наш WebGL-объект
    makeTex(L, 1, 1); L.alloc = false;
    const cnt = L.K * L.K * L.n;
    L.flags = new Uint8Array(cnt); L.fade = new Float32Array(cnt);
    L.slots = Array.from({ length: cnt }, () => ({ key: '', st: 0 }));   // st: 0 нужен, 1 грузится, 2 есть, 3 ошибка, 4 нет на сервере (404)
    L.flagTex = new THREE.DataTexture(L.flags, L.K, L.K * L.n, THREE.RedFormat, THREE.UnsignedByteType);
    L.flagTex.unpackAlignment = 1; L.flagTex.needsUpdate = true;
    L.org = Array.from({ length: L.n }, () => new THREE.Vector2(0, 0));
    L.win = new Array(L.n).fill(false);
    return L;
  });

  function upload(L, j, s, data, w, h, glFmt, glType) {
    state.bindTexture(gl.TEXTURE_2D_ARRAY, L.glTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const sx = s % L.K, sy = Math.floor(s / L.K) % L.K;
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, sx * L.T, sy * L.T, j, w, h, 1, glFmt, glType, data);
  }
  function pixels(bmp) {
    const T = bmp.width, H = bmp.height;
    if (work.canvas.width !== T || work.canvas.height !== H) { work.canvas.width = T; work.canvas.height = H; }
    work.clearRect(0, 0, T, H); work.drawImage(bmp, 0, 0);
    return work.getImageData(0, 0, T, H).data;
  }
  function put(L, j, s, bmp) {
    if (L.fmt === 'rgb') return upload(L, j, s, bmp, bmp.width, bmp.height, gl.RGBA, gl.UNSIGNED_BYTE);
    const p = pixels(bmp), n = bmp.width * bmp.height;
    if (L.fmt === 'night') {          // фон Black Marble (тёмно-синяя суша) вычитаем, остаются огни; яркость — в sRGB
      const o = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const v = 0.45 * (p[4 * i] - 12) + 0.45 * (p[4 * i + 1] - 13) + 0.1 * (p[4 * i + 2] - 22);
        o[i] = v <= 0 ? 0 : Math.min(255, v * 1.12);
      }
      return upload(L, j, s, o, bmp.width, bmp.height, gl.RED, gl.UNSIGNED_BYTE);
    }
    // terrarium: высота = R*256 + G + B/256 − 32768 (метры)
    if (L.ifmt === gl.R32F) {
      const o = new Float32Array(n);
      for (let i = 0; i < n; i++) o[i] = p[4 * i] * 256 + p[4 * i + 1] + p[4 * i + 2] / 256 - 32768;
      return upload(L, j, s, o, bmp.width, bmp.height, gl.RED, gl.FLOAT);
    }
    const o = new Uint16Array(n);
    for (let i = 0; i < n; i++) o[i] = toHalf(p[4 * i] * 256 + p[4 * i + 1] + p[4 * i + 2] / 256 - 32768);
    upload(L, j, s, o, bmp.width, bmp.height, gl.RED, gl.HALF_FLOAT);
  }

  let inflight = 0;
  const MAXQ = 6;
  const stats = { loaded: 0, failed: 0, fromCache: 0 };
  async function load(L, j, s, key, url) {
    const sl = L.slots[s]; sl.st = 1; inflight++;
    const decode = b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    try {
      let bmp = null;
      const cached = await cacheGet(url);
      if (cached) {
        try { bmp = await decode(cached); stats.fromCache++; }
        catch (_) { cacheDel(url); }                // испорченная/чужая запись — удалить и в сеть
      }
      if (!bmp) {
        // тайм-аут: зависшие запросы иначе навсегда занимают все MAXQ мест
        const r = await fetch(url, { mode: 'cors', credentials: 'omit', signal: AbortSignal.timeout(25000) });
        if (!r.ok) throw Object.assign(new Error(r.status), { status: r.status });
        if (!/^image\//.test(r.headers.get('content-type') || 'image/')) throw new Error('not an image');   // страница входа Wi-Fi, прокси
        const blob = await r.blob();
        bmp = await decode(blob);
        cachePut(url, blob);                        // в кэш — только то, что разобралось как картинка
      }
      if (sl.key === key) { put(L, j, s, bmp); sl.st = 2; stats.loaded++; }
      bmp.close();
    } catch (e) {
      // 404 (тайла нет) — не переспрашиваем, пока окно не сдвинется; прочее — повтор через 8…60 с
      if (sl.key === key) { sl.st = e && e.status === 404 ? 4 : 3; sl.t = performance.now(); sl.n = (sl.n || 0) + 1; }
      stats.failed++;
    }
    inflight--;
  }

  let enabled = true;
  // lon, lat — точка под камерой (радианы, в осях Земли), alt — высота камеры в метрах, mpp — метров на пиксель экрана на 1 м расстояния
  function update(lon, lat, alt, mpp) {
    if (!enabled) return;
    const w = Math.max(alt, 1) * mpp, cand = [];
    for (const L of layers) {
      const zn = zWant(L, lat, w);
      for (let j = 0; j < L.n; j++) {
        const z = L.zMin + j;
        if (z >= zn + 1) break;                            // этот уровень на экране не нужен
        if (!L.alloc) alloc(L);
        const [px, py] = tileXY(L, z, lon, lat), nx = tilesX(L, z), ny = tilesY(L, z), K = L.K, o = L.org[j];
        let dx = px - (o.x + K / 2); dx -= nx * Math.round(dx / nx);
        if (!L.win[j] || Math.abs(dx) > 1 || Math.abs(py - (o.y + K / 2)) > 1) {      // окно сдвигается, только когда центр ушёл на тайл
          o.x = ((Math.round(px - K / 2) % nx) + nx) % nx;
          o.y = Math.max(0, Math.min(ny - K, Math.round(py - K / 2)));
          L.win[j] = true;
        }
        for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) {
          const tx = (o.x + a) % nx, ty = o.y + b, s = j * K * K + (ty % K) * K + (tx % K), key = z + '/' + tx + '/' + ty, sl = L.slots[s];
          if (sl.key !== key) { sl.key = key; sl.st = 0; sl.n = 0; L.fade[s] = 0; if (L.flags[s]) { L.flags[s] = 0; L.flagTex.needsUpdate = true; } }
          if (sl.st === 3 && performance.now() - sl.t > Math.min(60, 4 * 2 ** sl.n) * 1000) sl.st = 0;   // после ошибки — повтор через 8, 16, 32, 60 с
          if (sl.st === 0) {
            let ddx = tx + 0.5 - px; ddx -= nx * Math.round(ddx / nx);
            cand.push({ L, j, s, key, z, tx, ty, pr: j * 100 + Math.hypot(ddx, ty + 0.5 - py) });
          }
        }
      }
    }
    if (!cand.length || inflight >= MAXQ) return;
    cand.sort((a, b) => a.pr - b.pr);
    for (const c of cand) { if (inflight >= MAXQ) break; load(c.L, c.j, c.s, c.key, c.L.url(c.z, c.tx, c.ty)); }
  }
  // плавное появление новых тайлов
  function tick(dt) {
    for (const L of layers) {
      let ch = false;
      for (let s = 0; s < L.slots.length; s++) {
        if (L.slots[s].st !== 2 || L.fade[s] >= 1) continue;
        L.fade[s] = Math.min(1, L.fade[s] + dt / 0.5); L.flags[s] = Math.round(L.fade[s] * 255); ch = true;
      }
      if (ch) L.flagTex.needsUpdate = true;
    }
  }

  const uniforms = {};
  for (const L of layers) { uniforms['uA_' + L.id] = { value: L.tex }; uniforms['uF_' + L.id] = { value: L.flagTex }; uniforms['uO_' + L.id] = { value: L.org }; }
  uniforms.uTiles = { value: 1 };

  // GLSL: ll = (долгота, широта) в радианах, zf — желаемый уровень
  const f = v => Number.isInteger(v) ? v + '.0' : String(v);
  let glsl = `const float TR=${f(R)};\n`;
  for (const L of layers) {
    const P = L.id, K = f(L.K);
    glsl += `uniform highp sampler2DArray uA_${P}; uniform highp sampler2D uF_${P}; uniform vec2 uO_${P}[${L.n}];
vec2 tc_${P}(float z, vec2 ll){ ${L.proj === 'merc'
      ? `float n=exp2(z), s=clamp(sin(ll.y),-0.99999,0.99999); return vec2((ll.x/6.2831853+0.5)*n, (0.5-0.25*log((1.0+s)/(1.0-s))/3.14159265)*n);`
      : `float sp=288.0/exp2(z); return vec2((degrees(ll.x)+180.0)/sp, (90.0-degrees(ll.y))/sp);`} }
float zf_${P}(float lat, float w){ return log2(${L.proj === 'merc' ? '6.2831853*TR*cos(lat)' : '5.0265482*TR'}/(${f(L.T)}*w))+${f(L.bias)}; }
float at_${P}(int j, vec2 p, out vec3 uvw){
  float z=float(${L.zMin}+j), n=${L.proj === 'merc' ? 'exp2(z)' : 'floor(360.0*exp2(z)/288.0+0.5)'};
  vec2 o=uO_${P}[j]; float dx=p.x-o.x; dx-=n*floor(dx/n); float dy=p.y-o.y;
  if(dx>=${K}||dy<0.0||dy>=${K}) return 0.0;
  vec2 r=vec2(o.x+dx,p.y); ivec2 s=ivec2(mod(floor(r),${K}));
  uvw=vec3(r/${K},float(j));
  return texelFetch(uF_${P},ivec2(s.x,s.y+j*${L.K}),0).r;
}
`;
    const loop = body => `int top=min(int(ceil(zf))-${L.zMin},${L.n - 1});
  for(int j=top;j>=0;j--){ float z=float(${L.zMin}+j); vec3 uvw; float a=at_${P}(j,tc_${P}(z,ll),uvw)*clamp(zf-z+1.0,0.0,1.0);
    if(a>0.0){ ${body} rem*=1.0-a; if(rem<0.004) break; } }`;
    if (L.fmt === 'height') glsl += `// xy — уклон (м/м) на восток и на север, z — высота (м), w — доля базовой текстуры
vec4 det_${P}(vec2 ll, float zf){ vec3 acc=vec3(0.0); float rem=1.0; float e=${f(1 / L.S)};
  ${loop(`float tm=6.2831853*TR*max(cos(ll.y),0.01)/(${f(L.T)}*exp2(z));
    float hx=textureLod(uA_${P},uvw+vec3(e,0.0,0.0),0.0).r-textureLod(uA_${P},uvw-vec3(e,0.0,0.0),0.0).r;
    float hy=textureLod(uA_${P},uvw+vec3(0.0,e,0.0),0.0).r-textureLod(uA_${P},uvw-vec3(0.0,e,0.0),0.0).r;
    acc+=rem*a*vec3(vec2(hx,-hy)/(2.0*tm),textureLod(uA_${P},uvw,0.0).r);`)}
  return vec4(acc,rem); }
`;
    else glsl += `vec4 det_${P}(vec2 ll, float zf){ vec3 acc=vec3(0.0); float rem=1.0;
  ${loop(`acc+=rem*a*textureLod(uA_${P},uvw,0.0).${L.fmt === 'night' ? 'rrr' : 'rgb'};`)}
  return vec4(acc,rem); }
`;
  }
  return { layers, uniforms, glsl, update, tick, stats, setEnabled(v) { enabled = v; uniforms.uTiles.value = v ? 1 : 0; } };
}
