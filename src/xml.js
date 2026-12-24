/* Küçük, bağımlılıksız XML okuyucu. Ad alanı öneklerini atar, DTD işlemez. */
(function (root) {
  'use strict';
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const MAX_DEPTH = 100;

  function decode(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => {
      if (e[0] !== '#') return Object.prototype.hasOwnProperty.call(ENT, e) ? ENT[e] : m;
      const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : m;
    });
  }

  const local = (name) => name.slice(name.indexOf(':') + 1);

  function parse(text) {
    const doc = { name: '#doc', attrs: {}, children: [], text: '' };
    const stack = [doc];
    let i = 0;
    const len = text.length;
    const skipTo = (end, from) => {
      const j = text.indexOf(end, from);
      if (j < 0) throw new Error('XML yarıda kesilmiş');
      return j + end.length;
    };
    const tagRe = /<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;
    const attrRe = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    while (i < len) {
      const lt = text.indexOf('<', i);
      const top = stack[stack.length - 1];
      if (lt < 0) break;
      if (lt > i) top.text += decode(text.slice(i, lt));
      if (text.startsWith('<!--', lt)) i = skipTo('-->', lt + 4);
      else if (text.startsWith('<![CDATA[', lt)) {
        i = skipTo(']]>', lt + 9);
        top.text += text.slice(lt + 9, i - 3);
      } else if (text.startsWith('<?', lt)) i = skipTo('?>', lt + 2);
      else if (text.startsWith('<!', lt)) throw new Error('DTD içeren XML desteklenmiyor');
      else if (text[lt + 1] === '/') {
        i = skipTo('>', lt + 2);
        const name = local(text.slice(lt + 2, i - 1).trim());
        if (stack.length < 2 || top.name !== name) throw new Error('XML etiketleri uyuşmuyor: ' + name);
        stack.pop();
      } else {
        tagRe.lastIndex = lt;
        const m = tagRe.exec(text);
        if (!m) throw new Error('Geçersiz XML etiketi');
        const node = { name: local(m[1]), attrs: {}, children: [], text: '' };
        for (const a of m[2].matchAll(attrRe)) node.attrs[local(a[1])] = decode(a[2] !== undefined ? a[2] : a[3]);
        top.children.push(node);
        if (!m[3]) {
          if (stack.length > MAX_DEPTH) throw new Error('XML çok derin');
          stack.push(node);
        }
        i = tagRe.lastIndex;
      }
    }
    if (stack.length !== 1 || !doc.children.length) throw new Error('XML eksik ya da boş');
    return doc.children[0];
  }

  /* Baytları, BOM'a ve XML bildirimindeki kodlamaya göre metne çevirir. */
  function decodeBytes(bytes) {
    let enc = 'utf-8';
    if (bytes[0] === 0xff && bytes[1] === 0xfe) enc = 'utf-16le';
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) enc = 'utf-16be';
    else {
      const head = String.fromCharCode.apply(null, bytes.subarray(0, 200));
      const m = /<\?xml[^>]*encoding\s*=\s*["']([\w-]+)["']/.exec(head);
      if (m) enc = m[1];
    }
    return new TextDecoder(enc).decode(bytes);
  }

  const api = { parse, decodeBytes };
  if (typeof module !== 'undefined') module.exports = api;
  else (root.FD = root.FD || {}).xml = api;
})(this);
