// Character styles inside the editor paragraphs: <span data-rs='{"b":1,...}'>.
// Paragraph content is always read back as characters + style and re-rendered
// from that, so the DOM never collects stray formatting.
import { h } from '../common/dom.js';
import { emojiSpanMap, fluentEmojiUrl, getCachedFluentEmojiBitmapUrl, ensureFluentEmojiBitmapUrl } from '../../engines/text/emojiGlyphs.js';

const cleanBg = (b) => {
  if (!b || (!b.fc && !b.bc)) return null;
  return { shape: b.shape || 'round', fc: b.fc || null, fo: b.fo ?? 1, bc: b.bc || null, bw: b.bw ?? 1.5, bo: b.bo ?? 1 };
};
const clean = (s) => { const o = {}; if (!s) return null; for (const k of ['b', 'i', 'u']) if (s[k]) o[k] = 1; if (s.c) o.c = s.c; if (s.nh) o.nh = 1; if (s.z > 0) o.z = Math.round(Number(s.z) * 10) / 10; else if (s.k && Math.abs(s.k - 1) > 0.001) o.k = s.k; if (s.f) o.f = s.f; if (s.v === 'sup' || s.v === 'sub') o.v = s.v; if (s.link) o.link = String(s.link); if (Number(s.ls)) o.ls = Number(s.ls); if (Number(s.cs) && Math.abs(Number(s.cs)) > 0.001) o.cs = Math.round(Number(s.cs) * 1000) / 1000; const bg = cleanBg(s.bg); if (bg) o.bg = bg; return Object.keys(o).length ? o : null; };
export const sig = (s) => JSON.stringify(clean(s) || {});

export function readPara(d) {
  const chars = [];
  const walk = (n, st) => {
    if (n.nodeType === 3) { for (const ch of Array.from(n.data)) chars.push({ ch: ch === '\u00a0' ? ' ' : ch, s: st }); return; }
    if (n.nodeType !== 1) return;
    if (n.tagName === 'BR') { chars.push({ ch: '\n', s: null }); return; }
    if (n.tagName === 'IMG' && n.dataset && n.dataset.emoji) {
      for (const ch of Array.from(n.dataset.emoji)) chars.push({ ch, s: st });
      return;
    }
    let s2 = st;
    if (n.dataset && n.dataset.rs) { try { s2 = { ...(st || {}), ...JSON.parse(n.dataset.rs) }; } catch (e) { /* ignore */ } }
    for (const c of n.childNodes) walk(c, s2);
  };
  for (const c of d.childNodes) walk(c, null);
  if (chars.length && chars[chars.length - 1].ch === '\n') chars.pop();
  return chars.map((c) => ({ ch: c.ch, s: clean(c.s) }));
}

let fontCss = (f) => null;
export function setFontCss(fn) { fontCss = fn; }
export function cssOf(s) {
  const st = {};
  if (s.b) st.fontWeight = '700';
  if (s.i) st.fontStyle = 'italic';
  if (s.u || s.link) st.textDecoration = 'underline';
  if (s.c) st.color = s.c;
  else if (s.link) st.color = '#1d4ed8';
  // z: absolute size in pt, shown relative to the paragraph's original size (--bs)
  const rel = (f) => (s.z > 0 ? `calc(${+(s.z * f).toFixed(2)}em / var(--bs, ${s.z}))` : Math.round((s.k || 1) * f * 100) + '%');
  if (s.z > 0 || s.k) st.fontSize = rel(1);
  if (s.v) { st.verticalAlign = s.v === 'sup' ? 'super' : 'sub'; st.fontSize = rel(0.65); }
  if (s.f) { const fam = fontCss(s.f); if (fam) st.fontFamily = fam; }
  if (s.cs) st.letterSpacing = s.cs + 'em';
  if (s.bg) {
    const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
    if (s.bg.fc) st.backgroundColor = rgba(s.bg.fc, s.bg.fo ?? 1);
    if (s.bg.bc && (s.bg.bw || 0) > 0) st.boxShadow = `inset 0 0 0 ${Math.max(1, s.bg.bw)}px ${rgba(s.bg.bc, s.bg.bo ?? 1)}`;
    st.borderRadius = s.bg.shape === 'sharp' ? '0px' : s.bg.shape === 'oval' ? '999px' : '4px';
    st.padding = '1px 3px';
    st.boxDecorationBreak = 'clone';
  }
  return st;
}
function makeInlineEmojiImg(emoji) {
  const cached = getCachedFluentEmojiBitmapUrl(emoji, 128);
  const src = cached || fluentEmojiUrl(emoji);
  const img = h('img', {
    class: 'te-emoji-inline',
    'data-emoji': emoji,
    alt: emoji,
    src,
    draggable: 'false',
  });
  if (!cached) {
    ensureFluentEmojiBitmapUrl(emoji, 128).then((pngUrl) => {
      if (pngUrl && img.isConnected && img.src !== pngUrl) img.src = pngUrl;
    }).catch(() => {});
  }
  return img;
}
export function renderPara(d, chars, breakSet = null) {
  d.textContent = '';
  const hasBreaks = !!(breakSet && breakSet.size);
  const fullText = chars.map((c) => c.ch).join('');
  const emMap = /[^\x00-\x7F]/.test(fullText) ? emojiSpanMap(fullText) : null;
  let i = 0;
  while (i < chars.length) {
    if (chars[i].ch === '\n') { d.append(h('br')); i++; continue; }
    const k = sig(chars[i].s);
    const emHit = emMap ? emMap.get(i) : null;
    if (emHit && fluentEmojiUrl(emHit.emoji)) {
      const img = makeInlineEmojiImg(emHit.emoji);
      if (hasBreaks && breakSet.has(i)) {
        const sp = k === '{}' ? h('span', { class: 'te-lb' }, img) : h('span', { class: 'te-lb', 'data-rs': k, style: cssOf(chars[i].s) }, img);
        d.append(sp);
      } else if (k === '{}') {
        d.append(img);
      } else {
        d.append(h('span', { 'data-rs': k, style: cssOf(chars[i].s) }, img));
      }
      i += emHit.len;
      continue;
    }
    if (hasBreaks && breakSet.has(i)) {
      const sp = k === '{}' ? h('span', { class: 'te-lb' }) : h('span', { class: 'te-lb', 'data-rs': k, style: cssOf(chars[i].s) });
      sp.textContent = chars[i].ch;
      d.append(sp);
      i++;
      continue;
    }
    let j = i; let txt = '';
    while (j < chars.length && chars[j].ch !== '\n' && !(hasBreaks && breakSet.has(j)) && sig(chars[j].s) === k && !(emMap && emMap.has(j) && fluentEmojiUrl(emMap.get(j).emoji))) { txt += chars[j].ch; j++; }
    if (k === '{}') d.append(document.createTextNode(txt));
    else { const sp = h('span', { 'data-rs': k, style: cssOf(chars[i].s) }); sp.textContent = txt; d.append(sp); }
    i = j;
  }
  d.dataset.lbKey = hasBreaks ? [...breakSet].sort((a, b) => a - b).join(',') : '';
  if (!chars.length || chars[chars.length - 1].ch === '\n') d.append(h('br'));
}
// paragraph -> engine ranges [{a,b,s}] (indexes over Array.from(text))
export function rangesOf(chars) {
  const out = [];
  chars.forEach((c, i) => {
    if (!c.s) return;
    const last = out[out.length - 1];
    if (last && last.b === i && sig(last.s) === sig(c.s)) last.b = i + 1;
    else out.push({ a: i, b: i + 1, s: { ...c.s } });
  });
  return out;
}
export function charsFrom(text, st) {
  const arr = Array.from(text).map((ch) => ({ ch, s: null }));
  for (const r of st || []) for (let i = r.a; i < r.b && i < arr.length; i++) arr[i].s = clean({ ...(arr[i].s || {}), ...r.s });
  return arr;
}
// character offset of a DOM point inside a paragraph (same counting as readPara)
export function offsetIn(d, node, off) {
  let n = 0, done = false;
  const walk = (x) => {
    if (done) return;
    if (x === node && x.nodeType === 3) { n += Array.from(x.data.slice(0, off)).length; done = true; return; }
    if (x === node) { for (let i = 0; i < off && i < x.childNodes.length; i++) walk(x.childNodes[i]); done = true; return; }
    if (x.nodeType === 3) { n += Array.from(x.data).length; return; }
    if (x.nodeType === 1 && x.tagName === 'BR') { n += 1; return; }
    if (x.nodeType === 1 && x.tagName === 'IMG' && x.dataset && x.dataset.emoji) { n += Array.from(x.dataset.emoji).length; return; }
    for (const c of x.childNodes) { walk(c); if (done) return; }
  };
  if (node === d) { for (let i = 0; i < off && i < d.childNodes.length; i++) walk(d.childNodes[i]); return n; }
  for (const c of d.childNodes) { walk(c); if (done) break; }
  return n;
}
export function pointAt(d, target, startSide = false) {
  let n = 0;
  const walker = document.createTreeWalker(d, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let last = null;
  for (let x = walker.nextNode(); x; x = walker.nextNode()) {
    if (x.nodeType === 3) {
      const arr = Array.from(x.data);
      if (startSide ? n + arr.length > target : n + arr.length >= target) return [x, arr.slice(0, target - n).join('').length];
      n += arr.length; last = x;
    } else if (x.tagName === 'IMG' && x.dataset && x.dataset.emoji) {
      const emLen = Array.from(x.dataset.emoji).length;
      const idx = [...x.parentNode.childNodes].indexOf(x);
      if (target <= n) return [x.parentNode, idx];
      if (startSide ? target < n + emLen : target <= n + emLen) return [x.parentNode, idx + 1];
      n += emLen; last = x;
    } else if (x.tagName === 'BR') { if (n === target) return [x.parentNode, [...x.parentNode.childNodes].indexOf(x)]; n += 1; }
  }
  if (!last) return [d, 0];
  if (last.nodeType === 3) return [last, last.data.length];
  return [last.parentNode, [...last.parentNode.childNodes].indexOf(last) + 1];
}

// Capture the character style at an upcoming edit point so browser DOM edits
// that drop a <span> (e.g. replacing across a .te-lb span or clearing a span)
// do not revert newly typed characters to an unstyled bare text node.
export function captureEditStyle(paraEl, range) {
  if (!paraEl || !range) return null;
  const chs = readPara(paraEl);
  if (!chs.length) return null;
  const s0 = offsetIn(paraEl, range.startContainer, range.startOffset);
  const e1 = range.collapsed ? s0 : offsetIn(paraEl, range.endContainer, range.endOffset);
  let src = null;
  if (!range.collapsed) {
    for (let i = Math.max(0, s0); i < Math.min(chs.length, e1); i++) {
      if (chs[i].s) { src = chs[i].s; break; }
    }
  } else if (range.startContainer.nodeType === 3 && range.startContainer.parentNode === paraEl && range.startContainer.data.length > 0) {
    return null;
  } else {
    src = (s0 > 0 && chs[s0 - 1] && chs[s0 - 1].s) || (chs[s0] && chs[s0].s) || null;
  }
  const style = clean(src);
  if (!style) return null;
  if (range.collapsed && s0 >= chs.length) delete style.link;
  return Object.keys(style).length ? { style, at: s0 } : null;
}

export function applyTypedStyle(paraEl, sel) {
  if (!paraEl) return -1;
  const chs = readPara(paraEl);
  if (paraEl._pendingStyle) {
    const st = paraEl._pendingStyle;
    delete paraEl._pendingStyle;
    delete paraEl._typedStyle;
    if (!chs.length) return -1;
    const off = sel && sel.rangeCount && paraEl.contains(sel.anchorNode) ? offsetIn(paraEl, sel.anchorNode, sel.anchorOffset) : chs.length;
    for (const c of chs) if (!c.s) c.s = { ...st };
    renderPara(paraEl, chs);
    return Math.min(off, chs.length);
  }
  const cap = paraEl._typedStyle;
  delete paraEl._typedStyle;
  if (!cap || !cap.style) return -1;
  if (!chs.length) { paraEl._pendingStyle = { ...cap.style }; return -1; }
  if (!sel || !sel.rangeCount || !paraEl.contains(sel.anchorNode)) return -1;
  const bareCaret = (sel.anchorNode.nodeType === 3 && sel.anchorNode.parentNode === paraEl) || sel.anchorNode === paraEl;
  if (!bareCaret) return -1;
  const curOff = offsetIn(paraEl, sel.anchorNode, sel.anchorOffset);
  const a = Math.max(0, Math.min(cap.at, curOff)), b = Math.min(chs.length, Math.max(cap.at, curOff));
  let changed = false;
  for (let i = a; i < b; i++) if (!chs[i].s) { chs[i].s = { ...cap.style }; changed = true; }
  if (!changed) return -1;
  renderPara(paraEl, chs);
  return Math.min(curOff, chs.length);
}
