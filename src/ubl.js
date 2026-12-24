/* UBL-TR e-Fatura / e-Arşiv XML'ini düz bir nesneye çevirir. Tutarlar kuruş (tam sayı) tutulur. */
(function (root) {
  'use strict';
  const xml = typeof module !== 'undefined' ? require('./xml.js') : root.FD.xml;

  const kid = (n, name) => (n ? n.children.find((c) => c.name === name) : undefined);
  const kids = (n, name) => (n ? n.children.filter((c) => c.name === name) : []);
  const get = (n, path) => path.split('/').reduce(kid, n);
  const txt = (n, path) => {
    const x = path ? get(n, path) : n;
    return x ? x.text.trim() : '';
  };

  /* "1234.565" -> 123457. Kayan nokta hatası olmaması için metinden hesaplanır. */
  function kurus(s) {
    const m = /^([+-])?(\d*)(?:\.(\d*))?$/.exec((s || '').trim());
    if (!m || !(m[2] || m[3])) return 0;
    const frac = (m[3] || '') + '000';
    const v = Number(m[2] || 0) * 100 + Number(frac.slice(0, 2)) + (frac[2] >= '5' ? 1 : 0);
    return m[1] === '-' && v ? -v : v;
  }
  const num = (s) => {
    const v = Number((s || '').trim());
    return s && Number.isFinite(v) ? v : null;
  };
  const amount = (n, path) => kurus(txt(n, path));

  function party(wrapper) {
    const p = kid(wrapper, 'Party');
    const ids = kids(p, 'PartyIdentification').map((x) => kid(x, 'ID')).filter(Boolean);
    const id = ids.find((x) => /^(VKN|TCKN)$/.test(x.attrs.schemeID || ''));
    const person = [txt(p, 'Person/FirstName'), txt(p, 'Person/FamilyName')].filter(Boolean).join(' ');
    const a = kid(p, 'PostalAddress');
    return {
      vkn: id ? id.text.trim() : '',
      ad: txt(p, 'PartyName/Name') || txt(p, 'PartyLegalEntity/RegistrationName') || person,
      vergiDairesi: txt(p, 'PartyTaxScheme/TaxScheme/Name'),
      adres: [txt(a, 'StreetName'), txt(a, 'BuildingNumber'), txt(a, 'CitySubdivisionName'), txt(a, 'CityName')]
        .filter(Boolean).join(' '),
    };
  }

  function taxes(node, tag) {
    const out = [];
    for (const total of kids(node, tag)) {
      for (const s of kids(total, 'TaxSubtotal')) {
        const scheme = get(s, 'TaxCategory/TaxScheme');
        out.push({
          kod: txt(scheme, 'TaxTypeCode'),
          ad: txt(scheme, 'Name'),
          oran: num(txt(s, 'Percent') || txt(s, 'TaxCategory/Percent')),
          istisna: txt(s, 'TaxCategory/TaxExemptionReasonCode'),
          matrah: amount(s, 'TaxableAmount'),
          tutar: amount(s, 'TaxAmount'),
        });
      }
    }
    return out;
  }
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  const isKdv = (t) => t.kod === '0015' || (!t.kod && /kdv|katma/i.test(t.ad));

  /* Döviz faturasının TL kuru; hedef para birimi TL değilse kullanılmaz. */
  function rate(inv) {
    for (const tag of ['PricingExchangeRate', 'TaxExchangeRate', 'PaymentExchangeRate']) {
      const x = kid(inv, tag);
      const v = num(txt(x, 'CalculationRate'));
      if (v > 0 && /^(TRY|TL)?$/.test(txt(x, 'TargetCurrencyCode'))) return v;
    }
    return null;
  }

  function invoice(inv) {
    const total = kid(inv, 'LegalMonetaryTotal');
    if (!txt(inv, 'ID') || !total) throw new Error('Fatura numarası ya da toplam bilgisi yok');
    const f = {
      no: txt(inv, 'ID'),
      ettn: txt(inv, 'UUID').toLowerCase(),
      tarih: txt(inv, 'IssueDate').slice(0, 10),
      profil: txt(inv, 'ProfileID'),
      tip: txt(inv, 'InvoiceTypeCode'),
      para: txt(inv, 'DocumentCurrencyCode') || 'TRY',
      kur: rate(inv),
      notlar: kids(inv, 'Note').map((n) => n.text.trim()).filter(Boolean),
      satici: party(kid(inv, 'AccountingSupplierParty')),
      alici: party(kid(inv, 'BuyerCustomerParty') || kid(inv, 'AccountingCustomerParty')),
      vade: txt(inv, 'PaymentMeans/PaymentDueDate') || txt(inv, 'PaymentTerms/PaymentDueDate'),
      iban: txt(inv, 'PaymentMeans/PayeeFinancialAccount/ID'),
      vergiler: taxes(inv, 'TaxTotal'),
      tevkifatlar: taxes(inv, 'WithholdingTaxTotal'),
      malHizmet: amount(total, 'LineExtensionAmount'),
      iskonto: amount(total, 'AllowanceTotalAmount'),
      vergiHaric: amount(total, 'TaxExclusiveAmount'),
      vergiDahil: amount(total, 'TaxInclusiveAmount'),
      odenecek: amount(total, 'PayableAmount'),
      vergiToplami: sum(kids(inv, 'TaxTotal'), (t) => amount(t, 'TaxAmount')),
      kalemler: kids(inv, 'InvoiceLine').map((l) => {
        const q = kid(l, 'InvoicedQuantity');
        const tax = taxes(l, 'TaxTotal').find(isKdv);
        return {
          sira: txt(l, 'ID'),
          ad: txt(l, 'Item/Name') || txt(l, 'Item/Description'),
          miktar: num(txt(q)),
          birim: q ? q.attrs.unitCode || '' : '',
          birimFiyat: num(txt(l, 'Price/PriceAmount')),
          kdvOrani: tax ? tax.oran : null,
          tutar: amount(l, 'LineExtensionAmount'),
        };
      }),
    };
    f.kdv = sum(f.vergiler.filter(isKdv), (t) => t.tutar);
    f.tevkifat = sum(f.tevkifatlar, (t) => t.tutar);
    f.digerVergi = f.vergiler.length ? sum(f.vergiler.filter((t) => !isKdv(t)), (t) => t.tutar) : 0;
    f.uyarilar = check(f);
    return f;
  }

  /* Yalnızca kesin sayılabilecek tutarsızlıklar; küçük yuvarlama payı bırakılır. */
  function check(f) {
    const off = (a, b) => Math.abs(a - b) > 2;
    const out = [];
    const lines = sum(f.kalemler, (k) => k.tutar);
    /* Entegratörler iskontoyu farklı yazar: kalemler brüt de olabilir, net de. */
    const fits = [f.malHizmet, f.malHizmet - f.iskonto, f.malHizmet + f.iskonto].some((v) => !off(lines, v));
    if (f.kalemler.length && !fits) {
      out.push('Kalemlerin toplamı mal/hizmet toplamıyla uyuşmuyor');
    }
    const parts = sum(f.vergiler, (t) => t.tutar);
    if (f.vergiler.length && off(parts, f.vergiToplami)) out.push('Vergi satırları vergi toplamıyla uyuşmuyor');
    /* KDV satır satır yuvarlanıp toplanabilir; her kalem yarım kuruş sapabilir. */
    const slack = Math.max(5, Math.ceil(f.kalemler.length / 2));
    for (const t of f.vergiler.filter(isKdv)) {
      if (t.oran !== null && t.matrah && Math.abs((t.matrah * t.oran) / 100 - t.tutar) > slack) {
        out.push('%' + t.oran + ' KDV tutarı matrahla uyuşmuyor');
      }
    }
    return out;
  }

  /* Tek XML içinde birden çok fatura olabilir (entegratör zarfları). */
  function findInvoices(node, out) {
    if (node.name === 'Invoice' && kid(node, 'LegalMonetaryTotal')) out.push(node);
    else for (const c of node.children) findInvoices(c, out);
    return out;
  }

  function read(text) {
    const tree = xml.parse(text);
    const found = findInvoices(tree, []);
    if (!found.length) throw new Error('İçinde e-fatura yok (kök etiket: ' + tree.name + ')');
    return found.map(invoice);
  }

  const api = { read, kurus, isKdv };
  if (typeof module !== 'undefined') module.exports = api;
  else root.FD.ubl = api;
})(this);
