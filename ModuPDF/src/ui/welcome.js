// Opening screen: Daylight Frosted Glass shell with modular document illustration, "PDF Ekle", Quick Start resume row & feature pills.
import { h, clear } from './common/dom.js';
import { t, getLang, setLang } from '../i18n/i18n.js';
import { icon } from '../../assets/icons/icons.js';

const MODULAR_PAGE_SVG = `<svg viewBox="0 0 116 96" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="wiDoc" x1="22" y1="8" x2="88" y2="86" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#eef4ff"/>
    </linearGradient>
    <linearGradient id="wiBlue" x1="34" y1="28" x2="72" y2="46" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#2563eb"/>
    </linearGradient>
    <linearGradient id="wiCoral" x1="58" y1="48" x2="78" y2="62" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#fb7185"/><stop offset="100%" stop-color="#f43f5e"/>
    </linearGradient>
    <linearGradient id="wiBadge" x1="68" y1="54" x2="100" y2="86" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
  </defs>
  <rect x="6" y="44" width="16" height="16" rx="4.5" fill="#fb7185" fill-opacity="0.22" stroke="#fb7185" stroke-width="1.4" transform="rotate(-12 14 52)"/>
  <rect x="94" y="22" width="14" height="14" rx="4" fill="#3b82f6" fill-opacity="0.16" stroke="#3b82f6" stroke-width="1.3"/>
  <path d="M84 11h6M87 8v6" stroke="#3b82f6" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M97 44h4M99 42v4" stroke="#f43f5e" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M28 12C28 9.8 29.8 8 32 8H67L84 25V80C84 82.2 82.2 84 80 84H32C29.8 84 28 82.2 28 80V12Z" fill="url(#wiDoc)" stroke="#cbd9f0" stroke-width="1.6"/>
  <path d="M67 8V21C67 23.2 68.8 25 71 25H84L67 8Z" fill="#dbe7ff"/>
  <rect x="35" y="29" width="21" height="16" rx="4" fill="url(#wiBlue)" fill-opacity="0.88"/>
  <rect x="60" y="29" width="17" height="7" rx="3.5" fill="#93c5fd"/>
  <rect x="60" y="38" width="12" height="7" rx="3.5" fill="url(#wiCoral)" fill-opacity="0.9"/>
  <line x1="36" y1="54" x2="71" y2="54" stroke="#cbd5e1" stroke-width="2.6" stroke-linecap="round"/>
  <line x1="36" y1="62" x2="64" y2="62" stroke="#cbd5e1" stroke-width="2.6" stroke-linecap="round"/>
  <line x1="36" y1="70" x2="54" y2="70" stroke="#dbe5f4" stroke-width="2.6" stroke-linecap="round"/>
  <circle cx="84" cy="70" r="15" fill="url(#wiBadge)" stroke="#ffffff" stroke-width="2.5"/>
  <path d="M84 76V64M79.5 68.5L84 64L88.5 68.5" stroke="#ffffff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const GLOBE_SVG = `<svg viewBox="0 0 16 16" class="icon icon-xs" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><ellipse cx="8" cy="8" rx="2.8" ry="6.2"/><path d="M2 8h12"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 14 14" class="wl-chk" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.3 5.7 10 11 4.3"/></svg>`;

export function renderWelcome(el, { onFile, onResume, hasResume, resumeName = '', onSample = null, sampleName = 'Deneme.pdf' }) {
  clear(el);
  const input = document.getElementById('file-input');
  const zone = h('div', { class: 'dropzone', tabindex: '0', role: 'button', 'aria-label': t('addPdf') },
    h('div', { class: 'big-icon welcome-illus', html: MODULAR_PAGE_SVG }),
    h('button', { class: 'add-btn', id: 'add-pdf', onclick: (e) => { e.stopPropagation(); input.click(); }, html: icon('upload') + `<span>${t('addPdf')}</span>` }),
    h('div', { class: 'hint' }, t('dropHint')));
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });

  const resumeBlock = hasResume ? h('div', { class: 'welcome-quick resume' },
    h('div', { class: 'welcome-quick-head' }, t('quickStart')),
    h('button', { class: 'resume-card', 'data-testid': 'resume', onclick: onResume, title: resumeName },
      h('span', { class: 'resume-ico', html: icon('page', 'icon icon-sm') }),
      h('span', { class: 'resume-meta' },
        h('span', { class: 'resume-lab' }, t('resume')),
        resumeName ? h('span', { class: 'resume-name' }, resumeName) : null),
      h('span', { class: 'resume-go' }, `${t('resumeAction')} →`))) : null;

  const sampleBlock = onSample ? h('div', { class: 'welcome-quick sample' },
    h('div', { class: 'welcome-quick-head' }, t('samplePdf')),
    h('button', { class: 'resume-card', 'data-testid': 'sample-pdf', onclick: onSample, title: sampleName },
      h('span', { class: 'resume-ico', html: icon('pdf', 'icon icon-sm') }),
      h('span', { class: 'resume-meta' },
        h('span', { class: 'resume-lab' }, t('sampleOpenHint')),
        h('span', { class: 'resume-name' }, sampleName)),
      h('span', { class: 'resume-go' }, `${t('open')} →`))) : null;

  const lang = getLang();
  const card = h('div', { class: 'welcome-card' },
    h('div', { class: 'welcome-brand' },
      h('img', { src: 'favicon.svg', alt: t('appName') }),
      h('div', { class: 'welcome-brand-text' },
        h('span', { class: 'welcome-title' }, t('appName')),
        h('span', { class: 'welcome-sub' }, t('appBrandSub')))),
    h('div', { class: 'welcome-shell' }, zone, resumeBlock, sampleBlock),
    h('div', { class: 'welcome-foot' },
      // fix196: subtle pastel home pill sits right above the language switcher
      h('a', {
        class: 'welcome-site-link',
        href: 'https://ilyasowari.com/',
        target: '_blank',
        rel: 'noopener noreferrer',
        title: t('siteVisitTip'),
        'data-testid': 'welcome-site-link',
      }, t('siteHomeLabel'), ' ', h('span', { class: 'wsl-dot' }, '·'), ' ilyasowari.com'),
      h('div', { class: 'lang' },
        h('span', { class: 'lang-ico', html: GLOBE_SVG }),
        h('button', { class: lang === 'tr' ? 'active' : '', onclick: () => setLang('tr') }, 'Türkçe'),
        h('span', { class: 'lang-sep' }, '·'),
        h('button', { class: lang === 'en' ? 'active' : '', onclick: () => setLang('en') }, 'English')),
      h('div', { class: 'welcome-pills' },
        h('span', { class: 'welcome-pill', html: CHECK_SVG + `<span>${t('featModular')}</span>` }),
        h('span', { class: 'welcome-pill', html: CHECK_SVG + `<span>${t('featOcr')}</span>` }),
        h('span', { class: 'welcome-pill', html: CHECK_SVG + `<span>${t('featOffline')}</span>` }))));


  el.append(card);
  const over = (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); zone.classList.add('drag'); } };
  el.ondragenter = over; el.ondragover = over;
  el.ondragleave = (e) => { if (e.target === el || !el.contains(e.relatedTarget)) zone.classList.remove('drag'); };
  el.ondrop = (e) => {
    e.preventDefault(); zone.classList.remove('drag');
    const fs = [...(e.dataTransfer?.files || [])];
    if (fs.length) onFile(fs.length === 1 ? fs[0] : fs);
  };
}
