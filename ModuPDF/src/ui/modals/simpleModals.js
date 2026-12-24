// Password prompt, settings and "Metin ekle" dialogs.
import { getScanPrefs, setScanPrefs, isExperimentalOcrEnabled } from '../../engines/ocr/paddle.js';
import { getMobileAutoKbPref, setMobileAutoKbPref } from '../mobile/mobileMode.js';
import { parsePageRange } from '../../app/ocrBatch.js';
import { APP_VERSION } from '../../core/appVersion.js';
import { h } from '../common/dom.js';
import { t, getLang, setLang } from '../../i18n/i18n.js';
import { openModal } from '../common/modal.js';

export function askPassword(wrong) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'password', autocomplete: 'off', 'data-testid': 'pw-input' });
    const err = h('div', { class: 'err' }, wrong ? t('passwordWrong') : '');
    const ok = h('button', { class: 'btn primary', 'data-testid': 'pw-ok' }, t('ok'));
    const body = h('div', { class: 'modal-body', style: { width: '360px' } }, h('div', { class: 'field' }, h('label', {}, t('passwordLabel')), inp), err);
    const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), h('button', { class: 'btn', onclick: () => m.close(null) }, t('cancel')), ok);
    let done = false;
    const m = openModal({ title: t('passwordTitle'), body, foot, onClose: (v) => { if (!done) resolve(null); void v; } });
    const submit = () => { done = true; m.close(); resolve(inp.value); };
    ok.onclick = submit;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    setTimeout(() => inp.focus(), 30);
  });
}

export function openSettings(app) {
  const sel = h('select', {}, h('option', { value: 'tr' }, 'Türkçe'), h('option', { value: 'en' }, 'English'));
  sel.value = getLang();
  const uiSel = h('select', { 'data-testid': 'settings-ui-mode' },
    h('option', { value: 'auto' }, t('uiModeAuto')),
    h('option', { value: 'pc' }, t('uiModePc')),
    h('option', { value: 'mobile' }, t('uiModeMobile')),
  );
  uiSel.value = typeof app.getUiModePref === 'function' ? app.getUiModePref() : 'auto';
  const auto = h('input', { type: 'checkbox' });
  auto.checked = app.autosaveEnabled();
  const ocrExp = h('input', { type: 'checkbox', 'data-testid': 'settings-ocr-experimental' });
  ocrExp.checked = typeof app.experimentalOcrEnabled === 'function' ? app.experimentalOcrEnabled() : isExperimentalOcrEnabled();
  const mobAutoKb = h('input', { type: 'checkbox', 'data-testid': 'settings-mobile-auto-kb' });
  mobAutoKb.checked = getMobileAutoKbPref();

  const body = h('div', { class: 'modal-body', style: { width: '410px' } },
    h('div', { class: 'field' }, h('label', {}, t('language')), sel),
    h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, t('uiModeLabel')), uiSel),
    h('label', { class: 'switch', style: { marginTop: '10px' } }, auto, t('autosave')),
    h('label', { class: 'switch', style: { marginTop: '10px' } }, ocrExp, t('ocrExperimentalToggle')),
    h('label', { class: 'switch', style: { marginTop: '10px' } }, mobAutoKb, t('mAeAutoKbSetting')),
    h('div', { class: 'settings-site-row' },
      h('span', {}, `${t('siteAttribution')} · Owari`),
      h('a', {
        class: 'settings-site-link',
        href: 'https://ilyasowari.com/',
        target: '_blank',
        rel: 'noopener noreferrer',
        title: t('siteVisitTip'),
        'data-testid': 'settings-site-link',
      }, 'ilyasowari.com ↗')),
    h('div', { class: 'version', 'data-testid': 'settings-version', style: { marginTop: '10px' } }, `${t('version')} ${APP_VERSION}`));
  const ok = h('button', { class: 'btn primary', 'data-testid': 'settings-ok' }, t('ok'));
  const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), ok);
  const m = openModal({ title: t('settingsTitle'), body, foot, closeOnBackdrop: true });
  ok.onclick = () => {
    m.close();
    app.setAutosave(auto.checked);
    setMobileAutoKbPref(mobAutoKb.checked);
    if (typeof app.setExperimentalOcr === 'function') app.setExperimentalOcr(ocrExp.checked);
    if (typeof app.setUiModePref === 'function') app.setUiModePref(uiSel.value);
    if (sel.value !== getLang()) setLang(sel.value);
  };
}

// "Sayfayı tara": Hızlı (PaddleOCR) / Kaliteli (Tesseract + PaddleOCR vote),
// background cleanup switch, and multi-page scope. Resolves { mode, cleanBg, scope, pages } or null.
export function openScanDialog({ scanned = true, pageCount = 1, currentPageNum = 1, defaultScope = 'current' } = {}) {
  return new Promise((resolve) => {
    const pref = getScanPrefs();
    const opt = (value, label, desc) => {
      const r = h('input', { type: 'radio', name: 'scanmode', value, 'data-testid': 'scan-' + value });
      r.checked = pref.mode === value;
      return h('label', { class: 'scan-opt' }, r, h('span', {}, h('strong', {}, label), h('small', {}, desc)));
    };
    const fast = opt('fast', t('scanFast'), t('scanFastDesc')), qual = opt('quality', t('scanQuality'), t('scanQualityDesc'));
    const clean = h('input', { type: 'checkbox', 'data-testid': 'scan-clean' });
    const allowClean = scanned || pageCount > 1;
    clean.checked = scanned && pref.cleanBg; clean.disabled = !allowClean;
    const scopeBox = pageCount > 1 ? h('div', { class: 'scan-scope' }) : null;
    let rangeInp = null, rangeErr = null;
    if (scopeBox) {
      const mkScope = (val, label, checked = false) => {
        const rd = h('input', { type: 'radio', name: 'scanscope', value: val, 'data-testid': 'scan-scope-' + val });
        rd.checked = checked;
        return h('label', { class: 'scan-scope-row' }, rd, h('span', {}, label));
      };
      rangeInp = h('input', {
        type: 'text', class: 'scan-scope-inp', value: `1-${pageCount}`,
        placeholder: t('scanScopeRangePlaceholder'), 'data-testid': 'scan-range-input',
      });
      const rRangeRd = h('input', { type: 'radio', name: 'scanscope', value: 'range', 'data-testid': 'scan-scope-range' });
      rangeInp.addEventListener('focus', () => { rRangeRd.checked = true; if (rangeErr) rangeErr.textContent = ''; });
      rangeInp.addEventListener('input', () => { rRangeRd.checked = true; if (rangeErr) rangeErr.textContent = ''; });
      rangeErr = h('div', { class: 'err' });
      scopeBox.append(
        h('div', { class: 'scan-scope-head' }, t('scanScopeLabel')),
        mkScope('current', t('scanScopeCurrent').replace('{n}', String(currentPageNum)), defaultScope !== 'all'),
        mkScope('all', t('scanScopeAll').replace('{n}', String(pageCount)), defaultScope === 'all'),
        h('label', { class: 'scan-scope-row' }, rRangeRd, h('span', {}, t('scanScopeRange')), rangeInp),
        rangeErr,
      );
    }
    const body = h('div', { class: 'modal-body scan-dialog', style: { width: '430px' } }, qual, fast,
      h('label', { class: 'switch', style: { marginTop: '12px' } }, clean, t('scanCleanBg')),
      scopeBox);
    const ok = h('button', { class: 'btn primary', 'data-testid': 'scan-ok' }, t('scanStart'));
    const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), h('button', { class: 'btn', onclick: () => m.close() }, t('cancel')), ok);
    let done = false;
    const m = openModal({ title: t('scanModeTitle'), body, foot, closeOnBackdrop: true, onClose: () => { if (!done) resolve(null); } });
    ok.onclick = () => {
      const mode = body.querySelector('input[name=scanmode]:checked')?.value || 'quality';
      const scope = body.querySelector('input[name=scanscope]:checked')?.value || 'current';
      let indices = [Math.max(0, Math.min(pageCount - 1, currentPageNum - 1))];
      if (scope === 'all') indices = Array.from({ length: pageCount }, (_, i) => i);
      else if (scope === 'range') {
        const parsed = parsePageRange(rangeInp ? rangeInp.value : '', pageCount);
        if (!parsed) {
          if (rangeErr) rangeErr.textContent = t('scanScopeRangeErr');
          if (rangeInp) rangeInp.focus();
          return;
        }
        indices = parsed;
      }
      const res = { mode, cleanBg: clean.checked && allowClean, scope, indices };
      if (scanned) setScanPrefs({ mode: res.mode, cleanBg: res.cleanBg }); else setScanPrefs({ ...pref, mode: res.mode });
      done = true; m.close(); resolve(res);
    };
    setTimeout(() => ok.focus(), 30);
  });
}

export function askNextPageSpace() {
  return new Promise((resolve) => {
    let res = null;
    const done = (v) => { res = v; m.close(); resolve(v); };
    const body = h('div', { class: 'modal-body', style: { width: '430px' } }, h('p', { style: { margin: '0', lineHeight: '1.45', color: 'var(--ink-2)' } }, t('noSpaceNextBody')));
    const bCancel = h('button', { class: 'btn', 'data-testid': 'np-cancel', onclick: () => done(null) }, t('cancel'));
    const bShift = h('button', { class: 'btn', 'data-testid': 'np-shift', onclick: () => done('shift') }, t('shiftNextPage'));
    const bBlank = h('button', { class: 'btn primary', 'data-testid': 'np-blank', onclick: () => done('blank') }, t('moveBlankPage'));
    const foot = h('div', { class: 'modal-foot' }, bCancel, h('div', { class: 'grow' }), bShift, bBlank);
    const m = openModal({ title: t('noSpaceNextTitle'), body, foot, tone: 'info', onClose: () => { if (res === null) resolve(null); } });
  });
}

export function askRemoveOldPageNums() {
  return new Promise((resolve) => {
    let res = null;
    const done = (v) => { res = v; m.close(); resolve(v); };
    const body = h('div', { class: 'modal-body', style: { width: '400px' } }, h('p', { style: { margin: '0', lineHeight: '1.45', color: 'var(--ink-2)' } }, t('oldPageNumsAsk')));
    const bKeep = h('button', { class: 'btn', 'data-testid': 'oldpn-keep', onclick: () => done(false) }, t('keepOld'));
    const bDel = h('button', { class: 'btn primary', 'data-testid': 'oldpn-del', onclick: () => done(true) }, t('del'));
    const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), bKeep, bDel);
    const m = openModal({ title: t('pageNums'), body, foot, tone: 'info', onClose: () => { if (res === null) resolve(false); } });
    setTimeout(() => bDel.focus(), 20);
  });
}

export function askConfirmDeletePages(count) {
  return new Promise((resolve) => {
    let settled = false;
    const onKey = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
    };
    const done = (v) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      try { m.close(); } catch { /* */ }
      resolve(!!v);
    };
    const body = h('div', { class: 'modal-body', style: { width: '380px' } },
      h('p', { style: { margin: '0', lineHeight: '1.45', color: 'var(--ink-2)' } }, t('deletePagesConfirmBody').replace('{n}', String(count))));
    const bCancel = h('button', { type: 'button', class: 'btn', onclick: () => done(false) }, t('cancel'));
    const bDel = h('button', { type: 'button', class: 'btn danger', 'data-testid': 'confirm-del-pages', onclick: () => done(true) }, t('del'));
    const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), bCancel, bDel);
    const m = openModal({
      title: t('deletePagesConfirmTitle'),
      body,
      foot,
      tone: 'danger',
      closeOnBackdrop: true,
      onClose: () => done(false),
    });
    document.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => { try { bDel.focus(); } catch { /* */ } });
  });
}

export function askMagnetOverflow() {
  return new Promise((resolve) => {
    let settled = false;
    const onKey = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
    };
    const done = (v) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      try { m.close(); } catch { /* */ }
      resolve(!!v);
    };
    const body = h('div', { class: 'modal-body', style: { width: '400px' } },
      h('p', { style: { margin: '0', lineHeight: '1.45', color: 'var(--ink-2)' } }, t('magnetOverflowBody')));
    const bCancel = h('button', { type: 'button', class: 'btn', 'data-testid': 'mag-ov-cancel', onclick: () => done(false) }, t('cancel'));
    const bMove = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'mag-ov-move', onclick: () => done(true) }, t('magnetOverflowMove'));
    const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), bCancel, bMove);
    const m = openModal({
      title: t('magnetOverflowTitle'),
      body,
      foot,
      tone: 'info',
      closeOnBackdrop: true,
      onClose: () => done(false),
    });
    document.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => { try { bMove.focus(); } catch { /* */ } });
  });
}

export function askConfirmReplaceDoc(onConfirm) {
  let settled = false;
  const onKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); confirmNow(); }
  };
  const closeDlg = () => {
    if (settled) return;
    settled = true;
    document.removeEventListener('keydown', onKey, true);
    try { m.close(); } catch { /* */ }
  };
  const confirmNow = () => {
    closeDlg();
    if (onConfirm) onConfirm();
  };
  const body = h('div', { class: 'modal-body', style: { width: '390px' } },
    h('p', { style: { margin: '0', lineHeight: '1.45', color: 'var(--ink-2)' } }, t('newDoc')));
  const bCancel = h('button', { type: 'button', class: 'btn', 'data-testid': 'confirm-replace-cancel', onclick: closeDlg }, t('cancel'));
  const bOk = h('button', { type: 'button', class: 'btn primary', 'data-testid': 'confirm-replace-ok', onclick: confirmNow }, t('ok'));
  const foot = h('div', { class: 'modal-foot' }, h('div', { class: 'grow' }), bCancel, bOk);
  const m = openModal({
    title: t('open'),
    body,
    foot,
    tone: 'warn',
    closeOnBackdrop: true,
    onClose: closeDlg,
  });
  document.addEventListener('keydown', onKey, true);
  requestAnimationFrame(() => { try { bOk.focus(); } catch { /* */ } });
}
