/* Arayüz. Faturadan gelen her metin textContent ile yazılır. */
(function () {
  'use strict';
  const { load, report, xlsx, sample } = window.FD;
  const $ = (id) => document.getElementById(id);
  let all = [];
  let errors = [];
  let shown = [];

  const money = (k) => (k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const date = (s) => (/^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10).split('-').reverse().join('.') : s);
  const own = () => $('own').value.replace(/\D/g, '');

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null && c !== undefined && c !== ''));
    return node;
  }

  /* cols: [başlık, değer(row), sayı mı] */
  function table(target, cols, rows) {
    const keep = cols.filter(Boolean);
    target.replaceChildren(
      el('thead', {}, el('tr', {}, ...keep.map(([t, , n]) => el('th', { className: n ? 'num' : '' }, t)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...keep.map(([, f, n]) => el('td', { className: n ? 'num' : '' }, f(r)))))));
  }

  function matches(f, q) {
    return [f.no, f.satici.ad, f.satici.vkn, f.alici.ad, f.alici.vkn, ...f.kalemler.map((k) => k.ad)]
      .join(' ').toLocaleLowerCase('tr').includes(q);
  }

  const lira = (k) => (k === null ? '' : money(k));

  /* cols: [başlık, değer, sayı mı]; TL sütunları yalnızca döviz faturası varsa gösterilir. */
  function summary(section, rows, cols) {
    $(section).hidden = !rows.length;
    table($(section).querySelector('table'), cols, rows);
  }

  function months(list) {
    const select = $('month');
    const current = select.value;
    const found = [...new Set(list.map((f) => f.tarih.slice(0, 7)).filter((m) => /^\d{4}-\d\d$/.test(m)))].sort().reverse();
    const name = (m) => new Date(m + '-01T12:00:00').toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    select.replaceChildren(el('option', { value: '' }, 'Tümü'), ...found.map((m) => el('option', { value: m }, name(m))));
    select.value = found.includes(current) ? current : '';
  }

  function ownHint(list, me) {
    const hint = $('ownhint');
    const guess = me ? '' : report.guessOwn(list);
    const unknown = me.length >= 10 && list.length && !list.some((f) => f.satici.vkn === me || f.alici.vkn === me);
    hint.hidden = !guess && !unknown;
    if (guess) {
      const f = list[0].satici.vkn === guess ? list[0].satici : list[0].alici;
      hint.replaceChildren(`Bütün faturalarda ${f.ad} (${guess}) var. `,
        el('button', { className: 'link', onclick: () => setOwn(guess) }, 'Bu benim, gelen/giden ayır'));
    } else if (unknown) hint.textContent = 'Yazdığınız VKN/TCKN hiçbir faturada geçmiyor.';
  }

  function setOwn(value) {
    $('own').value = value;
    $('own').dispatchEvent(new Event('change'));
    render();
  }

  function render() {
    const { unique, duplicates } = report.split(all);
    const from = $('from').value;
    const to = $('to').value;
    const q = $('search').value.trim().toLocaleLowerCase('tr');
    const me = own();
    months(unique);
    const month = $('month').value;
    shown = unique
      .filter((f) => (!month || f.tarih.startsWith(month)) && (!from || f.tarih >= from) && (!to || f.tarih <= to) && (!q || matches(f, q)))
      .sort((a, b) => a.tarih.localeCompare(b.tarih) || a.no.localeCompare(b.no));

    $('results').hidden = !all.length;
    const warned = shown.filter((f) => f.uyarilar.length).length;
    $('status').textContent = all.length
      ? `${shown.length} fatura gösteriliyor` + (duplicates.length ? `, ${duplicates.length} mükerrer atlandı` : '')
        + (warned ? `, ${warned} faturada uyarı var` : '')
      : '';
    $('errors').hidden = !errors.length;
    $('errors').querySelector('summary').textContent = `${errors.length} dosya okunamadı`;
    $('errors').querySelector('ul').replaceChildren(...errors.map((e) => el('li', {}, `${e.dosya}: ${e.hata}`)));

    $('totals').replaceChildren(...report.totals(shown, me).map((t) => el('div', { className: 'card' },
      el('small', {}, [t.yon, t.tur, `${t.adet} adet`].filter(Boolean).join(' · ')),
      el('strong', {}, `${money(t.odenecek)} ${t.para}`),
      el('small', {}, `KDV ${money(t.kdv)}` + (t.tevkifat ? ` · Tevkifat ${money(t.tevkifat)}` : '')))));

    ownHint(unique, me);
    const fx = report.hasForeign(shown);
    const vat = report.vatSummary(shown, me);
    $('fxhint').hidden = !vat.some((r) => r.kdvTl === null);
    table($('vat'), [
      me && ['Yön', (r) => r.yon],
      ['Tür', (r) => r.tur],
      ['KDV oranı', (r) => (r.oran < 0 ? '?' : `%${r.oran}`), true],
      vat.some((r) => r.kod) && ['İstisna kodu', (r) => r.kod],
      ['Matrah', (r) => money(r.matrah), true],
      ['KDV', (r) => money(r.kdv), true],
      ['Para', (r) => r.para],
      fx && ['Matrah (TL)', (r) => lira(r.matrahTl), true],
      fx && ['KDV (TL)', (r) => lira(r.kdvTl), true],
    ], vat);

    const head = [me && ['Yön', (r) => r.yon], ['Tür', (r) => r.tur], ['Kod', (r) => r.kod]];
    const rate = ['Oran', (r) => (r.oran < 0 ? '' : `%${r.oran}`), true];
    summary('withholding', report.withholdingSummary(shown, me), [...head, rate,
      ['Hesaplanan KDV', (r) => money(r.matrah), true], ['Tevkif edilen', (r) => money(r.kdv), true], ['Para', (r) => r.para],
      fx && ['Tevkif edilen (TL)', (r) => lira(r.kdvTl), true]]);
    summary('other', report.otherTaxSummary(shown, me), [...head, ['Vergi', (r) => r.ad], rate,
      ['Matrah', (r) => money(r.matrah), true], ['Tutar', (r) => money(r.kdv), true], ['Para', (r) => r.para],
      fx && ['Tutar (TL)', (r) => lira(r.kdvTl), true]]);

    table($('list'), [
      ['Tarih', (f) => date(f.tarih)],
      ['Fatura no', (f) => el('button', { className: 'link', onclick: () => open(f) }, f.no)],
      me && ['Yön', (f) => report.direction(f, me)],
      ['Tip', (f) => f.tip],
      ['Satıcı', (f) => f.satici.ad],
      ['Alıcı', (f) => f.alici.ad],
      ['KDV', (f) => money(f.kdv), true],
      ['Ödenecek', (f) => `${money(f.odenecek)} ${f.para}`, true],
      ['', (f) => (f.uyarilar.length ? el('span', { className: 'warn', title: f.uyarilar.join('\n') }, 'Kontrol edin') : '')],
    ], shown);
  }

  function partyBox(title, p) {
    return el('div', { className: 'card' }, el('small', {}, title), el('strong', {}, p.ad),
      el('div', {}, p.adres), el('div', {}, `VKN/TCKN: ${p.vkn}`), p.vergiDairesi && el('div', {}, `V.D.: ${p.vergiDairesi}`));
  }

  function open(f) {
    const items = el('table', {});
    table(items, [
      ['#', (k) => k.sira],
      ['Mal/Hizmet', (k) => k.ad],
      ['Miktar', (k) => (k.miktar === null ? '' : k.miktar.toLocaleString('tr-TR')), true],
      ['Birim fiyat', (k) => (k.birimFiyat === null ? '' : k.birimFiyat.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })), true],
      ['KDV', (k) => (k.kdvOrani === null ? '' : `%${k.kdvOrani}`), true],
      ['Tutar', (k) => money(k.tutar), true],
    ], f.kalemler);
    const sums = [['Mal/hizmet toplamı', f.malHizmet], f.iskonto && ['İskonto', f.iskonto], ['Vergiler', f.vergiToplami],
      ['Vergi dahil', f.vergiDahil], f.tevkifat && ['Tevkifat', f.tevkifat], ['Ödenecek', f.odenecek]].filter(Boolean);
    $('sheet').replaceChildren(...[
      el('h2', {}, `Fatura ${f.no}`),
      el('p', {}, [date(f.tarih), f.profil, f.tip, f.ettn && `ETTN ${f.ettn}`].filter(Boolean).join(' · ')),
      ...f.uyarilar.map((u) => el('p', { className: 'warn' }, u)),
      el('div', { className: 'cards' }, partyBox('Satıcı', f.satici), partyBox('Alıcı', f.alici)),
      items,
      el('table', { className: 'sums' }, el('tbody', {}, ...sums.map(([k, v]) =>
        el('tr', {}, el('th', {}, k), el('td', { className: 'num' }, `${money(v)} ${f.para}`))))),
      f.kur ? el('p', {}, `Kur: ${f.kur}`) : null,
      f.iban ? el('p', {}, `IBAN: ${f.iban}`) : null,
      f.vade ? el('p', {}, `Vade: ${date(f.vade)}`) : null,
      ...f.notlar.map((n) => el('p', { className: 'hint' }, n))].filter(Boolean));
    $('detail').showModal();
  }

  async function add(files) {
    $('status').textContent = 'Okunuyor…';
    for (const file of files) {
      const out = await load.load(file.name, new Uint8Array(await file.arrayBuffer()));
      all = all.concat(out.invoices);
      errors = errors.concat(out.errors);
    }
    render();
  }

  $('files').addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    add(files);
  });
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    document.addEventListener(type, (e) => {
      e.preventDefault();
      document.body.classList.toggle('dragging', type === 'dragenter' || type === 'dragover');
    });
  }
  document.addEventListener('drop', (e) => add([...e.dataTransfer.files]));
  $('sample').addEventListener('click', () => {
    $('own').value = sample.own;
    add(sample.list.map((s) => new File([s.text], s.name)));
  });
  for (const id of ['own', 'month', 'from', 'to', 'search']) $(id).addEventListener('input', render);
  $('clear').addEventListener('click', () => {
    all = [];
    errors = [];
    for (const id of ['month', 'from', 'to', 'search']) $(id).value = '';
    $('own').value = savedOwn();
    render();
  });
  $('export').addEventListener('click', () => {
    const data = xlsx.workbook(report.sheets(shown, own()));
    const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    el('a', { href: url, download: 'fatura-dokumu.xlsx' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $('close').addEventListener('click', () => $('detail').close());
  $('print').addEventListener('click', () => window.print());

  /* VKN yalnızca bu bilgisayarda saklanır. */
  function savedOwn() {
    try {
      return localStorage.getItem('vkn') || '';
    } catch (e) {
      return ''; // depolama kapalı olabilir
    }
  }
  $('own').value = savedOwn();
  $('own').addEventListener('change', () => {
    try {
      localStorage.setItem('vkn', own());
    } catch (e) { /* kaydedilemezse sorun değil */ }
  });
})();
