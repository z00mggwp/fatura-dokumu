/* "Örnekle dene" ve testler için tamamen uydurma faturalar. */
(function (root) {
  'use strict';
  const me = { vkn: '1111111111', ad: 'Örnek Kırtasiye Ltd. Şti.' };
  const supplier = { vkn: '2222222222', ad: 'Deneme Toptan A.Ş.' };
  const customer = { vkn: '3333333333', ad: 'Hayali Eğitim Kurumları A.Ş.' };

  const tl = (k) => (k / 100).toFixed(2);
  const m = (tag, k, cur) => `<cbc:${tag} currencyID="${cur}">${tl(k)}</cbc:${tag}>`;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

  const party = (tag, p) => `<cac:${tag}><cac:Party>
    <cac:PartyIdentification><cbc:ID schemeID="VKN">${p.vkn}</cbc:ID></cac:PartyIdentification>
    <cac:PartyName><cbc:Name>${esc(p.ad)}</cbc:Name></cac:PartyName>
    <cac:PostalAddress><cbc:StreetName>Deneme Sokak</cbc:StreetName><cbc:CityName>Ankara</cbc:CityName></cac:PostalAddress>
  </cac:Party></cac:${tag}>`;

  const subtotal = (rate, base, tax, cur, code, name) => `<cac:TaxSubtotal>${m('TaxableAmount', base, cur)}${m('TaxAmount', tax, cur)}
    <cbc:Percent>${rate}</cbc:Percent><cac:TaxCategory><cac:TaxScheme><cbc:Name>${name}</cbc:Name><cbc:TaxTypeCode>${code}</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`;

  /* lines: [ad, miktar, birim fiyat (kuruş), KDV oranı] */
  function build(o) {
    const cur = o.para || 'TRY';
    const lines = o.lines.map(([ad, q, price, rate]) => ({ ad, q, price, rate, total: q * price }));
    const net = lines.reduce((t, l) => t + l.total, 0);
    const rates = [...new Set(lines.map((l) => l.rate))].map((rate) => {
      const base = lines.filter((l) => l.rate === rate).reduce((t, l) => t + l.total, 0);
      return { rate, base, tax: Math.round((base * rate) / 100) };
    });
    const vat = rates.reduce((t, r) => t + r.tax, 0);
    const held = o.tevkifat ? Math.round((vat * o.tevkifat) / 100) : 0;
    return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ProfileID>${o.profil || 'TEMELFATURA'}</cbc:ProfileID>
  <cbc:ID>${o.no}</cbc:ID>
  <cbc:UUID>${o.ettn}</cbc:UUID>
  <cbc:IssueDate>${o.tarih}</cbc:IssueDate>
  <cbc:InvoiceTypeCode>${o.tip || (held ? 'TEVKIFAT' : 'SATIS')}</cbc:InvoiceTypeCode>
  <cbc:Note>Uydurma örnek faturadır.</cbc:Note>
  <cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>
  ${party('AccountingSupplierParty', o.satici)}
  ${party('AccountingCustomerParty', o.alici)}
  ${o.kur ? `<cac:PricingExchangeRate><cbc:CalculationRate>${o.kur}</cbc:CalculationRate></cac:PricingExchangeRate>` : ''}
  <cac:TaxTotal>${m('TaxAmount', vat, cur)}${rates.map((r) => subtotal(r.rate, r.base, r.tax, cur, '0015', 'KDV')).join('')}</cac:TaxTotal>
  ${held ? `<cac:WithholdingTaxTotal>${m('TaxAmount', held, cur)}${subtotal(o.tevkifat, vat, held, cur, '624', 'KDV Tevkifatı')}</cac:WithholdingTaxTotal>` : ''}
  <cac:LegalMonetaryTotal>${m('LineExtensionAmount', net, cur)}${m('TaxExclusiveAmount', net, cur)}${m('TaxInclusiveAmount', net + vat, cur)}${m('PayableAmount', net + vat - held, cur)}</cac:LegalMonetaryTotal>
  ${lines.map((l, i) => `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="C62">${l.q}</cbc:InvoicedQuantity>${m('LineExtensionAmount', l.total, cur)}
    <cac:TaxTotal>${m('TaxAmount', Math.round((l.total * l.rate) / 100), cur)}${subtotal(l.rate, l.total, Math.round((l.total * l.rate) / 100), cur, '0015', 'KDV')}</cac:TaxTotal>
    <cac:Item><cbc:Name>${esc(l.ad)}</cbc:Name></cac:Item><cac:Price>${m('PriceAmount', l.price, cur)}</cac:Price></cac:InvoiceLine>`).join('\n  ')}
</Invoice>
`;
  }

  const ettn = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const list = [
    { no: 'DNM2026000000101', tarih: '2026-11-03', satici: supplier, alici: me, lines: [['A4 kağıt (koli)', 10, 85000, 20], ['Ders kitabı', 40, 9500, 0]] },
    { no: 'DNM2026000000102', tarih: '2026-11-17', satici: supplier, alici: me, lines: [['Tükenmez kalem (kutu)', 25, 12000, 20], ['Defter', 200, 1850, 10]] },
    { no: 'ORN2026000000007', tarih: '2026-11-21', satici: me, alici: customer, profil: 'TICARIFATURA', lines: [['Kırtasiye seti', 150, 24000, 20]] },
    { no: 'ORN2026000000008', tarih: '2026-11-25', satici: me, alici: customer, tevkifat: 50, lines: [['Baskı ve ciltleme hizmeti', 1, 1500000, 20]] },
    { no: 'DNM2026000000115', tarih: '2026-11-28', satici: me, alici: supplier, tip: 'IADE', lines: [['A4 kağıt (hasarlı koli)', 1, 85000, 20]] },
  ].map((o, i) => ({ name: o.no + '.xml', text: build({ ...o, ettn: ettn(i + 1) }) }));

  const api = { build, list, own: me.vkn };
  if (typeof module !== 'undefined') module.exports = api;
  else root.FD.sample = api;
})(this);
