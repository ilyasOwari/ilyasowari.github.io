// "Öncesi / Sonrası" (hold): while held, every visible page shows its original
// render (text included) in a temporary canvas.orig on top; released → the
// canvases are dropped again, so no page keeps a second full-page raster.
export function setBeforeAfter(app, on) {
  const root = document.getElementById('app');
  root.classList.toggle('show-before', !!on);
  app._beforeAfterOn = !!on;
  const views = app.workspace && app.workspace.views ? [...app.workspace.views.values()] : [];
  if (!on) {
    for (const v of views) {
      v.el.classList?.remove('has-orig');
      for (const c of v.el.querySelectorAll('canvas.orig')) { c.width = 0; c.height = 0; c.remove(); }
    }
    return;
  }
  for (const v of views) {
    if (!v.visible || !v.page) continue;
    const scale = v.scale;
    app.rasters.get(v.page, scale, false).then((r) => {
      if (!app._beforeAfterOn || !r || !r.width || v.el.querySelector('canvas.orig')) return;
      const c = document.createElement('canvas');
      c.className = 'orig';
      c.width = r.width; c.height = r.height;
      c.getContext('2d').drawImage(r, 0, 0);
      v.el.append(c);
      v.el.classList?.add('has-orig');
    }).catch(() => {});
  }
}
