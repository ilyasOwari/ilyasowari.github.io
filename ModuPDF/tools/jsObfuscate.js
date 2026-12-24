// Zero-dependency lexical scope analyzer, identifier mangler, and XOR/Base64 string-table
// obfuscator for production `dist/` builds (keeps Chrome DevTools Sources unreadable while
// preserving 100% hot-loop runtime speed and vendor ES module imports).

const JS_KEYWORDS = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function',
  'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null', 'of',
  'package', 'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this',
  'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield',
  'async', 'from', 'as', 'get', 'set', 'of', 'target', 'meta', 'arguments', 'eval', 'NaN', 'Infinity',
]);

const REGEX_PREV_KW = new Set([
  'return', 'throw', 'case', 'delete', 'typeof', 'void',
  'yield', 'await', 'in', 'instanceof', 'of', 'new', 'else', 'do',
]);
const REGEX_PREV_CHAR = new Set('( [ { , ; : = ! & | ? ~ ^ % * / + - < >'.split(' '));
const isIdStart = (ch) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
const isIdCont = (ch) => isIdStart(ch) || (ch >= '0' && ch <= '9');

export function tokenizeJs(src) {
  const tokens = [];
  let i = 0;
  let prevSig = null;

  const scanString = (quote) => {
    const start = i;
    i++;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\' && i + 1 < src.length) { i += 2; continue; }
      i++;
      if (c === quote) break;
    }
    return src.slice(start, i);
  };

  const scanRegex = () => {
    const start = i;
    let inClass = false;
    i++;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\' && i + 1 < src.length) { i += 2; continue; }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) {
        i++;
        while (i < src.length && isIdStart(src[i])) i++;
        break;
      }
      if (c === '\n') break;
      i++;
    }
    return src.slice(start, i);
  };

  const scanTemplate = () => {
    const start = i;
    i++;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\' && i + 1 < src.length) { i += 2; continue; }
      if (c === '$' && src[i + 1] === '{') {
        i += 2;
        let depth = 1;
        while (i < src.length && depth > 0) {
          const ch = src[i];
          if (ch === "'" || ch === '"') scanString(ch);
          else if (ch === '`') scanTemplate();
          else if (ch === '/' && src[i + 1] === '/') { i += 2; while (i < src.length && src[i] !== '\n') i++; }
          else if (ch === '/' && src[i + 1] === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; }
          else {
            if (ch === '{') depth++;
            else if (ch === '}') depth--;
            i++;
          }
        }
        continue;
      }
      i++;
      if (c === '`') break;
    }
    return src.slice(start, i);
  };

  while (i < src.length) {
    const c = src[i];
    if (c === '\n' || c === '\r') {
      let j = i;
      while (j < src.length && (src[j] === '\n' || src[j] === '\r')) j++;
      tokens.push({ type: 'nl', val: '\n' });
      i = j;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\f' || c === '\v') {
      let j = i + 1;
      while (j < src.length && (src[j] === ' ' || src[j] === '\t' || src[j] === '\f' || src[j] === '\v')) j++;
      tokens.push({ type: 'ws', val: ' ' });
      i = j;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const lit = scanString(c);
      const tok = { type: 'str', val: lit };
      tokens.push(tok);
      prevSig = tok;
      continue;
    }
    if (c === '`') {
      const tpl = scanTemplate();
      const tok = { type: 'tpl', val: tpl };
      tokens.push(tok);
      prevSig = tok;
      continue;
    }
    if (c === '/') {
      const canBeRegex = !prevSig
        || (prevSig.type === 'punc' && REGEX_PREV_CHAR.has(prevSig.val[prevSig.val.length - 1]) && prevSig.val !== '++' && prevSig.val !== '--')
        || (prevSig.type === 'id' && REGEX_PREV_KW.has(prevSig.val));
      if (canBeRegex) {
        const rx = scanRegex();
        const tok = { type: 'rx', val: rx };
        tokens.push(tok);
        prevSig = tok;
        continue;
      }
    }
    if (isIdStart(c)) {
      let j = i + 1;
      while (j < src.length && isIdCont(src[j])) j++;
      const word = src.slice(i, j);
      const tok = { type: 'id', val: word };
      tokens.push(tok);
      prevSig = tok;
      i = j;
      continue;
    }
    if (c >= '0' && c <= '9') {
      let j = i + 1;
      while (j < src.length && (isIdCont(src[j]) || src[j] === '.' || ((src[j] === '+' || src[j] === '-') && (src[j - 1] === 'e' || src[j - 1] === 'E')))) j++;
      const tok = { type: 'num', val: src.slice(i, j) };
      tokens.push(tok);
      prevSig = tok;
      i = j;
      continue;
    }
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    let p = c;
    if (['===', '!==', '>>>', '...', '**=', '&&=', '||=', '??=', '<<=', '>>='].includes(three)) p = three;
    else if (['==', '!=', '<=', '>=', '=>', '++', '--', '&&', '||', '??', '?.', '**', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>'].includes(two)) p = two;
    const tok = { type: 'punc', val: p };
    tokens.push(tok);
    prevSig = tok;
    i += p.length;
  }
  return tokens;
}

function sigPrev(tokens, idx) {
  for (let i = idx - 1; i >= 0; i--) {
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') return i;
  }
  return -1;
}

function sigNext(tokens, idx) {
  for (let i = idx + 1; i < tokens.length; i++) {
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') return i;
  }
  return -1;
}

function decodeJsStringLiteral(lit) {
  const q = lit[0];
  if ((q !== "'" && q !== '"') || lit.length < 2 || lit[lit.length - 1] !== q) return null;
  const body = lit.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') { out += c; continue; }
    i++;
    if (i >= body.length) return null;
    const e = body[i];
    if (e === 'n') out += '\n';
    else if (e === 'r') out += '\r';
    else if (e === 't') out += '\t';
    else if (e === 'b') out += '\b';
    else if (e === 'f') out += '\f';
    else if (e === 'v') out += '\v';
    else if (e === '0' && !(body[i + 1] >= '0' && body[i + 1] <= '9')) out += '\0';
    else if (e === '\\' || e === "'" || e === '"') out += e;
    else if (e === 'x') {
      const hex = body.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) return null;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 2;
    } else if (e === 'u') {
      if (body[i + 1] === '{') {
        const end = body.indexOf('}', i + 2);
        if (end < 0) return null;
        const hex = body.slice(i + 2, end);
        if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) return null;
        out += String.fromCodePoint(parseInt(hex, 16));
        i = end;
      } else {
        const hex = body.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
        out += String.fromCharCode(parseInt(hex, 16));
        i += 4;
      }
    } else {
      out += e;
    }
  }
  return out;
}

const HEX_ALPH = 'abcdef0123456789';
export function makeHexNameGen(prefix = '_0x') {
  let seq = 0x1a3;
  const used = new Set();
  return () => {
    for (;;) {
      const n = (seq = (seq + 7) >>> 0);
      const name = prefix + n.toString(16);
      if (!used.has(name)) { used.add(name); return name; }
    }
  };
}

/**
 * Collect top-level declared identifiers inside a single module body (excluding
 * class/object method names and property keys) and safely rename all non-property
 * references within that module scope, while preserving exported property keys via `{ origName: obfuscatedLocal }`.
 */
export function mangleModuleScope(bodyCode, nextName, reserved = new Set()) {
  const tokens = tokenizeJs(bodyCode);
  const sig = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') sig.push(i);
  }

  // Track brace/paren/bracket depth on significant tokens to identify module-root declarations
  // as well as all nested function/var/let/const/catch declarations safely when no shadowing conflict exists.
  const declared = new Set();
  let braceDepth = 0;
  let parenDepth = 0;
  const classBraceDepths = new Set();

  const collectBindingPattern = (startSigIdx) => {
    let k = startSigIdx;
    while (k < sig.length) {
      const t = tokens[sig[k]];
      if (t.type === 'punc' && (t.val === '{' || t.val === '[')) {
        const open = t.val;
        const close = open === '{' ? '}' : ']';
        let d = 1;
        k++;
        while (k < sig.length && d > 0) {
          const tk = tokens[sig[k]];
          if (tk.type === 'punc') {
            if (tk.val === open) d++;
            else if (tk.val === close) { d--; if (d === 0) { k++; break; } }
            else if (tk.val === '=' && d === 1) {
              // Skip default value expression until `,` or closing brace/bracket at d === 1
              let ed = 0;
              k++;
              while (k < sig.length) {
                const etk = tokens[sig[k]];
                if (etk.type === 'punc') {
                  if (etk.val === '(' || etk.val === '[' || etk.val === '{') ed++;
                  else if (etk.val === ')' || etk.val === ']' || etk.val === '}') {
                    if (ed === 0) break;
                    ed--;
                  } else if (etk.val === ',' && ed === 0) break;
                }
                k++;
              }
              continue;
            }
          } else if (tk.type === 'id' && !JS_KEYWORDS.has(tk.val)) {
            const nextT = k + 1 < sig.length ? tokens[sig[k + 1]] : null;
            // In `{ a: b }`, `a` is property key (do NOT declare), `b` is local variable!
            // In `{ a }` or `{ a = 1 }`, `a` is shorthand property AND local variable, so if we rename `a`, `{ a }` MUST become `{ a: _0x... }`!
            if (!(open === '{' && d === 1 && nextT && nextT.type === 'punc' && nextT.val === ':')) {
              declared.add(tk.val);
            }
          }
          k++;
        }
        return k;
      }
      if (t.type === 'id' && !JS_KEYWORDS.has(t.val)) {
        declared.add(t.val);
        return k + 1;
      }
      return k + 1;
    }
    return k;
  };

  for (let s = 0; s < sig.length; s++) {
    const ti = sig[s];
    const t = tokens[ti];
    if (t.type === 'punc') {
      if (t.val === '{') braceDepth++;
      else if (t.val === '}') {
        classBraceDepths.delete(braceDepth);
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (t.val === '(') parenDepth++;
      else if (t.val === ')') parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (t.type !== 'id') continue;

    const prevT = s > 0 ? tokens[sig[s - 1]] : null;
    if (prevT && prevT.type === 'punc' && (prevT.val === '.' || prevT.val === '?.')) continue;

    if (t.val === 'class') {
      const nextT = s + 1 < sig.length ? tokens[sig[s + 1]] : null;
      if (nextT && nextT.type === 'id' && !JS_KEYWORDS.has(nextT.val)) {
        declared.add(nextT.val);
      }
      // Find opening `{` of class body to mark class method level
      let k = s + 1;
      while (k < sig.length && !(tokens[sig[k]].type === 'punc' && tokens[sig[k]].val === '{')) k++;
      if (k < sig.length) classBraceDepths.add(braceDepth + 1);
      continue;
    }

    if (t.val === 'function') {
      let k = s + 1;
      if (k < sig.length && tokens[sig[k]].type === 'punc' && tokens[sig[k]].val === '*') k++;
      if (k < sig.length && tokens[sig[k]].type === 'id' && !JS_KEYWORDS.has(tokens[sig[k]].val)) {
        declared.add(tokens[sig[k]].val);
      }
      continue;
    }

    if ((t.val === 'const' || t.val === 'let' || t.val === 'var') && parenDepth === 0 && braceDepth === 0) {
      let k = s + 1;
      while (k < sig.length) {
        if (tokens[sig[k]].type === 'punc' && tokens[sig[k]].val === '...') k++;
        k = collectBindingPattern(k);
        // Skip initializer `= ...` until top-level `,` or `;` or newline ASI
        let ed = 0;
        while (k < sig.length) {
          const tk = tokens[sig[k]];
          if (tk.type === 'punc') {
            if (tk.val === '(' || tk.val === '[' || tk.val === '{') ed++;
            else if (tk.val === ')' || tk.val === ']' || tk.val === '}') {
              if (ed === 0) break;
              ed--;
            } else if (ed === 0 && (tk.val === ',' || tk.val === ';')) break;
          } else if (ed === 0 && tk.type === 'id' && (tk.val === 'const' || tk.val === 'let' || tk.val === 'var' || tk.val === 'function' || tk.val === 'class' || tk.val === 'return' || tk.val === 'if' || tk.val === 'for' || tk.val === 'while' || tk.val === 'try' || tk.val === 'switch')) {
            break;
          }
          k++;
        }
        if (k < sig.length && tokens[sig[k]].type === 'punc' && tokens[sig[k]].val === ',') {
          k++;
          continue;
        }
        break;
      }
    }
  }

  // fix185: template literals are single tokens, so identifiers referenced only inside
  // `${...}` expressions were never renamed at the use site while their declaration was,
  // causing ReferenceError (e.g. ROMAN_PAT in checkBoxOps.js) and a blank dist app.
  const tplText = tokens.filter((t) => t.type === 'tpl').map((t) => t.val).join('\n');
  const usedInTemplate = (id) => tplText.length > 0 && new RegExp('(^|[^\w$.])' + id.replace(/\$/g, '\\$') + '(?![\w$])').test(tplText);

  const renameMap = new Map();
  for (const id of declared) {
    if (JS_KEYWORDS.has(id) || reserved.has(id) || id.startsWith('$m') || id.startsWith('$v')) continue;
    if (usedInTemplate(id)) continue;
    renameMap.set(id, nextName());
  }
  if (!renameMap.size) return tokens.map((t) => t.val).join('');

  // Second pass: determine brace contexts (object literal / destructuring vs block / class body)
  // AND parenthesis/bracket depth AT which each `{` was opened (`{ kind, pDepth, bDepth }`),
  // so `call({ a: 1 }), LOAD_MS` knows `, LOAD_MS` is at `pDepth = 1` (outer function call), NOT inside `{ a: 1 }`!
  const braceStack = []; // [{ kind: 'obj' | 'class' | 'block', pDepth: number, bDepth: number }]
  let pDepth = 0;
  let bDepth = 0;
  for (let s = 0; s < sig.length; s++) {
    const ti = sig[s];
    const t = tokens[ti];
    const prevT = s > 0 ? tokens[sig[s - 1]] : null;
    const nextT = s + 1 < sig.length ? tokens[sig[s + 1]] : null;

    if (t.type === 'punc') {
      if (t.val === '(') pDepth++;
      else if (t.val === ')') pDepth = Math.max(0, pDepth - 1);
      else if (t.val === '[') bDepth++;
      else if (t.val === ']') bDepth = Math.max(0, bDepth - 1);
      else if (t.val === '{') {
        let isClass = false;
        for (let b = s - 1; b >= 0 && b >= s - 12; b--) {
          const bt = tokens[sig[b]];
          if (bt.type === 'punc' && (bt.val === ';' || bt.val === '{' || bt.val === '}')) break;
          if (bt.type === 'id' && bt.val === 'class') { isClass = true; break; }
        }
        if (isClass) {
          braceStack.push({ kind: 'class', pDepth, bDepth });
        } else {
          let isObj = false;
          if (!prevT) {
            isObj = true;
          } else if (prevT.type === 'punc') {
            if (prevT.val === '=>') {
              // Arrow function body `(...) => { ... }` is a code block UNLESS wrapped in parens `=> ({ ... })` (in which case prevT is `(`)!
              isObj = false;
            } else if (['=', '(', '[', ',', ':', '?', '||', '&&', '??', '!', '...'].includes(prevT.val)) {
              isObj = true;
            }
          } else if (prevT.type === 'id') {
            if (['return', 'throw', 'yield', 'await', 'case'].includes(prevT.val)) {
              isObj = true;
            } else if (['const', 'let', 'var'].includes(prevT.val)) {
              // Destructuring binding `const { a, b } = ...`!
              isObj = true;
            }
          }
          braceStack.push({ kind: isObj ? 'obj' : 'block', pDepth, bDepth });
        }
      } else if (t.val === '}') {
        braceStack.pop();
      }
      continue;
    }

    if (t.type !== 'id' || !renameMap.has(t.val)) continue;
    const obf = renameMap.get(t.val);

    // 1. Member access `obj.foo` or `obj?.foo` -> never rename property `foo`
    if (prevT && prevT.type === 'punc' && (prevT.val === '.' || prevT.val === '?.')) continue;

    const topFrame = braceStack.length ? braceStack[braceStack.length - 1] : { kind: 'block', pDepth: 0, bDepth: 0 };
    const atTopBraceLevel = pDepth === topFrame.pDepth && bDepth === topFrame.bDepth;

    // 2. Direct member inside `class { method() {} static prop = 1; get x() {} }` -> keep method/field name!
    if (topFrame.kind === 'class' && atTopBraceLevel) {
      const prevIsMod = prevT && prevT.type === 'id' && ['static', 'async', 'get', 'set'].includes(prevT.val);
      const prevIsClassOpen = prevT && prevT.type === 'punc' && (prevT.val === '{' || prevT.val === ';' || prevT.val === '}' || prevT.val === '*');
      if ((prevIsMod || prevIsClassOpen) && nextT && nextT.type === 'punc' && (nextT.val === '(' || nextT.val === '=' || nextT.val === ';')) {
        continue;
      }
    }

    // 3. Directly at top level of object literal or destructuring `{ ... }` (NOT inside nested `fn(...)` or `[...]`)
    if (topFrame.kind === 'obj' && atTopBraceLevel) {
      const afterKeyStart = prevT && prevT.type === 'punc' && (prevT.val === '{' || prevT.val === ',');
      const afterMod = prevT && prevT.type === 'id' && ['async', 'get', 'set'].includes(prevT.val);
      if (afterKeyStart || afterMod) {
        if (nextT && nextT.type === 'punc' && (nextT.val === ':' || nextT.val === '(')) {
          continue;
        }
        if (nextT && nextT.type === 'punc' && (nextT.val === ',' || nextT.val === '}' || nextT.val === '=')) {
          t.val = `${t.val}:${obf}`;
          continue;
        }
      }
    }

    // 4. Label `loop: for (...)` or `break loop;` / `continue loop;`
    // fix198: a real label only follows a statement boundary; `cond ? NAME : y` and `case NAME:` are references
    // (the old rule left `?MOBILE_MULTI_ACTIONS` unrenamed in dist -> "Can't find variable" on mobile multi-select).
    const labelCtx = !prevT || (prevT.type === 'punc' && [';', '{', '}', ')'].includes(prevT.val)) || (prevT.type === 'id' && (prevT.val === 'else' || prevT.val === 'do'));
    if (nextT && nextT.type === 'punc' && nextT.val === ':' && labelCtx && !(topFrame.kind === 'obj' && atTopBraceLevel)) {
      continue;
    }
    if (prevT && prevT.type === 'id' && (prevT.val === 'break' || prevT.val === 'continue')) continue;

    t.val = obf;
  }

  return tokens.map((t) => t.val).join('');
}

/**
 * Encode string literals across the whole bundled module into a single runtime-decoded
 * XOR + UTF-8 table (`_0xS(idx)`), skipping top-level `import ... from '...'` specifiers,
 * object property keys (`{ 'key': val }`), and tiny 0-2 char hot tokens.
 */
export function obfuscateBundleStrings(bundleCode, { xorKey = 0x5a } = {}) {
  const tokens = tokenizeJs(bundleCode);
  const poolIndex = new Map();
  const poolStrings = [];

  // Identify top-level `import ... from '...'` lines so module specifiers remain static ES imports
  let inImportStmt = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const pi = sigPrev(tokens, i);
    const prev = pi >= 0 ? tokens[pi] : null;
    const ni = sigNext(tokens, i);
    const next = ni >= 0 ? tokens[ni] : null;

    if (t.type === 'id' && t.val === 'import' && (!prev || (prev.type === 'punc' && (prev.val === ';' || prev.val === '}')) || pi < 0)) {
      if (!(next && next.type === 'punc' && (next.val === '(' || next.val === '.'))) {
        inImportStmt = true;
      }
    }
    if (inImportStmt) {
      if ((t.type === 'punc' && t.val === ';') || (t.type === 'str' && prev && ((prev.type === 'id' && (prev.val === 'from' || prev.val === 'import'))))) {
        if (t.type === 'str') {
          // If followed by `;`, statement ends at `;`, else ends right here
          if (!(next && next.type === 'punc' && next.val === ';')) inImportStmt = false;
          continue;
        }
        inImportStmt = false;
      }
      continue;
    }

    if (t.type !== 'str') continue;

    // Never replace object/class string property keys `{ 'foo': 1 }` or `{ 'foo'() {} }`
    if (next && next.type === 'punc' && (next.val === ':' || next.val === '(')) continue;

    const decoded = decodeJsStringLiteral(t.val);
    if (decoded === null || decoded.length < 3) continue;
    if (decoded === 'use strict' || decoded === 'node:fs') continue;

    let idx = poolIndex.get(decoded);
    if (idx === undefined) {
      idx = poolStrings.length;
      poolIndex.set(decoded, idx);
      poolStrings.push(decoded);
    }
    t.val = `_0xS(${idx})`;
  }

  if (!poolStrings.length) return bundleCode;

  // Encode all pool strings as a single UTF-8 byte stream XORed with a rolling key, stored as base64
  const enc = new TextEncoder();
  const joined = poolStrings.map((s) => Buffer.from(enc.encode(s)).toString('base64'));
  // Light XOR over the joined table so `grep` / `Sources` text search cannot match base64 of plain words either
  const rawPayload = Buffer.from(JSON.stringify(joined), 'utf8');
  for (let i = 0; i < rawPayload.length; i++) {
    rawPayload[i] ^= (xorKey + (i * 13)) & 0xff;
  }
  const b64Payload = rawPayload.toString('base64');

  const decoderHeader = [
    `const _0xT=(()=>{const b=atob("${b64Payload}"),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i)^(${xorKey}+i*13&255);const a=JSON.parse(new TextDecoder().decode(u)),d=new TextDecoder(),c=new Array(a.length);return(k)=>{let v=c[k];if(v!==undefined)return v;const s=atob(a[k]),x=new Uint8Array(s.length);for(let i=0;i<s.length;i++)x[i]=s.charCodeAt(i);return c[k]=d.decode(x);};})();`,
    'const _0xS=_0xT;',
  ].join('');

  // Place decoder right after top-level static `import` statements (ES module spec requires `import` at top)
  const rebuilt = tokens.map((t) => t.val).join('');
  const lines = rebuilt.split('\n');
  let insertAt = 0;
  while (insertAt < lines.length && /^\s*import\b/.test(lines[insertAt])) insertAt++;
  lines.splice(insertAt, 0, decoderHeader);
  return lines.join('\n');
}
