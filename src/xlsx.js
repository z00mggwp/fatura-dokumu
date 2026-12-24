/* Bağımlılıksız .xlsx yazıcı. Metinler satır içi metin olarak yazılır, formül olarak çalışmaz. */
(function (root) {
  'use strict';
  const zip = typeof module !== 'undefined' ? require('./zip.js') : root.FD.zip;

  const esc = (s) => String(s)
    .replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const col = (i) => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

  /* stil: 0 düz, 1 başlık, 2 para, 3 tarih */
  function cell(value, type, ref) {
    if (value === null || value === undefined || value === '') return '';
    if (type === 'para') return `<c r="${ref}" s="2"><v>${value / 100}</v></c>`;
    if (type === 'sayi') return `<c r="${ref}"><v>${Number(value)}</v></c>`;
    if (type === 'tarih' && /^\d{4}-\d\d-\d\d$/.test(value)) {
      const serial = Date.parse(value + 'T00:00:00Z') / 86400000 + 25569;
      if (Number.isFinite(serial)) return `<c r="${ref}" s="3"><v>${serial}</v></c>`;
    }
    const style = type === 'baslik' ? ' s="1"' : '';
    return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(String(value).slice(0, 32000))}</t></is></c>`;
  }

  /* sheet: {name, columns: [{title, type, width}], rows: [[...]]} */
  function sheetXml(sheet) {
    const head = sheet.columns.map((c, i) => cell(c.title, 'baslik', col(i) + 1)).join('');
    const body = sheet.rows.map((row, r) =>
      `<row r="${r + 2}">` + row.map((v, i) => cell(v, sheet.columns[i].type, col(i) + (r + 2))).join('') + '</row>').join('');
    const cols = sheet.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 14}" customWidth="1"/>`).join('');
    const ref = `A1:${col(sheet.columns.length - 1)}${sheet.rows.length + 1}`;
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      + `<cols>${cols}</cols><sheetData><row r="1">${head}</row>${body}</sheetData><autoFilter ref="${ref}"/></worksheet>`;
  }

  function workbook(sheets) {
    const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const files = {
      '[Content_Types].xml': X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        + '<Default Extension="xml" ContentType="application/xml"/>'
        + `<Override PartName="/xl/workbook.xml" ContentType="${CT}sheet.main+xml"/>`
        + `<Override PartName="/xl/styles.xml" ContentType="${CT}styles+xml"/>`
        + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}worksheet+xml"/>`).join('')
        + '</Types>',
      '_rels/.rels': X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': X + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>`
        + sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
        + '</sheets></workbook>',
      'xl/_rels/workbook.xml.rels': X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
        + `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
      'xl/styles.xml': X + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
        + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
        + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        + '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/>'
        + '<xf numFmtId="4" applyNumberFormat="1"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs>'
        + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    };
    sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s)));
    const enc = new TextEncoder();
    return zip.zip(Object.entries(files).map(([name, data]) => ({ name, data: enc.encode(data) })));
  }

  const api = { workbook };
  if (typeof module !== 'undefined') module.exports = api;
  else root.FD.xlsx = api;
})(this);
