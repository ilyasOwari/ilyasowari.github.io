// Unified session teardown: cleanly disposes old PDF/raster/analysis caches,
// background StoryQueue, pixel worker, popovers, and inline editors on doc switch.
import { clearStash } from '../ui/workspace/previewStash.js';
import { clearRasterStash } from '../ui/workspace/rasterCache.js';
import { closeOcrVerifyPanel } from '../ui/modals/ocrVerifyPanel.js';
import { closeCoverColorPicker } from '../ui/modals/coverColorPicker.js';
import { closeScanFillBar } from '../ui/workspace/scanFillBar.js';
import { terminateStoryPixelWorker } from '../engines/story/storyPixelBridge.js';

export function teardownSession(app, { clearSession = false } = {}) {
  if (!app) return;
  if (app._inlineEditor && typeof app._inlineEditor.cancel === 'function') {
    try { app._inlineEditor.cancel(); } catch { /* ignore */ }
  }
  try { closeOcrVerifyPanel(); } catch { /* ignore */ }
  try { closeCoverColorPicker(); } catch { /* ignore */ }
  try { closeScanFillBar(); } catch { /* ignore */ }
  if (app.storyQueue) {
    try { app.storyQueue.reset(); } catch { /* ignore */ }
    app.storyQueue = null;
  }
  try { terminateStoryPixelWorker(); } catch { /* ignore */ }
  if (app.storyBar) {
    try { app.storyBar.destroy(); } catch { /* ignore */ }
    app.storyBar = null;
  }
  if (typeof app.resetDepot === 'function') {
    try { app.resetDepot(); } catch { /* ignore */ }
  }
  if (app.rasters && typeof app.rasters.dispose === 'function') {
    try { app.rasters.dispose(); } catch { /* ignore */ }
  } else {
    try { clearRasterStash(); } catch { /* ignore */ }
  }
  try { clearStash(); } catch { /* ignore */ }
  if (app.session) {
    if (typeof app.session.dispose === 'function') {
      try { app.session.dispose(); } catch { /* ignore */ }
    } else if (app.session.pdfjs) {
      try { app.session.pdfjs.destroy(); } catch { /* ignore */ }
    }
    if (clearSession) app.session = null;
  }
}
