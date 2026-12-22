// Resolves the application root URL both from source (`src/...`) and production builds (`dist/app.min.js`).
export function rootUrl() {
  try {
    const raw = import.meta.url;
    const idx = raw.indexOf('/src/');
    if (idx !== -1) return new URL(raw.slice(0, idx + 1));
    return new URL('./', raw);
  } catch {
    return null;
  }
}

export function isBundledBuild() {
  try {
    return import.meta.url.indexOf('/src/') === -1;
  } catch {
    return false;
  }
}
