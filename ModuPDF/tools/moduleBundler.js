// Topological DAG bundler for zero-dependency ES module compilation into a single minified bundle.
import fs from 'node:fs';
import path from 'node:path';
import { stripJsComments, minifyJs } from './jsMinify.js';
import { makeHexNameGen, mangleModuleScope, obfuscateBundleStrings, tokenizeJs } from './jsObfuscate.js';

// ---------------------------------------------------------------------------
// fix193: circular-import (cycle) safety.
//
// Modules are emitted in DFS post-order. Inside an import cycle at least one
// edge points to a module that is emitted LATER, so the old eager
// "const { foo } = _mLater;" ran while _mLater was still in its temporal dead
// zone -> "ReferenceError: Cannot access '_0x..' before initialization" at startup.
//
// Fix: for every cyclic edge (target emitted at the same or a later index) the
// import declaration is dropped and each reference to the imported local name is
// rewritten to a LIVE read of the module namespace ("_mLater.key"). Live reads
// happen when the code actually runs (inside functions), exactly like native ESM
// live bindings. A cyclic binding READ while the module itself is initialised
// cannot be served safely unless the export is a hoisted function declaration ->
// otherwise the build fails with a clear error listing the cycle.
// ---------------------------------------------------------------------------

function findCycles(order, depsOf) {
  const idx = new Map(), low = new Map(), on = new Set(), stack = [], sccs = [];
  let counter = 0;
  const strong = (v) => {
    idx.set(v, counter); low.set(v, counter); counter++;
    stack.push(v); on.add(v);
    for (const { depAbs: w } of depsOf.get(v) || []) {
      if (!depsOf.has(w)) continue;
      if (!idx.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v);
      sccs.push(comp);
    }
  };
  for (const v of order) if (!idx.has(v)) strong(v);
  return sccs.filter((c) => c.length > 1 || (depsOf.get(c[0]) || []).some((d) => d.depAbs === c[0]));
}

const isSigTok = (t) => t.type !== 'ws' && t.type !== 'nl';

/** Split a template literal into raw chunks and expression sources. */
function splitTemplate(tpl) {
  const parts = [];
  let i = 1, chunk = tpl[0];
  while (i < tpl.length) {
    const c = tpl[i];
    if (c === '\\' && i + 1 < tpl.length) { chunk += tpl.slice(i, i + 2); i += 2; continue; }
    if (c === '$' && tpl[i + 1] === '{') {
      parts.push({ text: chunk });
      let j = i + 2, depth = 1, expr = '';
      while (j < tpl.length && depth > 0) {
        const ch = tpl[j];
        if (ch === "'" || ch === '"') {
          let k = j + 1;
          while (k < tpl.length) { if (tpl[k] === '\\') { k += 2; continue; } if (tpl[k] === ch) break; k++; }
          expr += tpl.slice(j, k + 1); j = k + 1; continue;
        }
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { j++; break; } }
        expr += ch; j++;
      }
      parts.push({ expr });
      chunk = '}';
      i = j;
      continue;
    }
    chunk += c;
    i++;
  }
  if (chunk) parts.push({ text: chunk });
  return parts;
}

/**
 * Rewrite references of cyclic imports to live namespace reads.
 * live: Map localName -> { expr, eagerTopLevelSafe }
 */
function rewriteCyclicRefs(code, live, opts = {}) {
  const tokens = tokenizeJs(code);
  const sig = [];
  for (let i = 0; i < tokens.length; i++) if (isSigTok(tokens[i])) sig.push(i);
  const eagerReads = [];
  const braceStack = [];
  const pendingFn = []; // 'params' | 'body'
  let fnDepth = 0;

  for (let s = 0; s < sig.length; s++) {
    const t = tokens[sig[s]];
    const prevT = s > 0 ? tokens[sig[s - 1]] : null;
    const nextT = s + 1 < sig.length ? tokens[sig[s + 1]] : null;

    if (t.type === 'tpl') {
      let out = '';
      for (const part of splitTemplate(t.val)) {
        if (part.text !== undefined) { out += part.text; continue; }
        const r = rewriteCyclicRefs(part.expr, live);
        if (fnDepth === 0) for (const e of r.eagerReads) eagerReads.push(e);
        out += '$' + '{' + r.code + '}';
      }
      t.val = out;
      continue;
    }

    if (t.type === 'punc') {
      if (t.val === '(') {
        if (pendingFn.length && pendingFn[pendingFn.length - 1] === 'params') pendingFn[pendingFn.length - 1] = 'body';
      } else if (t.val === '=>') {
        pendingFn.push('body');
      } else if (t.val === '{') {
        let isClass = false;
        for (let b = s - 1; b >= 0 && b >= s - 12; b--) {
          const bt = tokens[sig[b]];
          if (bt.type === 'punc' && (bt.val === ';' || bt.val === '{' || bt.val === '}')) break;
          if (bt.type === 'id' && bt.val === 'class') { isClass = true; break; }
        }
        let kind = 'block';
        if (isClass) kind = 'class';
        else if (!prevT) kind = 'obj';
        else if (prevT.type === 'punc') {
          if (prevT.val === '=>') kind = 'block';
          else if (['=', '(', '[', ',', ':', '?', '||', '&&', '??', '!', '...'].includes(prevT.val)) kind = 'obj';
        } else if (prevT.type === 'id' && ['return', 'throw', 'yield', 'await', 'case', 'const', 'let', 'var'].includes(prevT.val)) kind = 'obj';
        let isFnBody = false;
        if (kind === 'block' && pendingFn.length && pendingFn[pendingFn.length - 1] === 'body'
          && prevT && prevT.type === 'punc' && (prevT.val === ')' || prevT.val === '=>')) {
          isFnBody = true;
          pendingFn.pop();
        } else if (kind === 'obj' && pendingFn.length && pendingFn[pendingFn.length - 1] === 'body' && prevT && prevT.type === 'punc' && prevT.val === '(') {
          // "=> ({" : arrow returning object
          pendingFn.pop();
          fnDepth++;
          braceStack.push({ kind, isFnBody: false, arrowExpr: true });
          continue;
        }
        if (isFnBody) fnDepth++;
        braceStack.push({ kind, isFnBody });
      } else if (t.val === '}') {
        const f = braceStack.pop();
        if (f && f.isFnBody) fnDepth = Math.max(0, fnDepth - 1);
        if (f && f.arrowExpr) fnDepth = Math.max(0, fnDepth - 1);
      }
      continue;
    }

    if (t.type !== 'id') continue;
    if (t.val === 'function') { pendingFn.push('params'); continue; }
    if (!live.has(t.val)) continue;
    if (prevT && prevT.type === 'punc' && (prevT.val === '.' || prevT.val === '?.')) continue;
    if (prevT && prevT.type === 'id' && (prevT.val === 'get' || prevT.val === 'set') && nextT && nextT.type === 'punc' && nextT.val === '(') continue; // getter/setter name

    const top = braceStack.length ? braceStack[braceStack.length - 1] : null;
    const info = live.get(t.val);
    if (top && top.kind === 'obj' && nextT && nextT.type === 'punc' && nextT.val === ':') {
      const prevIsStart = prevT && prevT.type === 'punc' && (prevT.val === '{' || prevT.val === ',');
      if (prevIsStart) continue;
    }
    if (prevT && prevT.type === 'id' && ['const', 'let', 'var', 'function', 'class'].includes(prevT.val)) {
      throw new Error('[fix193] cyclic import "' + t.val + '" is re-declared locally; cannot rewrite safely');
    }
    if (top && top.kind === 'class' && prevT && ((prevT.type === 'punc' && ['{', ';', '}', '*'].includes(prevT.val)) || (prevT.type === 'id' && ['static', 'async', 'get', 'set'].includes(prevT.val)))) continue;

    const shorthand = top && top.kind === 'obj' && prevT && prevT.type === 'punc' && (prevT.val === '{' || prevT.val === ',')
      && nextT && nextT.type === 'punc' && (nextT.val === ',' || nextT.val === '}');
    if (opts.getters && top && top.kind === 'obj') {
      // export list of the module: emit a lazy getter instead of an eager read
      if (shorthand) { t.val = 'get ' + t.val + '(){return ' + info.expr + ';}'; continue; }
      if (prevT && prevT.type === 'punc' && prevT.val === ':') { t.val = info.expr; continue; }
    }

    if (fnDepth === 0 && !info.eagerTopLevelSafe) eagerReads.push(t.val);

    t.val = shorthand ? t.val + ':' + info.expr : info.expr;
  }
  return { code: tokens.map((x) => x.val).join(''), eagerReads };
}

/** Is "name" a hoisted top-level function declaration of depAbs (directly exported or via export list)? */
function isHoistedFunctionExport(depAbs, name) {
  if (name === 'default' || name === '*') return false;
  const src = stripJsComments(fs.readFileSync(depAbs, 'utf8'));
  const esc = name.replace(/[$]/g, '\\$');
  if (new RegExp('^[ \\t]*export\\s+(?:async\\s+)?function\\s*\\*?\\s*' + esc + '\\s*\\(', 'm').test(src)) return true;
  if (new RegExp('^[ \\t]*(?:async\\s+)?function\\s*\\*?\\s*' + esc + '\\s*\\(', 'm').test(src)) {
    for (const m of src.matchAll(/^[ \t]*export\s*\{([^}]+)\}/gm)) {
      for (const it of parseNamedSpecifiers(m[1])) if (it.local === name) return true;
    }
  }
  return false;
}

function isExternalSpec(spec, fromAbs, rootDir) {
  if (!spec.startsWith('.')) return true;
  const resolved = path.resolve(path.dirname(fromAbs), spec);
  const rel = path.relative(rootDir, resolved).replace(/\\/g, '/');
  return rel.startsWith('vendor/') || rel.startsWith('../');
}

function splitTopComma(str) {
  const parts = [];
  let depth = 0, q = '', cur = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (q) {
      cur += c;
      if (c === '\\' && i + 1 < str.length) { cur += str[++i]; continue; }
      if (c === q) q = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { q = c; cur += c; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    if (c === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseNamedSpecifiers(listStr) {
  return splitTopComma(listStr).map((tok) => {
    const m = tok.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
    return m ? { imported: m[1], local: m[2] } : { imported: tok, local: tok };
  });
}

function collectGraph(entryAbs, rootDir) {
  const visited = new Set();
  const order = [];
  const depsOf = new Map();
  const nsImported = new Set();

  const visit = (abs) => {
    if (visited.has(abs)) return;
    visited.add(abs);
    const clean = stripJsComments(fs.readFileSync(abs, 'utf8'));
    const imps = [];
    for (const m of clean.matchAll(/import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2\s*;?/g)) {
      const clause = m[1].trim(), spec = m[3];
      if (!isExternalSpec(spec, abs, rootDir)) {
        const depAbs = path.resolve(path.dirname(abs), spec);
        if (clause.startsWith('* as ')) nsImported.add(depAbs);
        imps.push({ spec, depAbs });
        visit(depAbs);
      }
    }
    for (const m of clean.matchAll(/import\s+(['"])([^'"]+)\1\s*;?/g)) {
      const spec = m[2];
      if (!isExternalSpec(spec, abs, rootDir)) {
        const depAbs = path.resolve(path.dirname(abs), spec);
        imps.push({ spec, depAbs });
        visit(depAbs);
      }
    }
    depsOf.set(abs, imps);
    order.push(abs);
  };
  visit(entryAbs);
  return { order, depsOf, nsImported };
}

function transformModuleBody(abs, rootDir, modVarOf, vendorState, exportKeyOf = null, cyclicDeps = null) {
  let code = stripJsComments(fs.readFileSync(abs, 'utf8'));
  const exports = new Set();
  const live = new Map(); // fix193: cyclic import locals -> live namespace read
  const keyOf = (depAbs, name) => (exportKeyOf ? exportKeyOf(depAbs, name) : name);

  // Replace import declarations (external vendor hoisted to top; internal mapped to module scope object)
  code = code.replace(/^[ \t]*import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2\s*;?[ \t]*$/gm, (_, clause, _q, spec) => {
    const cl = clause.trim();
    if (isExternalSpec(spec, abs, rootDir)) {
      const resolved = path.resolve(path.dirname(abs), spec);
      const relRoot = './' + path.relative(rootDir, resolved).replace(/\\/g, '/');
      if (cl.startsWith('* as ')) {
        const local = cl.slice(5).trim();
        const alias = vendorState.ns(relRoot);
        return `const ${local}=${alias};`;
      }
      if (cl.startsWith('{')) {
        const specs = parseNamedSpecifiers(cl.slice(1, -1));
        return specs.map((s) => `const ${s.local}=${vendorState.named(relRoot, s.imported)};`).join(' ');
      }
      const mMix = cl.match(/^([A-Za-z_$][\w$]*)\s*,\s*\{([\s\S]+)\}$/);
      if (mMix) {
        const defLine = `const ${mMix[1]}=${vendorState.def(relRoot)};`;
        const named = parseNamedSpecifiers(mMix[2]).map((s) => `const ${s.local}=${vendorState.named(relRoot, s.imported)};`).join(' ');
        return defLine + ' ' + named;
      }
      return `const ${cl}=${vendorState.def(relRoot)};`;
    }
    const depAbs = path.resolve(path.dirname(abs), spec);
    const mv = modVarOf.get(depAbs);
    if (cyclicDeps && cyclicDeps.has(depAbs)) {
      // fix193: cyclic edge -> no eager read; references become live namespace reads.
      const add = (local, exported) => live.set(local, { expr: mv + '.' + keyOf(depAbs, exported), eagerTopLevelSafe: false, depAbs, exported });
      if (cl.startsWith('* as ')) { live.set(cl.slice(5).trim(), { expr: mv, eagerTopLevelSafe: false, depAbs, exported: '*' }); return ''; }
      if (cl.startsWith('{')) { for (const sp of parseNamedSpecifiers(cl.slice(1, -1))) add(sp.local, sp.imported); return ''; }
      const mm = cl.match(/^([A-Za-z_$][\w$]*)\s*,\s*\{([\s\S]+)\}$/);
      if (mm) { add(mm[1], 'default'); for (const sp of parseNamedSpecifiers(mm[2])) add(sp.local, sp.imported); return ''; }
      add(cl, 'default');
      return '';
    }
    if (cl.startsWith('* as ')) return `const ${cl.slice(5).trim()}=${mv};`;
    if (cl.startsWith('{')) {
      const mapped = parseNamedSpecifiers(cl.slice(1, -1))
        .map((s) => { const k = keyOf(depAbs, s.imported); return k === s.local ? s.local : `${k}:${s.local}`; })
        .join(',');
      return `const {${mapped}}=${mv};`;
    }
    const mMix = cl.match(/^([A-Za-z_$][\w$]*)\s*,\s*\{([\s\S]+)\}$/);
    if (mMix) {
      const defKey = keyOf(depAbs, 'default');
      const mapped = parseNamedSpecifiers(mMix[2])
        .map((s) => { const k = keyOf(depAbs, s.imported); return k === s.local ? s.local : `${k}:${s.local}`; })
        .join(',');
      return `const ${mMix[1]}=${mv}.${defKey},{${mapped}}=${mv};`;
    }
    return `const ${cl}=${mv}.${keyOf(depAbs, 'default')};`;
  });

  code = code.replace(/^[ \t]*import\s+(['"])([^'"]+)\1\s*;?[ \t]*$/gm, (_, _q, spec) => {
    if (isExternalSpec(spec, abs, rootDir)) {
      const resolved = path.resolve(path.dirname(abs), spec);
      vendorState.sideEffect('./' + path.relative(rootDir, resolved).replace(/\\/g, '/'));
    }
    return '';
  });

  // Transform export declarations
  code = code.replace(/^[ \t]*export\s+default\s+/gm, () => {
    exports.add('default');
    return 'const __default=';
  });
  code = code.replace(/^[ \t]*export\s+async\s+function\s+([A-Za-z_$][\w$]*)/gm, (_, name) => {
    exports.add(name);
    return `async function ${name}`;
  });
  code = code.replace(/^[ \t]*export\s+function\s+([A-Za-z_$][\w$]*)/gm, (_, name) => {
    exports.add(name);
    return `function ${name}`;
  });
  code = code.replace(/^[ \t]*export\s+class\s+([A-Za-z_$][\w$]*)/gm, (_, name) => {
    exports.add(name);
    return `class ${name}`;
  });
  code = code.replace(/^[ \t]*export\s+(const|let|var)\s+([^\n;]+)/gm, (_, kw, rest) => {
    for (const seg of splitTopComma(rest)) {
      const lhs = seg.split('=')[0].trim();
      if (lhs.startsWith('{') || lhs.startsWith('[')) {
        for (const idm of lhs.matchAll(/[A-Za-z_$][\w$]*/g)) exports.add(idm[0]);
      } else {
        const mName = lhs.match(/^[A-Za-z_$][\w$]*/);
        if (mName) exports.add(mName[0]);
      }
    }
    return `${kw} ${rest}`;
  });

  const exportListEntries = [];
  const exportedNames = new Set(exports);
  code = code.replace(/^[ \t]*export\s*\{([^}]+)\}\s*;?[ \t]*$/gm, (_, inside) => {
    for (const item of parseNamedSpecifiers(inside)) {
      const expName = item.local;
      const locName = item.imported;
      exportedNames.add(expName);
      const k = keyOf(abs, expName);
      exportListEntries.push(k === locName ? locName : `${k}:${locName}`);
    }
    return '';
  });

  const retEntries = [];
  for (const name of exports) {
    const k = keyOf(abs, name);
    const loc = name === 'default' ? '__default' : name;
    retEntries.push(k === loc ? loc : `${k}:${loc}`);
  }
  for (const entry of exportListEntries) {
    if (!retEntries.includes(entry)) retEntries.push(entry);
  }
  let eagerReads = [];
  let ret = `{${retEntries.join(',')}}`;
  if (live.size) {
    // fix193: re-exports of cyclic imports become lazy getters (evaluated only when a consumer reads them).
    ret = '{' + retEntries.map((entry) => {
      const ci = entry.indexOf(':');
      const key = ci >= 0 ? entry.slice(0, ci) : entry;
      const loc = ci >= 0 ? entry.slice(ci + 1) : entry;
      if (live.has(loc)) return 'get ' + key + '(){return ' + live.get(loc).expr + ';}';
      return entry;
    }).join(',') + '}';
  }
  let body = `${code}
return ${ret};`;
  if (live.size) {
    const r = rewriteCyclicRefs(body, live);
    body = r.code;
    eagerReads = r.eagerReads.map((n) => ({ local: n, ...(live.get(n) || {}) }));
  }
  return { code: body, exportedNames: [...exportedNames], eagerReads };
}

/**
 * Bundle an entry ES module and all internal relative dependencies into a single minified JS module.
 */
export function bundleEntry(entryRel, rootDir, { minify = true, obfuscate = false } = {}) {
  const entryAbs = path.resolve(rootDir, entryRel);
  const { order, nsImported, depsOf } = collectGraph(entryAbs, rootDir);
  const orderIdx = new Map(order.map((a, i) => [a, i]));
  const cyclicDepsOf = new Map();
  for (const a of order) {
    const late = new Set();
    for (const { depAbs } of depsOf.get(a) || []) if (orderIdx.has(depAbs) && orderIdx.get(depAbs) >= orderIdx.get(a)) late.add(depAbs);
    if (late.size) cyclicDepsOf.set(a, late);
  }
  const cyclicEdges = [];
  const eagerProblems = [];
  const nextHex = makeHexNameGen('_0x');
  const modVarOf = new Map(order.map((abs, i) => [abs, obfuscate ? nextHex() : `$m${i}`]));
  const expKeyMaps = new Map();
  const exportKeyOf = obfuscate
    ? (abs, name) => {
      if (abs === entryAbs || nsImported.has(abs)) return name;
      let m = expKeyMaps.get(abs);
      if (!m) { m = new Map(); expKeyMaps.set(abs, m); }
      if (!m.has(name)) m.set(name, nextHex());
      return m.get(name);
    }
    : null;

  let vSeq = 0;
  const vendorImports = new Map();
  const getVendor = (spec) => {
    if (!vendorImports.has(spec)) vendorImports.set(spec, { defAlias: null, nsAlias: null, namedAliases: new Map(), sideEffect: false });
    return vendorImports.get(spec);
  };
  const nextVendorAlias = () => (obfuscate ? nextHex() : `$v${vSeq++}`);
  const vendorState = {
    def: (spec) => { const v = getVendor(spec); if (!v.defAlias) v.defAlias = nextVendorAlias(); return v.defAlias; },
    ns: (spec) => { const v = getVendor(spec); if (!v.nsAlias) v.nsAlias = nextVendorAlias(); return v.nsAlias; },
    named: (spec, name) => { const v = getVendor(spec); if (!v.namedAliases.has(name)) v.namedAliases.set(name, nextVendorAlias()); return v.namedAliases.get(name); },
    sideEffect: (spec) => { getVendor(spec).sideEffect = true; },
  };

  const reserved = new Set([...modVarOf.values()]);
  let entryExportNames = [];
  const blocks = order.map((abs) => {
    const mv = modVarOf.get(abs);
    const tr = transformModuleBody(abs, rootDir, modVarOf, vendorState, exportKeyOf, cyclicDepsOf.get(abs) || null);
    if (cyclicDepsOf.has(abs)) for (const d of cyclicDepsOf.get(abs)) cyclicEdges.push({ from: path.relative(rootDir, abs).replace(/\\/g, '/'), to: path.relative(rootDir, d).replace(/\\/g, '/') });
    for (const e of tr.eagerReads) eagerProblems.push(path.relative(rootDir, abs) + ' reads cyclic import "' + e.local + '" from ' + path.relative(rootDir, e.depAbs || abs) + ' during module initialisation');
    let body = tr.code;
    if (abs === entryAbs) entryExportNames = tr.exportedNames;
    if (obfuscate) {
      for (const info of vendorImports.values()) {
        if (info.defAlias) reserved.add(info.defAlias);
        if (info.nsAlias) reserved.add(info.nsAlias);
        for (const al of info.namedAliases.values()) reserved.add(al);
      }
      body = mangleModuleScope(body, nextHex, reserved);
    }
    const raw = `const ${mv}=(()=>{${body}})();`;
    return minify ? minifyJs(raw) : raw;
  });
  const entryMv = modVarOf.get(entryAbs);
  const entryNamed = entryExportNames.filter((n) => n !== 'default');
  if (entryNamed.length) blocks.push(`export const {${entryNamed.join(',')}}=${entryMv};`);
  if (entryExportNames.includes('default')) blocks.push(`export default ${entryMv}.default;`);

  if (eagerProblems.length) {
    const cyc = findCycles(order, depsOf).map((c) => c.map((a) => path.relative(rootDir, a)).join(' <-> '));
    throw new Error('[moduleBundler] fix193: unsafe circular import in ' + entryRel + ':\n  - ' + eagerProblems.join('\n  - ') + '\n  cycles:\n  - ' + cyc.join('\n  - ') + '\n  Move the read into a function or break the cycle in src/.');
  }

  const header = [];
  for (const [spec, info] of vendorImports) {
    if (info.nsAlias) header.push(`import * as ${info.nsAlias} from '${spec}';`);
    if (info.defAlias || info.namedAliases.size) {
      const parts = [];
      if (info.defAlias) parts.push(info.defAlias);
      if (info.namedAliases.size) {
        parts.push(`{${[...info.namedAliases].map(([orig, al]) => `${orig} as ${al}`).join(',')}}`);
      }
      header.push(`import ${parts.join(',')} from '${spec}';`);
    }
    if (!info.nsAlias && !info.defAlias && !info.namedAliases.size && info.sideEffect) {
      header.push(`import '${spec}';`);
    }
  }

  let fullCode = [...header, ...blocks].join('\n');
  if (obfuscate) {
    fullCode = obfuscateBundleStrings(fullCode);
    if (minify) fullCode = fullCode.split('\n').filter(Boolean).join('\n');
  }
  return {
    code: fullCode,
    moduleCount: order.length,
    cyclicEdges,
  };
}
