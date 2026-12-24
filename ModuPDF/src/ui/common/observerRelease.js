// fix197: ResizeObservers keep their observed elements (and everything those
// reference) alive until unobserve()/disconnect(). Editors that are removed from the
// DOM without disconnecting therefore leaked their whole subtree + model.
// Track such observers and disconnect them once their element has left the DOM.
const tracked = new Set(); // WeakRef<Element>
let mo = null;

function sweep() {
  for (const ref of tracked) {
    const el = ref.deref();
    if (!el) { tracked.delete(ref); continue; }
    const ro = el.__fix197Ro;
    if (!ro) { tracked.delete(ref); continue; }
    if (el.isConnected) { el.__fix197RoSeen = true; continue; }
    // Only release elements that were mounted once (an editor observed before insertion is fine).
    if (!el.__fix197RoSeen) continue;
    try { ro.disconnect(); } catch { /* ignore */ }
    el.__fix197Ro = null;
    tracked.delete(ref);
  }
}

export function releaseObserverWhenDetached(el, observer) {
  if (!el || !observer || typeof WeakRef === 'undefined' || typeof MutationObserver === 'undefined') return observer;
  if (typeof document === 'undefined' || !document.body) return observer;
  el.__fix197Ro = observer;
  if (el.isConnected) el.__fix197RoSeen = true;
  tracked.add(new WeakRef(el));
  if (!mo) {
    mo = new MutationObserver(sweep);
    mo.observe(document.body, { childList: true, subtree: true });
  }
  return observer;
}

export function _trackedObserverCountForTest() { return tracked.size; }
export function _sweepObserversForTest() { sweep(); }
