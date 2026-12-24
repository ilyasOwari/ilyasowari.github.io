import { storyFootClearsFor } from '../../model/deletedFootprints.js';
// Draws user-inserted text boxes and images on the output page.
import { fmtNum as f } from '../pdf/lexer.js';
import { mul, transformBox } from '../../core/geometry.js';
import { insertedTextOps } from './insertedText.js';
import { shapePdfOps } from '../shapes/shapePdf.js';
import { coverFillOps } from './coverOps.js';
import { boxOps } from './boxOps.js';
import { uiRotMat } from './uiSpace.js';
import { boxGeom, roomAround } from '../../model/textBox.js';
import { blockRect } from '../../model/blockOps.js';
import { imgSrc } from '../../core/imageStore.js';
import { bakeImageEraseUrl } from '../image/maskCrop.js';
const mstr = (m) => m.map(f).join(' ');

export async function drawInsertedBlock(env, an, pageModel, b, xobjs, extraFonts, extraGs = new Map(), nextIdx = null) {
  if (b && b._autoPadFill && pageModel && pageModel.whiteBg) return [];
  if (b && (b._safeWatermark || b.watermark) && pageModel && pageModel.hideWatermark) return [];
  const out = [];
  const doc = env.doc;
  const alloc = nextIdx || (() => { let n = 0; while (xobjs.has('PIM' + (++n))) {} return n; });
  const bs = b.s || 1;
  for (const p of b.parts || []) {
    if (p.kind === 'insimg' && p.img && !p.inline) out.push(...await drawImagePart(env, an, b, p, xobjs, extraFonts, alloc));
    else if (p.kind === 'instext' && p.inserted) {
      const rotM = uiRotMat(b);
      if (rotM) out.push(`q ${mstr(mul(an.Minv, mul(rotM, an.M)))} cm`);
      out.push(...await insertedTextOps(env, an, { x: b.x + p.dx * bs, y: b.y + p.dy * bs, s: bs * (p.sc || 1), bw: p.dw, bh: p.dh, inserted: p.inserted }, extraFonts, extraGs, xobjs));
      if (rotM) out.push('Q');
    }
  }
  if (!b.inserted) return out;
  const s = b.s || 1;
  const ins = b.inserted;
  if (ins.type === 'image') {
    let url = imgSrc(ins);
    if (!url) return out;
    const footClears = b._storyVisual ? storyFootClearsFor(pageModel, b).map((e) => ({ ...e, keepLines: true })) : [];
    const transparentErases = (b.erase || []).filter((e) => !e.fill && (b._storyVisual || e.mode === 'transparent')).concat(footClears);
    const opaqueErases = (b.erase || []).filter((e) => e.fill || (!b._storyVisual && e.mode !== 'transparent'));
    if (transparentErases.length && typeof document !== 'undefined') {
      url = await bakeImageEraseUrl(url, b.bw, b.bh, (b.erase || []).concat(footClears));
    }
    const img = await embedDataUrl(doc, url);
    const name = `PIM${alloc()}`;
    xobjs.set(name, img.ref);
    const w = b.bw * s, h = b.bh * s;
    const rotM = uiRotMat(b);
    const m0 = [w, 0, 0, -h, b.x, b.y + h];
    const m = rotM ? mul(mul(m0, rotM), an.Minv) : mul(m0, an.Minv);
    out.push(`q ${mstr(m)} cm /${name} Do Q`);
    if (!(transparentErases.length && typeof document !== 'undefined')) {
      for (const e of opaqueErases) {
        const pr = { x: b.x + e.x * s, y: b.y + e.y * s, w: e.w * s, h: e.h * s, mode: e.mode, fill: e.fill };
        if (pr.fill) { out.push(...coverFillOps(an, pr)); continue; }
        const bb = transformBox(an.Minv, { x0: pr.x, y0: pr.y, x1: pr.x + pr.w, y1: pr.y + pr.h });
        out.push(`q 1 g ${f(bb.x0)} ${f(bb.y0)} ${f(bb.x1 - bb.x0)} ${f(bb.y1 - bb.y0)} re f Q`);
      }
    }
  } else if (ins.type === 'text') {
    out.push(...await insertedTextOps(env, an, b, extraFonts, extraGs, xobjs));
  } else if (ins.type === 'shape') {
    out.push(...shapePdfOps(env, an, b, extraGs));
  }
  return out;
}

export async function drawInsertedItems(env, an, pageModel, xobjs, extraFonts, extraGs = new Map(), opts = {}) {
  const out = [];
  let n = 0;
  const nextIdx = () => { while (xobjs.has('PIM' + (++n))) {} return n; };
  const layer = opts.layer || 'all';
  const blocks = layer === 'behind'
    ? pageModel.blocks.filter((b) => !b._scanCutout && b.free && b.behind)
    : layer === 'front'
      ? pageModel.blocks.filter((b) => !b._scanCutout && !b.free)
        .concat(pageModel.blocks.filter((b) => !b._scanCutout && b.free && !b.behind), pageModel.blocks.filter((b) => b._scanCutout))
      : orderFreeLast(pageModel.blocks);
  for (const b of blocks) out.push(...await drawInsertedBlock(env, an, pageModel, b, xobjs, extraFonts, extraGs, nextIdx));
  return out;
}
// one embedded XObject per distinct picture in a document (same id -> same ref)
const embedCache = new WeakMap();
async function embedDataUrl(doc, url) {
  let m = embedCache.get(doc);
  if (!m) { m = new Map(); embedCache.set(doc, m); }
  if (!m.has(url)) {
    const bytes = dataUrlToBytes(url);
    m.set(url, /png/.test(url.slice(0, 30)) ? doc.embedPng(bytes) : doc.embedJpg(bytes));
  }
  return m.get(url);
}
export function dataUrlToBytes(u) {
  const b64 = u.split(',')[1] || '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// image inserted inside a text block (with optional caption below it)
export async function drawImagePart(env, an, b, p, xobjs, extraFonts, nextN) {
  const out = [];
  const doc = env.doc;
  const bs = b.s || 1, s = bs * (p.sc || 1);
  const x = b.x + p.dx * bs, y = b.y + p.dy * bs;
  const w = p.img.iw * s, ih = p.img.ih * s;
  let url = imgSrc(p.img);
  if (!url) return out;
  if (p.erase && p.erase.length && typeof document !== 'undefined') {
    url = await bakeImageEraseUrl(url, p.dw, p.dh, p.erase);
  }
  const img = await embedDataUrl(doc, url);
  const name = `PIM${nextN()}`;
  xobjs.set(name, img.ref);
  const rotM = uiRotMat(b);
  const m0 = [w, 0, 0, -ih, x, y + ih];
  const m = rotM ? mul(mul(m0, rotM), an.Minv) : mul(m0, an.Minv);
  out.push(`q ${mstr(m)} cm /${name} Do Q`);
  if (p.img.caption) {
    const pf = await env.fonts.get('Carlito-Italic.ttf');
    extraFonts.set(pf.name, pf.font.ref);
    const size = p.img.capSize * s;
    const tw = pf.font.widthOfTextAtSize(p.img.caption, size);
    const m = mul([size, 0, 0, -size, x + Math.max(0, (w - tw) / 2), y + ih + size * 1.05], an.Minv);
    out.push(`q 0.25 0.27 0.32 rg BT /${pf.name} 1 Tf ${mstr(m)} Tm ${pf.font.encodeText(p.img.caption).toString()} Tj ET Q`);
  }
  return out;
}

// free (floating) blocks are drawn last: on top of everything
export function orderFreeLast(blocks) {
  return blocks.filter((b) => !b._scanCutout && b.free && b.behind)
    .concat(
      blocks.filter((b) => !b._scanCutout && !b.free),
      blocks.filter((b) => !b._scanCutout && b.free && !b.behind && b._storyVisual),
      blocks.filter((b) => !b._scanCutout && b.free && !b.behind && !b._storyVisual),
      blocks.filter((b) => b._scanCutout),
    );
}
// box (border / fill) behind an original text block
export function blockBoxOps(env, an, b, extraGs, page = null) {
  if (!b.box) return [];
  const g = boxGeom(blockRect(b), b.box, 10, page ? roomAround(page, b) : null);
  const rotM = uiRotMat(b);
  const m = rotM ? mul(rotM, an.Minv) : an.Minv;
  return [`q ${m.map(f).join(' ')} cm`, ...boxOps(env, extraGs, g, b.box), 'Q'];
}
