// Lexer-based JS & CSS minifier (zero external dependencies, preserves strings/regex/ASI).

const REGEX_PREV_KW = new Set([
  'return', 'throw', 'case', 'delete', 'typeof', 'void',
  'yield', 'await', 'in', 'instanceof', 'of', 'new', 'else', 'do',
]);
const REGEX_PREV_CHAR = new Set('( [ { , ; : = ! & | ? ~ ^ % * / + - < >'.split(' '));
const isIdStart = (ch) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
const isIdCont = (ch) => isIdStart(ch) || (ch >= '0' && ch <= '9');

function scanString(src, i, quote) {
  let out = quote;
  i++;
  while (i < src.length) {
    const c = src[i];
    out += c;
    if (c === '\\' && i + 1 < src.length) {
      out += src[i + 1];
      i += 2;
      continue;
    }
    i++;
    if (c === quote) break;
  }
  return [out, i];
}

function scanRegex(src, i) {
  let out = '/';
  let inClass = false;
  i++;
  while (i < src.length) {
    const c = src[i];
    out += c;
    if (c === '\\' && i + 1 < src.length) {
      out += src[i + 1];
      i += 2;
      continue;
    }
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      i++;
      while (i < src.length && isIdStart(src[i])) { out += src[i++]; }
      break;
    }
    if (c === '\n') break;
    i++;
  }
  return [out, i];
}

function scanTemplate(src, i) {
  let out = '`';
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length) {
      out += c + src[i + 1];
      i += 2;
      continue;
    }
    if (c === '$' && src[i + 1] === '{') {
      out += '${';
      i += 2;
      let depth = 1;
      const start = i;
      while (i < src.length && depth > 0) {
        const ch = src[i];
        if (ch === "'" || ch === '"') {
          const [, ni] = scanString(src, i, ch);
          i = ni;
        } else if (ch === '`') {
          const [, ni] = scanTemplate(src, i);
          i = ni;
        } else {
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
          if (depth === 0) break;
          i++;
        }
      }
      out += stripJsComments(src.slice(start, i)) + '}';
      if (i < src.length && src[i] === '}') i++;
      continue;
    }
    out += c;
    i++;
    if (c === '`') break;
  }
  return [out, i];
}

/**
 * Strip all JS line & block comments safely without touching strings, regexes, or template literals.
 */
export function stripJsComments(src) {
  let out = '';
  let i = 0;
  let prevSigChar = '';
  let lastWord = '';

  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"') {
      const [lit, ni] = scanString(src, i, c);
      out += lit;
      prevSigChar = c;
      lastWord = '';
      i = ni;
      continue;
    }
    if (c === '`') {
      const [tpl, ni] = scanTemplate(src, i);
      out += tpl;
      prevSigChar = '`';
      lastWord = '';
      i = ni;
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
      out += ' ';
      continue;
    }
    if (c === '/') {
      const canBeRegex = !prevSigChar
        || (REGEX_PREV_CHAR.has(prevSigChar) && !(prevSigChar === '+' && src[i - 1] === '+') && !(prevSigChar === '-' && src[i - 1] === '-'))
        || (lastWord && REGEX_PREV_KW.has(lastWord));
      if (canBeRegex) {
        const [rx, ni] = scanRegex(src, i);
        out += rx;
        prevSigChar = '/';
        lastWord = '';
        i = ni;
        continue;
      }
    }
    if (isIdStart(c)) {
      let j = i + 1;
      while (j < src.length && isIdCont(src[j])) j++;
      lastWord = src.slice(i, j);
      out += lastWord;
      prevSigChar = lastWord[lastWord.length - 1];
      i = j;
      continue;
    }
    if (c >= '0' && c <= '9') {
      let j = i + 1;
      while (j < src.length && (isIdCont(src[j]) || src[j] === '.')) j++;
      const num = src.slice(i, j);
      out += num;
      prevSigChar = '0';
      lastWord = '';
      i = j;
      continue;
    }
    if (!/\s/.test(c)) {
      prevSigChar = c;
      lastWord = '';
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Minify JS by stripping comments and collapsing horizontal whitespace safely (ASI-safe newlines preserved).
 */
export function minifyJs(src) {
  const noComments = stripJsComments(src);
  const lines = [];
  for (const raw of noComments.split(/\r?\n/)) {
    let out = '';
    let i = 0;
    let prevSigChar = '';
    let lastWord = '';
    const s = raw.trim();
    if (!s) continue;
    while (i < s.length) {
      const c = s[i];
      if (c === "'" || c === '"') {
        const [lit, ni] = scanString(s, i, c);
        out += lit;
        prevSigChar = c;
        lastWord = '';
        i = ni;
      } else if (c === '`') {
        const [tpl, ni] = scanTemplate(s, i);
        out += tpl;
        prevSigChar = '`';
        lastWord = '';
        i = ni;
      } else if (c === '/') {
        const canBeRegex = !prevSigChar
          || (REGEX_PREV_CHAR.has(prevSigChar) && !(prevSigChar === '+' && s[i - 1] === '+') && !(prevSigChar === '-' && s[i - 1] === '-'))
          || (lastWord && REGEX_PREV_KW.has(lastWord));
        if (canBeRegex) {
          const [rx, ni] = scanRegex(s, i);
          out += rx;
          prevSigChar = '/';
          lastWord = '';
          i = ni;
          continue;
        }
        out += c;
        prevSigChar = c;
        lastWord = '';
        i++;
      } else if (isIdStart(c)) {
        let j = i + 1;
        while (j < s.length && isIdCont(s[j])) j++;
        lastWord = s.slice(i, j);
        out += lastWord;
        prevSigChar = lastWord[lastWord.length - 1];
        i = j;
      } else if (c >= '0' && c <= '9') {
        let j = i + 1;
        while (j < s.length && (isIdCont(s[j]) || s[j] === '.')) j++;
        out += s.slice(i, j);
        prevSigChar = '0';
        lastWord = '';
        i = j;
      } else if (c === ' ' || c === '\t') {
        while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
        const prev = out[out.length - 1] || '';
        const next = s[i] || '';
        if (prev && next && (isIdCont(prev) || prev === ')' || prev === ']') && (isIdCont(next) || next === '(' || next === '{' || next === '/')) {
          out += ' ';
        } else if (prev && next && !'({[;,?:'.includes(prev) && !')]}.,;:?'.includes(next)) {
          if (!((prev === '=' || prev === '+') && next === '=') && (isIdCont(prev) || isIdCont(next))) out += ' ';
        }
      } else {
        out += c;
        prevSigChar = c;
        lastWord = '';
        i++;
      }
    }
    if (out) lines.push(out);
  }
  return lines.join('\n');
}

export function minifyCss(css) {
  return String(css || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>+~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}
