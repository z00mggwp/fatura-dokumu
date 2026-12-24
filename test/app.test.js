'use strict';
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const xml = require('../src/xml.js');
const ubl = require('../src/ubl.js');
const zip = require('../src/zip.js');
const xlsx = require('../src/xlsx.js');
const report = require('../src/report.js');
const { load } = require('../src/load.js');
const sample = require('../src/sample.js');

const enc = (s) => new TextEncoder().encode(s);
const invoices = () => sample.list.flatMap((s) => ubl.read(s.text));

test('tutarlar kuruşa kayıpsız çevrilir', () => {
  for (const [text, value] of [['1.005', 101], ['0.1', 10], ['12', 1200], ['.5', 50], ['-3.255', -326], ['', 0], ['abc', 0], ['1,5', 0]]) {
    assert.strictEqual(ubl.kurus(text), value, text);
  }
});

test('XML: ad alanı, CDATA, varlıklar, BOM', () => {
  const n = xml.parse('\uFEFF<?xml version="1.0"?><!-- x --><a:x xmlns:a="u" k="&amp;1"><a:y><![CDATA[<b>]]> &#x15F; &lt;</a:y><z/></a:x>');
  assert.strictEqual(n.name, 'x');
  assert.strictEqual(n.attrs.k, '&1');
  assert.strictEqual(n.children[0].text, '<b> ş <');
  assert.strictEqual(n.children.length, 2);
});

test('XML: bozuk ve DTD içeren girdiler reddedilir', () => {
  for (const bad of ['', '<a>', '<a></b>', '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>', '<a><!-- </a>', 'merhaba', '<a>'.repeat(500)]) {
    assert.throws(() => xml.parse(bad), Error, bad.slice(0, 30));
  }
});

test('XML: windows-1254 kodlaması okunur', () => {
  const bytes = Uint8Array.from([...enc('<?xml version="1.0" encoding="windows-1254"?><a>'), 0xfe, 0xf0, 0xfd, ...enc('</a>')]);
  assert.strictEqual(xml.parse(xml.decodeBytes(bytes)).text, 'şğı');
});

test('örnek faturalar uyarısız okunur', () => {
  const list = invoices();
  assert.strictEqual(list.length, 5);
  for (const f of list) assert.deepStrictEqual(f.uyarilar, [], f.no);
  const f = list[0];
  assert.strictEqual(f.satici.ad, 'Deneme Toptan A.Ş.');
  assert.strictEqual(f.alici.vkn, sample.own);
  assert.strictEqual(f.kdv, 170000);
  assert.strictEqual(f.odenecek, 1400000);
  assert.strictEqual(list[3].tevkifat, 150000);
  assert.strictEqual(list[3].odenecek, 1650000);
});

test('tutarsız fatura uyarı verir', () => {
  const text = sample.list[0].text.replace('<cbc:TaxAmount currencyID="TRY">1700.00', '<cbc:TaxAmount currencyID="TRY">1800.00');
  assert.ok(ubl.read(text)[0].uyarilar.length);
});

test('toplamda iskonto ayrı yazıldığında uyarı çıkmaz', () => {
  const text = sample.list[2].text.replace('<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="TRY">36000.00',
    '<cac:LegalMonetaryTotal><cbc:AllowanceTotalAmount currencyID="TRY">500.00</cbc:AllowanceTotalAmount><cbc:LineExtensionAmount currencyID="TRY">36500.00');
  assert.deepStrictEqual(ubl.read(text)[0].uyarilar, []);
});

test('zarf içindeki birden çok fatura bulunur', () => {
  const body = sample.list.slice(0, 2).map((s) => s.text.replace(/<\?xml[^>]*>/, '')).join('');
  assert.strictEqual(ubl.read(`<StandardBusinessDocument><Package>${body}</Package></StandardBusinessDocument>`).length, 2);
});

test('fatura olmayan XML anlaşılır hata verir', () => {
  assert.throws(() => ubl.read('<DespatchAdvice/>'), /e-fatura yok/);
});

test('gelen, giden ve iade ayrı toplanır', () => {
  const rows = report.vatSummary(invoices(), sample.own);
  const find = (yon, tur, oran) => rows.find((r) => r.yon === yon && r.tur === tur && r.oran === oran);
  assert.strictEqual(find('Gelen', 'Fatura', 20).matrah, 1150000);
  assert.strictEqual(find('Gelen', 'Fatura', 20).kdv, 230000);
  assert.strictEqual(find('Giden', 'Fatura', 20).kdv, 1020000);
  assert.strictEqual(find('Giden', 'İade', 20).kdv, 17000);
});

test('mükerrer fatura ayıklanır', () => {
  const list = invoices();
  const { unique, duplicates } = report.split([...list, list[1]]);
  assert.strictEqual(unique.length, 5);
  assert.strictEqual(duplicates.length, 1);
});

/* Gerçek dünyadaki gibi sıkıştırılmış (deflate) bir ZIP üretir. */
function deflated(name, data) {
  const stored = zip.zip([{ name, data: zlib.deflateRawSync(data) }]);
  const v = new DataView(stored.buffer);
  const dir = v.getUint32(stored.length - 6, true);
  v.setUint16(8, 8, true);
  v.setUint16(dir + 10, 8, true);
  return stored;
}

test('ZIP ve iç içe ZIP okunur, bozuk dosya diğerlerini durdurmaz', async () => {
  const inner = deflated('a/b.xml', enc(sample.list[0].text));
  const outer = zip.zip([
    { name: 'ic.zip', data: inner },
    { name: 'c.xml', data: enc(sample.list[1].text) },
    { name: 'bozuk.xml', data: enc('<a>') },
    { name: 'oku.txt', data: enc('x') },
  ]);
  const out = await load('hepsi.zip', outer);
  assert.strictEqual(out.invoices.length, 2);
  assert.strictEqual(out.invoices[0].dosya, 'hepsi.zip › ic.zip › a/b.xml');
  assert.strictEqual(out.errors.length, 1);
  assert.match((await load('x.pdf', enc('x'))).errors[0].hata, /XML ve ZIP/);
  assert.match((await load('x.zip', enc('değil'))).errors[0].hata, /ZIP/);
});

test('çok büyüyen ZIP girdisi reddedilir', async () => {
  const bomb = deflated('b.xml', Buffer.alloc(40 * 1024 * 1024));
  assert.match((await load('b.zip', bomb)).errors[0].hata, /çok büyük/);
});

test('Excel dosyası altı sayfa içerir ve formül yazmaz', async () => {
  const list = invoices();
  list[0].satici = { ...list[0].satici, ad: '=HYPERLINK("x") <&\u0001' };
  const bytes = xlsx.workbook(report.sheets(list, sample.own));
  const files = await zip.unzip(bytes, () => true);
  const sheets = files.filter((f) => f.name.startsWith('xl/worksheets/'));
  assert.strictEqual(sheets.length, 6);
  const first = new TextDecoder().decode(sheets[0].data);
  assert.ok(!first.includes('<f>'));
  assert.ok(first.includes('=HYPERLINK(&quot;x&quot;) &lt;&amp;</t>'));
  for (const f of files) xml.parse(new TextDecoder().decode(f.data));
});

const base = { no: 'T1', ettn: 't1', tarih: '2026-10-01', satici: { vkn: '1', ad: 'a' }, alici: { vkn: '2', ad: 'b' } };
const make = (o) => ubl.read(sample.build({ ...base, lines: [['x', 1, 10000, 20]], ...o }))[0];

test('döviz faturasının TL karşılığı kurla hesaplanır, kur yoksa boş kalır', () => {
  const usd = make({ para: 'USD', kur: '40.5' });
  const [row] = report.vatSummary([usd], '2');
  assert.deepStrictEqual([row.matrah, row.kdv, row.matrahTl, row.kdvTl], [10000, 2000, 405000, 81000]);
  const [mixed] = report.vatSummary([usd, make({ para: 'USD', ettn: 't2' })], '2');
  assert.deepStrictEqual([mixed.kdv, mixed.matrahTl, mixed.kdvTl], [4000, null, null]);
  assert.strictEqual(report.hasForeign([make({})]), false);
});

test('tevkifat ve KDV dışı vergiler ayrı özetlenir', () => {
  const [w] = report.withholdingSummary([make({ tevkifat: 50 })], '1');
  assert.deepStrictEqual([w.yon, w.kod, w.oran, w.matrah, w.kdv], ['Giden', '624', 50, 2000, 1000]);
  const oiv = '<cac:TaxSubtotal><cbc:TaxableAmount>100.00</cbc:TaxableAmount><cbc:TaxAmount>10.00</cbc:TaxAmount><cbc:Percent>10</cbc:Percent>'
    + '<cac:TaxCategory><cac:TaxScheme><cbc:Name>ÖİV</cbc:Name><cbc:TaxTypeCode>4080</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>';
  const text = sample.build({ ...base, lines: [['hat', 1, 10000, 20]] })
    .replace('</cac:TaxTotal>', oiv)
    .replace('<cbc:TaxAmount currencyID="TRY">20.00', '<cbc:TaxAmount currencyID="TRY">30.00');
  const f = ubl.read(text)[0];
  assert.deepStrictEqual([f.kdv, f.digerVergi, f.uyarilar], [2000, 1000, []]);
  assert.strictEqual(report.otherTaxSummary([f], '')[0].ad, 'ÖİV');
  assert.strictEqual(report.vatSummary([f], '').length, 1);
});

test('istisna kodu KDV özetinde ayrı satır olur', () => {
  const text = sample.build({ ...base, lines: [['ihraç', 1, 10000, 0]] })
    .replace(/<cac:TaxScheme><cbc:Name>KDV/g, '<cbc:TaxExemptionReasonCode>301</cbc:TaxExemptionReasonCode><cac:TaxScheme><cbc:Name>KDV');
  assert.strictEqual(report.vatSummary(ubl.read(text), '')[0].kod, '301');
});

test('çok kalemli faturada satır yuvarlaması uyarı sayılmaz', () => {
  const text = sample.build({ ...base, lines: Array.from({ length: 200 }, () => ['x', 1, 333, 20]) });
  /* Toplu hesap 133,20; her satır ayrı yuvarlanınca 134,00 eder. Fatura düzeyindeki iki yeri değiştir. */
  const [head, ...rest] = text.split('<cac:InvoiceLine>');
  const shifted = [head.split('>133.20<').join('>134.00<'), ...rest].join('<cac:InvoiceLine>');
  const f = ubl.read(shifted)[0];
  assert.strictEqual(f.kdv, 13400);
  assert.deepStrictEqual(f.uyarilar, []);
});

test('kendi VKN yalnızca tek aday varsa tahmin edilir', () => {
  assert.strictEqual(report.guessOwn(invoices()), sample.own);
  assert.strictEqual(report.guessOwn([make({}), make({ ettn: 't2' })]), '');
});
