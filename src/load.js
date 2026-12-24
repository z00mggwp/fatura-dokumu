/* Seçilen dosyaları (XML ya da ZIP, iç içe ZIP dahil) faturalara çevirir. */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined';
  const xml = node ? require('./xml.js') : root.FD.xml;
  const ubl = node ? require('./ubl.js') : root.FD.ubl;
  const zip = node ? require('./zip.js') : root.FD.zip;

  const wanted = (name) => /\.(xml|zip)$/i.test(name) && !name.startsWith('__MACOSX/');

  async function load(name, bytes, out = { invoices: [], errors: [] }, depth = 0) {
    try {
      if (/\.zip$/i.test(name)) {
        if (depth > 2) throw new Error('İç içe çok fazla ZIP');
        const entries = await zip.unzip(bytes, wanted);
        if (!entries.length) throw new Error('ZIP içinde XML yok');
        for (const e of entries) {
          const path = name + ' › ' + e.name;
          if (e.error) out.errors.push({ dosya: path, hata: e.error });
          else await load(path, e.data, out, depth + 1);
        }
      } else if (/\.xml$/i.test(name)) {
        for (const f of ubl.read(xml.decodeBytes(bytes))) out.invoices.push({ ...f, dosya: name });
      } else {
        throw new Error('Yalnızca XML ve ZIP dosyaları okunur');
      }
    } catch (e) {
      out.errors.push({ dosya: name, hata: e.message || 'Okunamadı' });
    }
    return out;
  }

  const api = { load };
  if (node) module.exports = api;
  else root.FD.load = api;
})(this);
