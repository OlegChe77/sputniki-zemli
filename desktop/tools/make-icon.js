'use strict';
// Рисует иконку (синий глобус на тёмном фоне) без внешних зависимостей → desktop/icon.png и desktop/icon.ico.
// Запуск: node tools/make-icon.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { crc32 } = require('../zip');

const SS = 3; // суперсэмплинг

function render(size) {
  const N = size * SS;
  const px = new Float32Array(size * size * 4);
  const cx = N / 2, cy = N / 2, R = N * 0.40;
  const lx = -0.5, ly = -0.55, lz = 0.67; // направление света
  const ll = Math.hypot(lx, ly, lz);
  // «материки» — несколько пятен в координатах сферы
  const blobs = [[-0.30, -0.10, 0.34], [0.30, 0.18, 0.26], [0.02, 0.50, 0.20], [-0.05, -0.55, 0.16], [0.52, -0.25, 0.14]];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (x + 0.5 - cx) / R, dy = (y + 0.5 - cy) / R;
      const d2 = dx * dx + dy * dy;
      let r = 0.02, g = 0.03, b = 0.08, a = 1; // фон
      // фон: мягкий радиальный подъём к центру
      const bgd = Math.hypot(x - cx, y - cy) / (N / 2);
      r += 0.02 * (1 - bgd); g += 0.04 * (1 - bgd); b += 0.09 * (1 - bgd);
      // атмосфера
      const dist = Math.sqrt(d2);
      if (dist > 1 && dist < 1.12) {
        const t = 1 - (dist - 1) / 0.12;
        r += 0.10 * t * t; g += 0.35 * t * t; b += 0.75 * t * t;
      }
      if (d2 <= 1) {
        const z = Math.sqrt(1 - d2);
        const diff = Math.max(0, (dx * lx + dy * ly + z * lz) / ll);
        let sr = 0.05, sg = 0.30, sb = 0.75; // океан
        const land = blobs.some(([bx, by, br]) => Math.hypot(dx - bx, dy - by) < br * (0.85 + 0.25 * Math.sin(5 * dx + 3 * dy)));
        if (land) { sr = 0.18; sg = 0.55; sb = 0.30; }
        // сетка параллелей/меридианов
        const lat = Math.asin(dy), lon = Math.atan2(dx, z);
        const grid = Math.abs(((lat * 6 / Math.PI) % 1 + 1) % 1 - 0.5) > 0.47 || Math.abs(((lon * 6 / Math.PI) % 1 + 1) % 1 - 0.5) > 0.47;
        if (grid) { sr += 0.10; sg += 0.15; sb += 0.18; }
        const light = 0.25 + 0.95 * diff;
        const rim = Math.pow(1 - z, 2.5); // подсветка края
        r = sr * light + 0.10 * rim; g = sg * light + 0.30 * rim; b = sb * light + 0.55 * rim;
      }
      const i = ((y / SS | 0) * size + (x / SS | 0)) * 4;
      px[i] += r; px[i + 1] += g; px[i + 2] += b; px[i + 3] += a;
    }
  }
  const out = Buffer.alloc(size * size * 4);
  const k = 1 / (SS * SS);
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = Math.max(0, Math.min(255, Math.round(px[i * 4] * k * 255)));
    out[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(px[i * 4 + 1] * k * 255)));
    out[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(px[i * 4 + 2] * k * 255)));
    out[i * 4 + 3] = 255;
  }
  return out;
}

function png(size, rgba) {
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 бит, RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function ico(images) { // [{size, data(png)}]
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const dirs = images.map(({ size, data }) => {
    const d = Buffer.alloc(16);
    d[0] = size >= 256 ? 0 : size; d[1] = size >= 256 ? 0 : size;
    d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6);
    d.writeUInt32LE(data.length, 8); d.writeUInt32LE(offset, 12);
    offset += data.length;
    return d;
  });
  return Buffer.concat([head, ...dirs, ...images.map((i) => i.data)]);
}

const dir = path.join(__dirname, '..');
const sizes = [16, 32, 48, 64, 128, 256];
const images = sizes.map((s) => ({ size: s, data: png(s, render(s)) }));
fs.writeFileSync(path.join(dir, 'icon.ico'), ico(images));
fs.writeFileSync(path.join(dir, 'icon.png'), images[images.length - 1].data);
console.log('icon.ico, icon.png готовы');
