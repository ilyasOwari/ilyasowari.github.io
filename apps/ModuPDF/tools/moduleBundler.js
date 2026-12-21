// Topological DAG bundler for zero-dependency ES module compilation into a single minified bundle.
import fs from 'node:fs';
import path from 'node:path';
import { stripJsComments, minifyJs } from './jsMinify.js';
import { makeHexNameGen, mangleModuleScope, obfuscateBundleStrings } from './jsObfuscate.js';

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

function transformModuleBody(abs, rootDir, modVarOf, vendorState, exportKeyOf = null) {
  let code = stripJsComments(fs.readFileSync(abs, 'utf8'));
  const exports = new Set();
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
  return { code: `${code}\nreturn {${retEntries.join(',')}};`, exportedNames: [...exportedNames] };
}

/**
 * Bundle an entry ES module and all internal relative dependencies into a single minified JS module.
 */
export function bundleEntry(entryRel, rootDir, { minify = true, obfuscate = false } = {}) {
  const entryAbs = path.resolve(rootDir, entryRel);
  const { order, nsImported } = collectGraph(entryAbs, rootDir);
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
    const tr = transformModuleBody(abs, rootDir, modVarOf, vendorState, exportKeyOf);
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
  };
}
