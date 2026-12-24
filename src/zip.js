/* ZIP okuma ve (sıkıştırmasız) ZIP yazma. */
(function (root) {
  'use strict';
  const MAX_ENTRY = 30 * 1024 * 1024;
  const MAX_TOTAL = 500 * 1024 * 1024;
  const MAX_COUNT = 20000;

  async function inflate(data, limit) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new Error('ZIP içindeki dosya çok büyük');
      }
      chunks.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }

  /* filter'a uyan dosyaları {name, data} ya da {name, error} olarak döndürür. */
  async function unzip(bytes, filter) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('Geçerli bir ZIP dosyası değil');
    const count = v.getUint16(end + 10, true);
    let at = v.getUint32(end + 16, true);
    if (count === 0xffff || at === 0xffffffff) throw new Error('ZIP64 desteklenmiyor');
    if (count > MAX_COUNT) throw new Error('ZIP içinde çok fazla dosya var');
    const out = [];
    let total = 0;
    for (let i = 0; i < count; i++) {
      if (v.getUint32(at, true) !== 0x02014b50) throw new Error('ZIP dizini bozuk');
      const flags = v.getUint16(at + 8, true);
      const method = v.getUint16(at + 10, true);
      const packed = v.getUint32(at + 20, true);
      const nameLen = v.getUint16(at + 28, true);
      const local = v.getUint32(at + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
      at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      if (name.endsWith('/') || !filter(name)) continue;
      try {
        if (flags & 1) throw new Error('Şifreli ZIP desteklenmiyor');
        const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const raw = bytes.subarray(start, start + packed);
        let data;
        if (method === 0) data = raw;
        else if (method === 8) data = await inflate(raw, MAX_ENTRY);
        else throw new Error('Bilinmeyen sıkıştırma yöntemi');
        total += data.length;
        if (total > MAX_TOTAL) throw new Error('ZIP açılınca çok büyük');
        out.push({ name, data });
      } catch (e) {
        out.push({ name, error: e.message || 'Açılamadı' });
      }
    }
    return out;
  }

  const TABLE = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function crc32(data) {
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /* files: [{name, data: Uint8Array}] */
  function zip(files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const header = (size, fields) => {
      const b = new Uint8Array(size);
      const v = new DataView(b.buffer);
      for (const [at, bytes, value] of fields) v['setUint' + bytes * 8](at, value, true);
      return b;
    };
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      const n = f.data.length;
      const local = header(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x800], [12, 2, 33], [14, 4, crc], [18, 4, n], [22, 4, n], [26, 2, name.length]]);
      const dir = header(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x800], [14, 2, 33], [16, 4, crc], [20, 4, n], [24, 4, n], [28, 2, name.length], [42, 4, offset]]);
      parts.push(local, name, f.data);
      central.push(dir, name);
      offset += 30 + name.length + n;
    }
    const size = central.reduce((t, b) => t + b.length, 0);
    const end = header(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, size], [16, 4, offset]]);
    const all = [...parts, ...central, end];
    const out = new Uint8Array(offset + size + 22);
    let at = 0;
    for (const b of all) {
      out.set(b, at);
      at += b.length;
    }
    return out;
  }

  const api = { unzip, zip, crc32 };
  if (typeof module !== 'undefined') module.exports = api;
  else root.FD.zip = api;
})(this);
