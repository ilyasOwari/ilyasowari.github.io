// Parked: the Word (.docx) unlock switch cut from openSettings() in
// src/ui/modals/simpleModals.js. It was rendered in the settings body as
//   h('label', { class: 'switch', style: { marginTop: '10px' } }, docxChk, t('docxFeatureLabel')), pwBox,
// and imported { isDocxEnabled, unlockDocxFeature, lockDocxFeature } from '../../core/devFeatures.js'.
  const docxChk = h('input', { type: 'checkbox', 'data-testid': 'settings-docx-chk' });
  docxChk.checked = isDocxEnabled();
  const pwInp = h('input', { type: 'password', autocomplete: 'off', placeholder: t('docxPwPlaceholder'), style: { flex: '1', height: '30px' }, 'data-testid': 'settings-docx-pw' });
  const pwBtn = h('button', { type: 'button', class: 'btn primary', style: { height: '30px', padding: '0 10px' }, 'data-testid': 'settings-docx-unlock' }, t('docxUnlockBtn'));
  const pwErr = h('div', { class: 'err', style: { marginTop: '4px' } });
  const pwBox = h('div', { hidden: true, style: { marginTop: '8px', paddingLeft: '42px' } },
    h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, pwInp, pwBtn),
    pwErr);

  const tryUnlock = () => {
    if (unlockDocxFeature(pwInp.value)) {
      docxChk.checked = true;
      pwBox.hidden = true;
      pwInp.value = '';
      pwErr.textContent = t('docxUnlockedMsg');
      pwErr.style.color = 'var(--ok, #16a34a)';
    } else {
      pwErr.style.color = '';
      pwErr.textContent = t('docxWrongPw');
      pwInp.focus();
      pwInp.select();
    }
  };
  pwBtn.onclick = tryUnlock;
  pwInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tryUnlock(); } });
  docxChk.addEventListener('change', () => {
    if (docxChk.checked) {
      if (!isDocxEnabled()) {
        docxChk.checked = false;
        pwBox.hidden = false;
        pwErr.textContent = '';
        setTimeout(() => pwInp.focus(), 20);
      }
    } else {
      lockDocxFeature();
      pwBox.hidden = true;
      pwErr.textContent = '';
    }
  });

