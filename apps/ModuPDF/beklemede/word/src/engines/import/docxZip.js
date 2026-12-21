// Offline dependency-free ZIP reader (DecompressionStream in browser, node:zlib in Node tests)
// and lightweight XML tree parser for .docx import.

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'function') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
  }
  const zlib = await import('node:zlib');
  return new Uint8Array(zlib.inflateRawSync(bytes));
}

export async function unzipDocx(uint8) {
  const u8 = uint8 instanceof Uint8Array ? uint8 : new Uint8Array(uint8);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65560); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Invalid DOCX/ZIP archive');
  const cdOff = dv.getUint32(eocd + 16, true);
  const entries = dv.getUint16(eocd + 10, true);
  const dec = new TextDecoder('utf-8');
  const files = new Map();
  let p = cdOff;
  for (let i = 0; i < entries && p + 46 <= u8.length; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const locOff = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || locOff + 30 > u8.length) continue;
    if (dv.getUint32(locOff, true) !== 0x04034b50) continue;
    const lNameLen = dv.getUint16(locOff + 26, true);
    const lExtraLen = dv.getUint16(locOff + 28, true);
    const dataStart = locOff + 30 + lNameLen + lExtraLen;
    const comp = u8.subarray(dataStart, dataStart + compSize);
    if (method === 0) files.set(name, comp.slice());
    else if (method === 8) files.set(name, await inflateRaw(comp));
  }
  return {
    files,
    readText: (path) => {
      const b = files.get(path);
      return b ? dec.decode(b) : '';
    },
  };
}

const decodeEntities = (s) => String(s || '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&amp;/g, '&');

function domNodeToTree(el) {
  const tag = el.tagName || el.nodeName || '';
  const local = el.localName || (tag.includes(':') ? tag.split(':')[1] : tag);
  const attrs = {};
  if (el.attributes) {
    for (let i = 0; i < el.attributes.length; i++) {
      const a = el.attributes[i];
      attrs[a.name] = a.value;
      if (a.name.includes(':')) attrs[a.name.split(':')[1]] = a.value;
    }
  }
  const children = [];
  let text = '';
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1) children.push(domNodeToTree(n));
    else if (n.nodeType === 3 || n.nodeType === 4) text += n.nodeValue || '';
  }
  return { tag, local, attrs, children, text };
}

export function parseXml(xmlStr) {
  const src = String(xmlStr || '');
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(src, 'application/xml');
      if (doc && doc.documentElement && !doc.querySelector('parsererror')) {
        return { tag: 'root', local: 'root', attrs: {}, children: [domNodeToTree(doc.documentElement)], text: '' };
      }
    } catch { /* fallback to linear parser */ }
  }
  const root = { tag: 'root', local: 'root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([A-Za-z0-9_.:-]+)\s*>|<([A-Za-z0-9_.:-]+)([^>]*)>/g;
  let lastIdx = 0;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (m.index > lastIdx) {
      const txt = decodeEntities(src.slice(lastIdx, m.index));
      if (txt) stack[stack.length - 1].text += txt;
    }
    lastIdx = re.lastIndex;
    if (m[1] !== undefined) {
      stack[stack.length - 1].text += m[1];
      continue;
    }
    if (m[2]) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (m[3]) {
      const tag = m[3];
      const local = tag.includes(':') ? tag.split(':')[1] : tag;
      let rawAttrs = m[4] || '';
      const selfClose = /\/\s*$/.test(rawAttrs);
      if (selfClose) rawAttrs = rawAttrs.replace(/\/\s*$/, '');
      const attrs = {};
      if (rawAttrs) {
        const attrRe = /([A-Za-z0-9_.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let am;
        while ((am = attrRe.exec(rawAttrs)) !== null) {
          const k = am[1];
          const val = decodeEntities(am[2] !== undefined ? am[2] : am[3]);
          attrs[k] = val;
          if (k.includes(':')) attrs[k.split(':')[1]] = val;
        }
      }
      const node = { tag, local, attrs, children: [], text: '' };
      stack[stack.length - 1].children.push(node);
      if (!selfClose) stack.push(node);
    }
  }
  return root;
}

export const findChild = (node, local) => (node?.children || []).find((c) => c.local === local) || null;
export const findChildren = (node, local) => (node?.children || []).filter((c) => c.local === local);
export function findAll(node, local, out = []) {
  for (const c of node?.children || []) {
    if (c.local === local) out.push(c);
    findAll(c, local, out);
  }
  return out;
}
