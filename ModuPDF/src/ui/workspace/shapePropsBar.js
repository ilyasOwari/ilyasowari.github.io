// fix135: compact "Öneri 4" property pill for a selected vector shape:
// 1) Kenarlık (3 quick colors + rainbow custom picker), 2) Kalınlık (− N px +, 1-10 px),
// 3) Dolgu (closed shapes only: no-fill + paint bucket), 4) Opaklık (droplet + scrubbable / typeable %),
// 5) "+ Büküm" (curved arrow only). No delete button (user request).
import { h } from '../common/dom.js';
import { t } from '../../i18n/i18n.js';
import { findBlock } from '../../model/blockOps.js';
import { isClosedShape, clampStrokeWidth, clampOpacity } from '../../engines/shapes/shapeGeom.js';
import { paintInsertedShape } from './shapeSvg.js';
import { addCurvedArrowBend } from './shapeBendActions.js';

const QUICK_STROKES = ['#000000', '#2563eb', '#dc2626'];
const QUICK_FILLS = ['#ffffff', '#fef08a', '#bfdbfe', '#bbf7d0', '#fecaca', '#e9d5ff', '#fed7aa', '#e2e8f0'];
const QUICK_KEYS = ['shapeStrokeBlack', 'shapeStrokeBlue', 'shapeStrokeRed'];
const SVG_OPEN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const ICON_NONE = SVG_OPEN + '<circle cx="12" cy="12" r="8.5"/><path d="M6 18 18 6"/></svg>';
const ICON_BUCKET = SVG_OPEN + '<path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z"/><path d="m5 2 5 5"/><path d="M2 13h15"/><path d="M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z" class="spb-bucket-drop"/></svg>';
const ICON_DROP = SVG_OPEN + '<path d="M12 3.2s6 6.4 6 10.6a6 6 0 0 1-12 0c0-4.2 6-10.6 6-10.6Z"/></svg>';
const SCRUB_PX_PER_PCT = 2; // 2 px of horizontal drag = 1 %
const DRAG_THRESHOLD = 3;

const normHex = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null);

export class ShapePropsBar {
  constructor(app) {
    this.app = app;
    this.pageId = null;
    this.blockId = null;
    this._scrub = null;
    this._stepHold = null;
    this._editing = false;
    this.el = h('div', { class: 'spb', 'data-testid': 'shape-props-bar', hidden: true });
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.build();
  }

  getTarget() {
    const s = this.app.session;
    if (!s || !this.pageId || !this.blockId) return null;
    const page = s.pages.find((p) => p.id === this.pageId);
    const block = page ? findBlock(page, this.blockId) : null;
    if (!block || !block.inserted || block.inserted.type !== 'shape') return null;
    return { page, block };
  }

  commitPatch(patch) {
    const tg = this.getTarget();
    if (!tg) return;
    this.app.controller.commit(tg.page, 'shape', (p) => {
      const b = findBlock(p, this.blockId);
      if (!b || !b.inserted || b.inserted.type !== 'shape') return false;
      Object.assign(b.inserted, patch);
      if (!b.inserted.stroke && !b.inserted.fill) b.inserted.stroke = '#1e293b';
      return true;
    });
    this.syncFromTarget();
  }

  repaintTarget(tg) {
    const v = this.app.workspace && this.app.workspace.view(tg.page.id);
    const rec = v && v.blockEls && v.blockEls.get(tg.block.id);
    if (rec) paintInsertedShape(tg.block, rec.el, v.z);
  }

  livePreviewOpacity(val) {
    const tg = this.getTarget();
    if (!tg) return;
    tg.block.inserted.opacity = val;
    this.repaintTarget(tg);
  }

  // Commit an opacity change as ONE undo step (restores the pre-change value first so the
  // snapshot captured by commit() holds the original opacity).
  commitOpacity(val, orig) {
    const tg = this.getTarget();
    if (!tg) return;
    const v = clampOpacity(val);
    if (orig !== null && orig !== undefined) tg.block.inserted.opacity = orig;
    if (orig !== null && orig !== undefined && Math.abs(clampOpacity(orig) - v) < 0.0001) {
      this.repaintTarget(tg);
      this.syncFromTarget();
      return;
    }
    this.commitPatch({ opacity: v });
  }

  currentOpacity() {
    const tg = this.getTarget();
    return tg ? clampOpacity(tg.block.inserted.opacity) : 1;
  }

  clearStepHold() {
    const hld = this._stepHold;
    if (!hld) return;
    this._stepHold = null;
    clearTimeout(hld.delay);
    clearInterval(hld.iv);
    if (hld.onUp) {
      window.removeEventListener('pointerup', hld.onUp, true);
      window.removeEventListener('pointercancel', hld.onUp, true);
    }
  }

  bindWidthStepper(btn, dir) {
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.stepWidth(dir);
      }
    });
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || btn.disabled) return;
      const tg = this.getTarget();
      if (!tg) return;
      e.preventDefault();
      this.clearStepHold();
      const orig = Math.round(clampStrokeWidth(tg.block.inserted.strokeWidth));
      let cur = orig;
      const hld = { delay: null, iv: null, onUp: null };
      const step = () => {
        const curTg = this.getTarget();
        if (!curTg) { this.clearStepHold(); return; }
        const next = clampStrokeWidth(cur + dir);
        if (next === cur) {
          clearTimeout(hld.delay);
          clearInterval(hld.iv);
          hld.delay = null; hld.iv = null;
          return;
        }
        cur = next;
        curTg.block.inserted.strokeWidth = cur;
        this.widthVal.textContent = cur + ' px';
        this.widthMinus.disabled = cur <= 1;
        this.widthPlus.disabled = cur >= 10;
        this.repaintTarget(curTg);
      };
      const finish = () => {
        if (this._stepHold !== hld) return;
        this.clearStepHold();
        const curTg = this.getTarget();
        if (curTg) curTg.block.inserted.strokeWidth = orig;
        if (cur !== orig) this.commitPatch({ strokeWidth: cur });
        else this.syncFromTarget();
      };
      hld.onUp = finish;
      this._stepHold = hld;
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      window.addEventListener('pointerup', finish, true);
      window.addEventListener('pointercancel', finish, true);
      btn.addEventListener('lostpointercapture', finish, { once: true });
      step();
      hld.delay = setTimeout(() => {
        if (this._stepHold === hld) hld.iv = setInterval(step, 75);
      }, 320);
    });
  }

  stepWidth(dir) {
    const tg = this.getTarget();
    if (!tg) return;
    const cur = Math.round(clampStrokeWidth(tg.block.inserted.strokeWidth));
    const next = clampStrokeWidth(cur + dir);
    if (next !== cur) this.commitPatch({ strokeWidth: next });
  }

  build() {
    // 1. Kenarlık: 3 quick colors + rainbow custom picker
    this.strokeDots = QUICK_STROKES.map((col, i) => h('button', {
      type: 'button',
      class: 'spb-dot',
      'data-color': col,
      'data-testid': 'spb-stroke-' + col.slice(1),
      style: { background: col },
      title: t(QUICK_KEYS[i]),
      'aria-label': t(QUICK_KEYS[i]),
      onclick: () => this.commitPatch({ stroke: col }),
    }));
    const onStrokePick = (e) => { if (e && e.target && e.target.value) this.commitPatch({ stroke: e.target.value }); };
    this.strokeInput = h('input', {
      type: 'color',
      class: 'spb-native-overlay',
      'data-testid': 'spb-stroke-color',
      title: t('shapeCustomColor'),
      'aria-label': t('shapeCustomColor'),
      oninput: onStrokePick,
      onchange: onStrokePick,
    });
    this.strokeWheel = h('span', {
      class: 'spb-wheel',
      'data-testid': 'spb-stroke-custom',
      'aria-hidden': 'true',
    });
    // fix136: "Kenarlıksız" (no stroke) button, closed shapes only
    this.strokeNoneBtn = h('button', {
      type: 'button',
      class: 'spb-ico spb-fillnone spb-strokenone',
      'data-testid': 'spb-stroke-none',
      title: t('shapeNoStroke'),
      'aria-label': t('shapeNoStroke'),
      html: ICON_NONE,
      onclick: () => this.commitPatch({ stroke: 'none' }),
    });
    const strokeGrp = h('div', { class: 'spb-grp', 'data-testid': 'spb-stroke-group' },
      h('span', { class: 'spb-lbl' }, t('shapeStrokeColor')),
      h('div', { class: 'spb-row' }, this.strokeNoneBtn, ...this.strokeDots, h('span', { class: 'spb-pick' }, this.strokeWheel, this.strokeInput)),
    );

    // 2. Kalınlık: − N px + stepper (1-10 px, tap or hold to repeat)
    this.widthMinus = h('button', {
      type: 'button', class: 'spb-step', 'data-testid': 'spb-width-minus',
      title: t('shapeWidthDec'), 'aria-label': t('shapeWidthDec'),
    }, '−');
    this.widthPlus = h('button', {
      type: 'button', class: 'spb-step', 'data-testid': 'spb-width-plus',
      title: t('shapeWidthInc'), 'aria-label': t('shapeWidthInc'),
    }, '+');
    this.bindWidthStepper(this.widthMinus, -1);
    this.bindWidthStepper(this.widthPlus, 1);
    this.widthVal = h('span', { class: 'spb-wval', 'data-testid': 'spb-width-val' }, '2 px');
    const widthGrp = h('div', { class: 'spb-grp', 'data-testid': 'spb-width-group' },
      h('span', { class: 'spb-lbl' }, t('shapeStrokeWidth')),
      h('div', { class: 'spb-stepper' }, this.widthMinus, this.widthVal, this.widthPlus),
    );

    // 3. Dolgu (closed shapes only): no-fill + paint bucket
    this.fillNoneBtn = h('button', {
      type: 'button',
      class: 'spb-ico spb-fillnone',
      'data-testid': 'spb-fill-none',
      title: t('shapeFillNone'),
      'aria-label': t('shapeFillNone'),
      html: ICON_NONE,
      onclick: () => {
        const tg = this.getTarget();
        if (!tg) return;
        const next = { fill: null };
        if (!tg.block.inserted.stroke || tg.block.inserted.stroke === 'none') next.stroke = '#1d4ed8';
        this.commitPatch(next);
      },
    });
    const onFillPick = (e) => {
      if (e && e.target && e.target.value) this.commitPatch({ fill: e.target.value });
    };
    this.fillInput = h('input', {
      type: 'color',
      class: 'spb-native-overlay',
      'data-testid': 'spb-fill-color',
      title: t('shapeCustomColor'),
      'aria-label': t('shapeCustomColor'),
      value: '#fef08a',
      oninput: onFillPick,
      onchange: onFillPick,
    });
    this.fillSwatches = QUICK_FILLS.map((col) => h('button', {
      type: 'button',
      class: 'spb-fsw',
      'data-color': col,
      'data-testid': 'spb-fill-sw-' + col.slice(1),
      style: { background: col },
      title: col.toUpperCase(),
      'aria-label': col.toUpperCase(),
      onclick: (e) => { e.stopPropagation(); this.commitPatch({ fill: col }); this.closeFillPop(); },
    }));
    const customFillLbl = h('label', {
      class: 'spb-fsw spb-fsw-custom',
      title: t('shapeCustomColor'),
      'aria-label': t('shapeCustomColor'),
      onclick: (e) => e.stopPropagation(),
    }, '+', this.fillInput);
    this.fillPop = h('div', { class: 'spb-fill-pop', 'data-testid': 'spb-fill-pop', hidden: true },
      ...this.fillSwatches, customFillLbl,
    );
    this.fillBucket = h('button', {
      type: 'button',
      class: 'spb-ico spb-bucket',
      'data-testid': 'spb-fill-bucket',
      title: t('shapeFillColor'),
      'aria-label': t('shapeFillColor'),
      html: ICON_BUCKET,
      onclick: (e) => { e.stopPropagation(); this.toggleFillPop(); },
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('pointerdown', (e) => {
        if (this.fillPop && !this.fillPop.hidden && !this.fillPop.contains(e.target) && !this.fillBucket.contains(e.target)) {
          this.closeFillPop();
        }
      }, true);
    }
    this.fillSep = h('div', { class: 'spb-sep', 'data-testid': 'spb-fill-sep' });
    this.fillGrp = h('div', { class: 'spb-grp', 'data-testid': 'spb-fill-group' },
      h('span', { class: 'spb-lbl' }, t('shapeFillColor')),
      h('div', { class: 'spb-row' }, this.fillNoneBtn, h('span', { class: 'spb-pick spb-fill-wrap' }, this.fillBucket, this.fillPop)),
    );

    // 4. Opaklık: droplet + % (horizontal drag scrub, click to type)
    this.opVal = h('span', { class: 'spb-opval', 'data-testid': 'spb-opacity-val' }, '100%');
    this.opInput = h('input', {
      type: 'text',
      inputmode: 'numeric',
      class: 'spb-opinput',
      'data-testid': 'spb-opacity-input',
      'aria-label': t('shapeOpacity'),
      hidden: true,
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); this.finishEdit(true); this.opInput.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); this.finishEdit(false); this.opInput.blur(); }
      },
      onblur: () => this.finishEdit(true),
      onpointerdown: (e) => e.stopPropagation(),
    });
    this.opBox = h('div', {
      class: 'spb-op',
      'data-testid': 'spb-opacity',
      title: t('shapeOpacityScrubTip'),
      role: 'group',
      'aria-label': t('shapeOpacity'),
    }, h('span', { class: 'spb-drop', html: ICON_DROP }), this.opVal, this.opInput);
    this.bindScrub();
    const opGrp = h('div', { class: 'spb-grp', 'data-testid': 'spb-opacity-group' },
      h('span', { class: 'spb-lbl' }, t('shapeOpacity')),
      this.opBox,
    );

    // 5. "+ Büküm" (curved arrow only): adds a draggable bend waypoint
    this.bendBtn = h('button', {
      type: 'button',
      class: 'spb-bendbtn',
      'data-testid': 'spb-add-bend',
      title: t('shapeAddBendTip'),
      onclick: () => {
        const tg = this.getTarget();
        if (!tg || tg.block.inserted.shape !== 'curvedArrow') return;
        addCurvedArrowBend(this.app, tg.page, tg.block.id, null);
        this.syncFromTarget();
      },
    }, t('shapeAddBend'));
    this.bendSep = h('div', { class: 'spb-sep' });

    this.el.append(
      strokeGrp,
      h('div', { class: 'spb-sep' }),
      widthGrp,
      this.fillSep,
      this.fillGrp,
      h('div', { class: 'spb-sep' }),
      opGrp,
      this.bendSep,
      this.bendBtn,
    );
  }

  bindScrub() {
    const box = this.opBox;
    box.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this._editing || !this.getTarget()) return;
      e.preventDefault();
      this._scrub = { id: e.pointerId, x0: e.clientX, orig: this.currentOpacity(), moved: false, val: null };
      try { box.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    box.addEventListener('pointermove', (e) => {
      const s = this._scrub;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x0;
      if (!s.moved && Math.abs(dx) < DRAG_THRESHOLD) return;
      s.moved = true;
      box.classList.add('is-scrubbing');
      const pct = Math.round(s.orig * 100 + dx / SCRUB_PX_PER_PCT);
      s.val = clampOpacity(Math.max(10, Math.min(100, pct)) / 100);
      this.opVal.textContent = Math.round(s.val * 100) + '%';
      this.livePreviewOpacity(s.val);
    });
    const end = (e, cancel) => {
      const s = this._scrub;
      if (!s || s.id !== e.pointerId) return;
      this._scrub = null;
      box.classList.remove('is-scrubbing');
      try { box.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (s.moved) {
        if (cancel || s.val === null) {
          this.livePreviewOpacity(s.orig);
          this.syncFromTarget();
        } else {
          this.commitOpacity(s.val, s.orig);
        }
      } else if (!cancel) {
        this.startEdit();
      }
    };
    box.addEventListener('pointerup', (e) => end(e, false));
    box.addEventListener('pointercancel', (e) => end(e, true));
  }

  startEdit() {
    if (this._editing || !this.getTarget()) return;
    this._editing = true;
    this._editOrig = this.currentOpacity();
    this.opVal.hidden = true;
    this.opInput.hidden = false;
    this.opInput.value = String(Math.round(this._editOrig * 100));
    this.opBox.classList.add('is-editing');
    this.opInput.focus();
    this.opInput.select();
  }

  finishEdit(apply) {
    if (!this._editing) return;
    this._editing = false;
    const raw = String(this.opInput.value || '').replace(/[^\d.,-]/g, '').replace(',', '.');
    const n = parseFloat(raw);
    this.opInput.hidden = true;
    this.opVal.hidden = false;
    this.opBox.classList.remove('is-editing');
    if (apply && Number.isFinite(n)) {
      const pct = Math.max(10, Math.min(100, Math.round(n)));
      this.commitOpacity(pct / 100, this._editOrig);
    } else {
      this.syncFromTarget();
    }
  }

  closeFillPop() { if (this.fillPop) this.fillPop.hidden = true; }
  toggleFillPop() {
    if (!this.fillPop) return;
    this.fillPop.hidden = !this.fillPop.hidden;
  }

  sync(page, block) {
    if (!page || !block || !block.inserted || block.inserted.type !== 'shape') {
      this.clearStepHold();
      this.closeFillPop();
      this.el.hidden = true;
      this.pageId = null;
      this.blockId = null;
      return false;
    }
    if (block.id !== this.blockId) { this.clearStepHold(); this.closeFillPop(); }
    if (this._editing && block.id !== this.blockId) this.finishEdit(true);
    this.pageId = page.id;
    this.blockId = block.id;
    this.el.hidden = false;
    this.syncFromTarget();
    return true;
  }

  syncFromTarget() {
    const tg = this.getTarget();
    if (!tg) return;
    const ins = tg.block.inserted;
    const closed = isClosedShape(ins.shape);
    const stroke = (ins.stroke || '').toLowerCase();
    const fill = normHex(ins.fill);
    const sw = Math.round(clampStrokeWidth(ins.strokeWidth));
    const op = Math.round(clampOpacity(ins.opacity) * 100);

    for (const b of this.strokeDots) b.classList.toggle('on', b.dataset.color === stroke);
    this.strokeNoneBtn.hidden = !closed;
    this.strokeNoneBtn.classList.toggle('on', closed && (!stroke || stroke === 'none'));
    const custom = !!stroke && !QUICK_STROKES.includes(stroke);
    this.strokeWheel.classList.toggle('on', custom);
    if (normHex(stroke)) this.strokeInput.value = stroke;

    this.widthVal.textContent = sw + ' px';
    this.widthMinus.disabled = sw <= 1;
    this.widthPlus.disabled = sw >= 10;

    this.fillSep.hidden = !closed;
    this.fillGrp.hidden = !closed;
    if (closed) {
      this.fillNoneBtn.classList.toggle('on', !fill);
      this.fillBucket.classList.toggle('on', !!fill);
      this.fillBucket.style.setProperty('--spb-fill', fill || '#94a3b8');
      if (fill) this.fillInput.value = fill;
      for (const sw of this.fillSwatches || []) sw.classList.toggle('on', sw.dataset.color === fill);
    }

    if (!this._editing && !this._scrub) this.opVal.textContent = op + '%';
    const curved = ins.shape === 'curvedArrow';
    this.bendBtn.hidden = !curved;
    this.bendSep.hidden = !curved;
  }
}
