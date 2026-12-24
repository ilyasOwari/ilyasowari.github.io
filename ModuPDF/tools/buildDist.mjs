// Production build tool: bundles & minifies JS/CSS into `dist/` without external tools or source maps.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bundleEntry } from './moduleBundler.js';
import { minifyCss } from './jsMinify.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS_FILES = [
  'src/styles/base.css',
  'src/styles/ribbon.css',
  'src/styles/workspace.css',
  'src/styles/blocks.css',
  'src/styles/modals.css',
  'src/styles/modalsSize.css',
  'src/styles/depot.css',
  'src/styles/mobile.css',
  'src/styles/mobileModals.css',
  'src/styles/mobileAe.css',
  'src/styles/mobilePaket2.css',
  'src/styles/mobileDockTheme.css',
  'src/styles/pwa.css',
  'src/styles/inlineTextEdit.css',
  'src/styles/fix202Mobile.css',
];

function copyDirFiltered(srcDir, dstDir, skipFiles = new Set()) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const e of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, e.name);
    const d = path.join(dstDir, e.name);
    const rel = path.relative(ROOT, s).replace(/\\/g, '/');
    if (skipFiles.has(rel)) continue;
    if (e.isDirectory()) copyDirFiltered(s, d, skipFiles);
    else fs.copyFileSync(s, d);
  }
}

export function buildDist({ outDir = path.join(ROOT, 'dist'), skipStatic = false, checkSyntax = true, obfuscate = true } = {}) {
  fs.mkdirSync(outDir, { recursive: true });

  const appBundle = bundleEntry('src/main.js', ROOT, { minify: true, obfuscate });
  const workerBundle = bundleEntry('src/engines/ocr/paddleWorker.js', ROOT, { minify: true, obfuscate });
  const storyWorkerBundle = bundleEntry('src/engines/story/storyPixelWorker.js', ROOT, { minify: true, obfuscate });

  const appPath = path.join(outDir, 'app.min.js');
  const workerPath = path.join(outDir, 'paddleWorker.min.js');
  const storyWorkerPath = path.join(outDir, 'storyPixelWorker.min.js');
  fs.writeFileSync(appPath, appBundle.code, 'utf8');
  fs.writeFileSync(workerPath, workerBundle.code, 'utf8');
  fs.writeFileSync(storyWorkerPath, storyWorkerBundle.code, 'utf8');

  if (checkSyntax) {
    execFileSync(process.execPath, ['--check', appPath]);
    execFileSync(process.execPath, ['--check', workerPath]);
    execFileSync(process.execPath, ['--check', storyWorkerPath]);
  }

  const cssRaw = CSS_FILES.map((f) => {
    const c = fs.readFileSync(path.join(ROOT, f), 'utf8');
    // Normalize ../../assets/... font/asset urls for root-level dist/app.min.css
    return c.replace(/url\(["']?(?:\.\.\/)+assets\//g, 'url("assets/');
  }).join('\n');
  const cssMin = minifyCss(cssRaw);
  fs.writeFileSync(path.join(outDir, 'app.min.css'), cssMin, 'utf8');

  // Rewrite index.html to point to single bundled CSS/JS and inject SaaS config hook if enabled on server
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    .replace(/(?:[ \t]*<link rel="stylesheet" href="src\/styles\/[^"]+\.css" \/>\r?\n?)+/, '  <link rel="stylesheet" href="app.min.css" />\n')
    .replace('<script type="module" src="src/main.js" onerror="window.__pfFail && window.__pfFail(\'src/main.js yüklenemedi\')"></script>', '<script src="saas-config.js"></script>\n  <script type="module" src="app.min.js" onerror="window.__pfFail && window.__pfFail(\'app.min.js yüklenemedi\')"></script>');
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
  fs.writeFileSync(path.join(outDir, 'saas-config.js'), 'window.__PF_SAAS__={enabled:false};', 'utf8');

  if (!skipStatic) {
    for (const f of ['coi-serviceworker.js', 'favicon.svg', 'LICENSES.txt', '404.html', 'manifest.json', 'sw.js']) {
      if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(outDir, f));
    }
    copyDirFiltered(path.join(ROOT, 'assets'), path.join(outDir, 'assets'), new Set(['assets/icons/icons.js']));
    copyDirFiltered(path.join(ROOT, 'vendor'), path.join(outDir, 'vendor'));
  }

  const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);
  const manifest = {
    builtAt: new Date().toISOString(),
    obfuscated: !!obfuscate,
    appModules: appBundle.moduleCount,
    workerModules: workerBundle.moduleCount,
    storyWorkerModules: storyWorkerBundle.moduleCount,
    files: {
      'app.min.js': { bytes: Buffer.byteLength(appBundle.code), sha256: sha(appBundle.code) },
      'paddleWorker.min.js': { bytes: Buffer.byteLength(workerBundle.code), sha256: sha(workerBundle.code) },
      'storyPixelWorker.min.js': { bytes: Buffer.byteLength(storyWorkerBundle.code), sha256: sha(storyWorkerBundle.code) },
      'app.min.css': { bytes: Buffer.byteLength(cssMin), sha256: sha(cssMin) },
    },
  };
  fs.writeFileSync(path.join(outDir, 'build-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const skipStatic = process.argv.includes('--skip-static');
  const m = buildDist({ skipStatic });
  console.log('dist built:', JSON.stringify(m));
}
