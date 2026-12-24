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

  const kind = (f, own) => ({ yon: direction(f, own), tur: isReturn(f) ? 'İade' : 'Fatura', para: f.para });
  /* TL'ye çevirme katsayısı; döviz faturasında kur yazmıyorsa null. */
  const tlRate = (f) => (/^(TRY|TL)$/.test(f.para) ? 1 : f.kur);
  const hasForeign = (list) => list.some((f) => tlRate(f) !== 1);

  /* İadeler ayrı satırda durur, satışlarla toplanmaz. Para birimleri karıştırılmaz.
     Bir gruptaki faturalardan birinde kur yoksa o grubun TL karşılığı boş kalır. */
  function taxSummary(list, own, pick, keyOf) {
    const rows = list.flatMap((f) => pick(f).map((t) => ({ f, t })));
    const tl = (total, value, rate) => (total === null || !rate ? null : total + Math.round(value * rate));
    return group(rows,
      (r) => ({ ...kind(r.f, own), ...keyOf(r.t) }),
      () => ({ matrah: 0, kdv: 0, matrahTl: 0, kdvTl: 0 }),
      (g, r) => {
        g.matrah += r.t.matrah;
        g.kdv += r.t.tutar;
        g.matrahTl = tl(g.matrahTl, r.t.matrah, tlRate(r.f));
        g.kdvTl = tl(g.kdvTl, r.t.tutar, tlRate(r.f));
      }).sort(by('yon', 'tur', 'para', 'oran', 'kod'));
  }

  const rateKey = (t) => (t.oran === null ? -1 : t.oran);
  const vatSummary = (list, own) => taxSummary(list, own, (f) => f.vergiler.filter(ubl.isKdv),
    (t) => ({ oran: rateKey(t), kod: t.istisna }));
  /* Tevkifatta matrah hesaplanan KDV'dir, kdv alanı tevkif edilen tutardır. */
  const withholdingSummary = (list, own) => taxSummary(list, own, (f) => f.tevkifatlar,
    (t) => ({ oran: rateKey(t), kod: t.kod }));
  const otherTaxSummary = (list, own) => taxSummary(list, own, (f) => f.vergiler.filter((t) => !ubl.isKdv(t)),
    (t) => ({ oran: rateKey(t), kod: t.kod, ad: t.ad }));

  /* Her faturada geçen tek bir VKN/TCKN varsa büyük olasılıkla kullanıcınındır. */
  function guessOwn(list) {
    if (list.length < 2) return '';
    const common = [list[0].satici.vkn, list[0].alici.vkn]
      .filter((v) => v && list.every((f) => f.satici.vkn === v || f.alici.vkn === v));
    return common.length === 1 ? common[0] : '';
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
          c('Vergi Hariç', 'para'), c('KDV', 'para'), c('Diğer Vergiler', 'para'), c('Tevkifat', 'para'), c('Vergi Dahil', 'para'), c('Ödenecek', 'para'),
          c('Vade', 'tarih', 12), c('IBAN', '', 30), c('ETTN', '', 38), c('Uyarı', '', 40), c('Dosya', '', 30)],
        rows: list.map((f) => [f.tarih, f.no, direction(f, own), f.tip, f.profil, f.satici.ad, f.satici.vkn, f.alici.ad,
          f.alici.vkn, f.para, f.kur, f.vergiHaric, f.kdv, f.digerVergi, f.tevkifat, f.vergiDahil, f.odenecek, f.vade, f.iban, f.ettn,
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
        columns: [c('Yön'), c('Tür'), c('Para', '', 8), c('KDV %', 'sayi', 8), c('İstisna Kodu'), c('Matrah', 'para', 18),
          c('KDV', 'para', 18), c('Matrah (TL)', 'para', 18), c('KDV (TL)', 'para', 18)],
        rows: vatSummary(list, own).map((r) => [r.yon, r.tur, r.para, r.oran < 0 ? null : r.oran, r.kod, r.matrah, r.kdv,
          r.matrahTl, r.kdvTl]),
      },
      {
        name: 'Tevkifat',
        columns: [c('Yön'), c('Tür'), c('Para', '', 8), c('Kod', '', 8), c('Tevkifat %', 'sayi', 12), c('Hesaplanan KDV', 'para', 18),
          c('Tevkif Edilen', 'para', 18), c('Tevkif Edilen (TL)', 'para', 20)],
        rows: withholdingSummary(list, own).map((r) => [r.yon, r.tur, r.para, r.kod, r.oran < 0 ? null : r.oran, r.matrah,
          r.kdv, r.kdvTl]),
      },
      {
        name: 'Diğer Vergiler',
        columns: [c('Yön'), c('Tür'), c('Para', '', 8), c('Kod', '', 8), c('Vergi', '', 30), c('Oran %', 'sayi', 8),
          c('Matrah', 'para', 18), c('Tutar', 'para', 18), c('Tutar (TL)', 'para', 18)],
        rows: otherTaxSummary(list, own).map((r) => [r.yon, r.tur, r.para, r.kod, r.ad, r.oran < 0 ? null : r.oran,
          r.matrah, r.kdv, r.kdvTl]),
      },
      {
        name: 'Firma Özeti',
        columns: [c('Yön'), c('Tür'), c('Firma', '', 40), c('VKN/TCKN'), c('Para', '', 8), c('Adet', 'sayi', 8),
          c('KDV', 'para'), c('Tevkifat', 'para'), c('Ödenecek', 'para', 18)],
        rows: partySummary(list, own).map((r) => [r.yon, r.tur, r.ad, r.vkn, r.para, r.adet, r.kdv, r.tevkifat, r.odenecek]),
      },
    ];
  }

  const api = { direction, isReturn, split, hasForeign, guessOwn, vatSummary, withholdingSummary, otherTaxSummary, partySummary, totals, sheets };
  if (typeof module !== 'undefined') module.exports = api;
  else root.FD.report = api;
})(this);
