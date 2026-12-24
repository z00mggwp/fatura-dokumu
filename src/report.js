/* Fatura listesinden dönem dökümleri: yön, KDV oranı, firma; ve Excel sayfaları. */
(function (root) {
  'use strict';
  const ubl = typeof module !== 'undefined' ? require('./ubl.js') : root.FD.ubl;

  /* Kullanıcının kendi VKN/TCKN'sine göre faturanın yönü. */
  function direction(f, own) {
    if (!own) return '';
    if (f.satici.vkn === own) return 'Giden';
    if (f.alici.vkn === own) return 'Gelen';
    return 'Diğer';
  }

  const isReturn = (f) => /IADE/i.test(f.tip);

  /* Aynı ETTN, o yoksa aynı satıcı + fatura no. İlk görülen asıl sayılır. */
  function split(list) {
    const seen = new Set();
    const unique = [];
    const duplicates = [];
    for (const f of list) {
      const key = f.ettn || f.satici.vkn + '|' + f.no;
      if (seen.has(key)) duplicates.push(f);
      else {
        seen.add(key);
        unique.push(f);
      }
    }
    return { unique, duplicates };
  }

  function group(items, keyOf, init, add) {
    const map = new Map();
    for (const item of items) {
      const key = keyOf(item);
      const id = JSON.stringify(key);
      if (!map.has(id)) map.set(id, { ...key, ...init() });
      add(map.get(id), item);
    }
    return [...map.values()];
  }

  const by = (...fields) => (a, b) => {
    for (const f of fields) {
      const c = typeof a[f] === 'number' ? a[f] - b[f] : String(a[f]).localeCompare(String(b[f]), 'tr');
      if (c) return c;
    }
    return 0;
  };

  /* İadeler ayrı satırda durur, satışlarla toplanmaz. Para birimleri karıştırılmaz. */
  function vatSummary(list, own) {
    const rows = list.flatMap((f) => {
      const base = { yon: direction(f, own), tur: isReturn(f) ? 'İade' : 'Fatura', para: f.para };
      return f.vergiler.filter(ubl.isKdv).map((t) => ({ ...base, t }));
    });
    return group(rows,
      (r) => ({ yon: r.yon, tur: r.tur, para: r.para, oran: r.t.oran === null ? -1 : r.t.oran }),
      () => ({ matrah: 0, kdv: 0 }),
      (g, r) => {
        g.matrah += r.t.matrah;
        g.kdv += r.t.tutar;
      }).sort(by('yon', 'tur', 'para', 'oran'));
  }

  function partySummary(list, own) {
    return group(list,
      (f) => {
        const other = own && f.satici.vkn === own ? f.alici : f.satici;
        return { yon: direction(f, own), tur: isReturn(f) ? 'İade' : 'Fatura', vkn: other.vkn, para: f.para };
      },
      () => ({ ad: '', adet: 0, kdv: 0, tevkifat: 0, odenecek: 0 }),
      (g, f) => {
        const other = own && f.satici.vkn === own ? f.alici : f.satici;
        g.ad = g.ad || other.ad;
        g.adet++;
        g.kdv += f.kdv;
        g.tevkifat += f.tevkifat;
        g.odenecek += f.odenecek;
      }).sort(by('yon', 'para', 'ad'));
  }

  function totals(list, own) {
    return group(list,
      (f) => ({ yon: direction(f, own), tur: isReturn(f) ? 'İade' : 'Fatura', para: f.para }),
      () => ({ adet: 0, kdv: 0, tevkifat: 0, odenecek: 0 }),
      (g, f) => {
        g.adet++;
        g.kdv += f.kdv;
        g.tevkifat += f.tevkifat;
        g.odenecek += f.odenecek;
      }).sort(by('yon', 'tur', 'para'));
  }

  const c = (title, type, width) => ({ title, type, width });

  function sheets(list, own) {
    return [
      {
        name: 'Faturalar',
        columns: [c('Tarih', 'tarih', 12), c('Fatura No', '', 20), c('Yön'), c('Tip'), c('Senaryo', '', 16),
          c('Satıcı', '', 36), c('Satıcı VKN/TCKN'), c('Alıcı', '', 36), c('Alıcı VKN/TCKN'), c('Para'), c('Kur', 'sayi', 10),
          c('Vergi Hariç', 'para'), c('KDV', 'para'), c('Tevkifat', 'para'), c('Vergi Dahil', 'para'), c('Ödenecek', 'para'),
          c('Vade', 'tarih', 12), c('IBAN', '', 30), c('ETTN', '', 38), c('Uyarı', '', 40), c('Dosya', '', 30)],
        rows: list.map((f) => [f.tarih, f.no, direction(f, own), f.tip, f.profil, f.satici.ad, f.satici.vkn, f.alici.ad,
          f.alici.vkn, f.para, f.kur, f.vergiHaric, f.kdv, f.tevkifat, f.vergiDahil, f.odenecek, f.vade, f.iban, f.ettn,
          f.uyarilar.join('; '), f.dosya || '']),
      },
      {
        name: 'Kalemler',
        columns: [c('Tarih', 'tarih', 12), c('Fatura No', '', 20), c('Satıcı', '', 36), c('Sıra', '', 6), c('Mal/Hizmet', '', 48),
          c('Miktar', 'sayi'), c('Birim', '', 8), c('Birim Fiyat', 'sayi'), c('KDV %', 'sayi', 8), c('Tutar', 'para'), c('Para', '', 8)],
        rows: list.flatMap((f) => f.kalemler.map((k) => [f.tarih, f.no, f.satici.ad, k.sira, k.ad, k.miktar, k.birim,
          k.birimFiyat, k.kdvOrani, k.tutar, f.para])),
      },
      {
        name: 'KDV Özeti',
        columns: [c('Yön'), c('Tür'), c('Para', '', 8), c('KDV %', 'sayi', 8), c('Matrah', 'para', 18), c('KDV', 'para', 18)],
        rows: vatSummary(list, own).map((r) => [r.yon, r.tur, r.para, r.oran < 0 ? null : r.oran, r.matrah, r.kdv]),
      },
      {
        name: 'Firma Özeti',
        columns: [c('Yön'), c('Tür'), c('Firma', '', 40), c('VKN/TCKN'), c('Para', '', 8), c('Adet', 'sayi', 8),
          c('KDV', 'para'), c('Tevkifat', 'para'), c('Ödenecek', 'para', 18)],
        rows: partySummary(list, own).map((r) => [r.yon, r.tur, r.ad, r.vkn, r.para, r.adet, r.kdv, r.tevkifat, r.odenecek]),
      },
    ];
  }

  const api = { direction, isReturn, split, vatSummary, partySummary, totals, sheets };
  if (typeof module !== 'undefined') module.exports = api;
  else root.FD.report = api;
})(this);
