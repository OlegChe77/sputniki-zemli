'use strict';
// Минимальные чтение и запись ZIP на встроенных модулях (zlib). Без ZIP64 (архив меньше 4 ГБ).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

// ---------------------------------------------------------------- чтение

/** Список записей из central directory: [{name, isDir, method, flags, compSize, size, crc, offset}]. */
function readEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('это не ZIP-архив');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('ZIP64 не поддерживается');
  const out = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('повреждён каталог ZIP');
    const flags = buf.readUInt16LE(p + 8);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const rawName = buf.subarray(p + 46, p + 46 + nameLen);
    // Имена пишем в UTF-8 (бит 11); без бита — cp437, нам нужны только ASCII-имена из чужих архивов.
    const name = flags & 0x800 ? rawName.toString('utf8') : rawName.toString('latin1');
    out.push({
      name,
      isDir: name.endsWith('/'),
      flags,
      method: buf.readUInt16LE(p + 10),
      crc: buf.readUInt32LE(p + 16),
      compSize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      offset: buf.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Содержимое записи (Buffer) с проверкой размера и CRC. */
function readEntry(buf, e) {
  if (buf.readUInt32LE(e.offset) !== 0x04034b50) throw new Error('повреждён заголовок файла: ' + e.name);
  const nameLen = buf.readUInt16LE(e.offset + 26);
  const extraLen = buf.readUInt16LE(e.offset + 28);
  const start = e.offset + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + e.compSize);
  let data;
  if (e.method === 0) data = raw;
  else if (e.method === 8) data = zlib.inflateRawSync(raw);
  else throw new Error('неподдерживаемый способ сжатия ' + e.method);
  if (data.length !== e.size || crc32(data) !== e.crc) throw new Error('контрольная сумма не сходится: ' + e.name);
  return data;
}

// ---------------------------------------------------------------- запись

/** items: [{name: 'a/b.txt', data: Buffer}] или {name: 'dir/'} → Buffer ZIP. */
function buildZip(items) {
  const chunks = [];
  zipTo(items, (b) => chunks.push(b));
  return Buffer.concat(chunks);
}

/** То же, но куски отдаёт в write(buf) по мере готовности; it.file — путь, читается лениво. */
function zipTo(items, write) {
  const central = [];
  let offset = 0;
  const push = (b) => { write(b); offset += b.length; };
  for (const it of items) {
    const name = Buffer.from(it.name.replace(/\\/g, '/'), 'utf8');
    const isDir = it.name.endsWith('/');
    const data = isDir ? Buffer.alloc(0) : it.file ? fs.readFileSync(it.file) : it.data;
    const comp = isDir || data.length === 0 ? Buffer.alloc(0) : zlib.deflateRawSync(data, { level: 6 });
    const method = comp.length && comp.length < data.length ? 8 : 0;
    const body = method === 8 ? comp : data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // время/дата — нули
    local.writeUInt16LE(0x21, 12); // 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0x21, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cd, name]));
    push(local); push(name); push(body);
  }
  const cdStart = offset;
  const cdBuf = Buffer.concat(central);
  push(cdBuf);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(cdStart, 16);
  push(end);
}

/** Записывает папку dir в ZIP-файл out; внутри архива всё лежит в папке topName/. */
function zipDirectory(dir, topName, out) {
  const items = [{ name: topName + '/' }];
  const walk = (abs, rel) => {
    for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
      const a = path.join(abs, ent.name);
      const r = rel + '/' + ent.name;
      if (ent.isDirectory()) { items.push({ name: r + '/' }); walk(a, r); }
      else if (ent.isFile()) items.push({ name: r, file: a });
    }
  };
  walk(dir, topName);
  const fd = fs.openSync(out, 'w');
  try { zipTo(items, (b) => fs.writeSync(fd, b)); } finally { fs.closeSync(fd); }
  return items.length;
}

module.exports = { crc32, readEntries, readEntry, buildZip, zipDirectory };
