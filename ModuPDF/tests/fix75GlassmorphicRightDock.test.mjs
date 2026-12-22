import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Düzenlenebilir and DEPO mount inside shared right-float-dock with paired glassmorphic cards and auto-push', () => {
  const dockSrc = readSrc('src/ui/workspace/rightFloatDock.js');
  assert.ok(dockSrc.includes("id: 'right-float-dock'") && dockSrc.includes("class: 'right-float-dock'"));

  const sbSrc = readSrc('src/ui/modals/storyConvertBar.js');
  assert.ok(sbSrc.includes('ensureRightFloatDock()') && sbSrc.includes('dock.insertBefore(el, dock.firstChild)'),
    'Düzenlenebilir mounts first inside shared dock so expanding pushes DEPO down automatically');
  assert.ok(sbSrc.includes('pctEl.textContent = `${done}/${Math.max(1, total)}`'),
    'Düzenlenebilir displays done/total as a dedicated pill badge');

  const dpSrc = readSrc('src/ui/workspace/depotPanel.js');
  assert.ok(dpSrc.includes('ensureRightFloatDock().append(el)'),
    'DEPO mounts second inside shared dock');
  assert.ok(dpSrc.includes("class: 'dp-pill-left'"), 'DEPO groups icon + text on left and count badge on right');

  const dpCss = readSrc('src/styles/depot.css');
  assert.ok(dpCss.includes('.right-float-dock {') && dpCss.includes('flex-direction: column') && dpCss.includes('right: 34px'));
  assert.ok(dpCss.includes('.right-float-dock:has(.story-bar:not([hidden])) .dp-pill-toggle { width: 204px;'),
    'paired mode matches Düzenlenebilir width (204px); standalone DEPO stays compact and narrow at top-right');
  assert.ok(dpCss.includes('.right-float-dock:has(.story-bar.is-expanded:not([hidden])) .dp-pill-toggle { width: 226px;'),
    'expanded Düzenlenebilir smoothly aligns DEPO width underneath');

  const wsCss = readSrc('src/styles/workspace.css');
  assert.ok(wsCss.includes('backdrop-filter: blur(18px)') && wsCss.includes('.story-bar.is-expanded .sb-chev { transform: rotate(180deg); }'));
});
