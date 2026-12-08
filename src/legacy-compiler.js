'use strict';
// Nile compiler v0.3: turns Nile source into JavaScript.

const WORDS = {
  and: '&&', or: '||', not: '!',
  true: 'true', false: 'false', none: 'null',
  print: 'console.log',
};

// Built-in functions available in every Nile program.
const PRELUDE = `function len(x) { return typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.keys(x).length : x.length; }
function range(a, b) { if (b === undefined) { b = a; a = 0; } var r = []; for (var i = a; i < b; i++) r.push(i); return r; }
function str(x) { return String(x); }
function num(x) { return Number(x); }
function keys(o) { return Object.keys(o); }
function to_json(x) { return JSON.stringify(x, null, 2); }
async function __send(url, options) {
  var res = await fetch(url, options);
  var text = await res.text();
  var data = text;
  try { data = JSON.parse(text); } catch (e) {}
  return { status: res.status, ok: res.ok, data: data };
}
async function get(url, headers) { return __send(url, { headers: headers || {} }); }
async function post(url, body, headers) {
  var h = Object.assign({ 'Content-Type': 'application/json' }, headers || {});
  return __send(url, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) });
}
`;

function fail(line, message) {
  throw new Error(`Line ${line}: ${message}`);
}

// Remove a # comment, ignoring # inside strings.
function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#') return line.slice(0, i);
  }
  return line;
}

// How many brackets are still open at the end of this text (ignores strings).
function bracketDepth(src) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
  }
  return depth;
}

function templateText(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '`') out += '\\`';
    else if (c === '$' && text[i + 1] === '{') {
      out += '\\${';
      i++;
    } else if (c === '\\' && i + 1 < text.length) {
      out += c + text[i + 1];
      i++;
    } else {
      out += c;
    }
  }
  return out;
}

function interpolationEnd(src, start, line) {
  let depth = 1;
  let quote = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  fail(line, 'a string interpolation brace is not closed; add }');
}

function interpolateString(src, start, line) {
  let out = '`';
  let text = '';
  let i = start + 1;

  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      if (i + 1 >= src.length) fail(line, 'a string is missing its closing quote');
      text += c + src[i + 1];
      i += 2;
    } else if (src.startsWith('${', i)) {
      text += '${';
      i += 2;
    } else if (src.startsWith('{{', i)) {
      text += '{';
      i += 2;
    } else if (src.startsWith('}}', i)) {
      text += '}';
      i += 2;
    } else if (c === '{') {
      const end = interpolationEnd(src, i + 1, line);
      const expression = src.slice(i + 1, end).trim();
      if (!expression) fail(line, 'a string interpolation expression cannot be empty');
      out += templateText(text);
      out += '${' + expr(expression, line) + '}';
      text = '';
      i = end + 1;
    } else if (c === '"') {
      out += templateText(text) + '`';
      return { text: out, end: i + 1 };
    } else {
      text += c;
      i++;
    }
  }

  fail(line, 'a string is missing its closing quote');
}

// Translate one Nile expression into a JavaScript expression.
function expr(src, line) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"') {
      const interpolated = interpolateString(src, i, line);
      out += interpolated.text;
      i = interpolated.end;
    } else if (c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) { if (src[j] === '\\') j++; j++; }
      if (j >= src.length) fail(line, 'a string is missing its closing quote');
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /\w/.test(src[j])) j++;
      const word = src.slice(i, j);
      out += Object.prototype.hasOwnProperty.call(WORDS, word) ? WORDS[word] : word;
      i = j;
    } else if (src.startsWith('==', i)) { out += '==='; i += 2; }
    else if (src.startsWith('!=', i)) { out += '!=='; i += 2; }
    else { out += c; i++; }
  }
  return out;
}

function compile(source) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const indents = [0];
  const scopes = [new Set()];
  const kinds = ['top'];
  let pending = null;
  let closedKind = null;

  const top = () => indents[indents.length - 1];
  const pad = () => '  '.repeat(indents.length - 1);
  const isDeclared = (name) => scopes.some((s) => s.has(name));
  const open = (kind, scope) => { pending = { kind, scope }; };
  const enclosingFn = () => {
    for (let i = kinds.length - 1; i >= 0; i--) {
      if (kinds[i] === 'fn' || kinds[i] === 'asyncfn') return kinds[i];
    }
    return 'top';
  };

  // Join lines that sit inside an open ( [ or { into one logical line.
  const logical = [];
  let current = null;
  lines.forEach((rawLine, index) => {
    const code = stripComment(rawLine).replace(/\s+$/, '');
    if (current) current.code += ' ' + code.trim();
    else if (code.trim()) current = { n: index + 1, code };
    else return;
    if (bracketDepth(current.code) <= 0) { logical.push(current); current = null; }
  });
  if (current) fail(current.n, 'a bracket is opened but never closed');

  logical.forEach(({ n, code }) => {
    if (/^\s*\t/.test(code)) fail(n, 'use spaces for indentation, not tabs');

    const indent = code.match(/^ */)[0].length;
    const text = code.trim();
    const isElse = /^(else|elif)\b/.test(text);
    let joinElse = false;

    if (pending) {
      if (indent <= top()) fail(n, 'expected an indented block');
      indents.push(indent);
      scopes.push(pending.scope || scopes[scopes.length - 1]);
      kinds.push(pending.kind);
      pending = null;
    } else {
      if (indent > top()) fail(n, 'unexpected indentation');
      while (indent < top()) {
        indents.pop();
        scopes.pop();
        closedKind = kinds.pop();
        if (isElse && indent >= top()) joinElse = true;
        else out.push(pad() + '}');
      }
      if (indent !== top()) fail(n, 'indentation does not match any outer block');
    }

    const p = pad();
    const opens = text.endsWith(':');
    const head = opens ? text.slice(0, -1).trim() : text;
    let m;

    const noStrings = head.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
    if (/(^|[^\w.])await\b/.test(noStrings) && enclosingFn() === 'fn') {
      fail(n, "'await' can only be used inside an 'async fn' or at the top level of the file");
    }

    if (isElse) {
      if (!joinElse || closedKind !== 'if') fail(n, 'else/elif without a matching if');
      if (!opens) fail(n, "expected ':' at the end of the line");
      if (head === 'else') out.push(`${p}} else {`);
      else if ((m = head.match(/^elif\s+(.+)$/))) out.push(`${p}} else if (${expr(m[1], n)}) {`);
      else fail(n, `I don't understand: ${text}`);
      open('if', null);
    } else if (opens) {
      if ((m = head.match(/^(async\s+)?fn\s+([A-Za-z_]\w*)\s*\((.*)\)$/))) {
        const isAsync = Boolean(m[1]);
        const params = m[3].split(',').map((s) => s.trim()).filter(Boolean);
        scopes[scopes.length - 1].add(m[2]);
        out.push(`${p}${isAsync ? 'async ' : ''}function ${m[2]}(${params.join(', ')}) {`);
        open(isAsync ? 'asyncfn' : 'fn', new Set(params));
      } else if ((m = head.match(/^if\s+(.+)$/))) {
        out.push(`${p}if (${expr(m[1], n)}) {`);
        open('if', null);
      } else if ((m = head.match(/^while\s+(.+)$/))) {
        out.push(`${p}while (${expr(m[1], n)}) {`);
        open('loop', null);
      } else if ((m = head.match(/^for\s+([A-Za-z_]\w*)\s+in\s+(.+?)\.\.(.+)$/))) {
        scopes[scopes.length - 1].add(m[1]);
        out.push(`${p}for (var ${m[1]} = ${expr(m[2], n)}; ${m[1]} <= ${expr(m[3], n)}; ${m[1]}++) {`);
        open('loop', null);
      } else if ((m = head.match(/^for\s+([A-Za-z_]\w*)\s+in\s+(.+)$/))) {
        scopes[scopes.length - 1].add(m[1]);
        out.push(`${p}for (var ${m[1]} of ${expr(m[2], n)}) {`);
        open('loop', null);
      } else {
        fail(n, `I don't understand this block: ${text}`);
      }
    } else if (head === 'break' || head === 'continue') {
      out.push(`${p}${head};`);
    } else if ((m = head.match(/^return(?:\s+(.+))?$/))) {
      out.push(`${p}return${m[1] ? ' ' + expr(m[1], n) : ''};`);
    } else if ((m = head.match(/^([A-Za-z_]\w*)\s*(=(?!=)|\+=|-=|\*=|\/=)\s*(.+)$/))) {
      const [, name, op, value] = m;
      if (op === '=' && !isDeclared(name)) {
        scopes[scopes.length - 1].add(name);
        out.push(`${p}var ${name} = ${expr(value, n)};`);
      } else {
        out.push(`${p}${name} ${op} ${expr(value, n)};`);
      }
    } else {
      if (/^(if|while|for|fn|elif|else)\b/.test(head)) fail(n, "expected ':' at the end of the line");
      out.push(`${p}${expr(head, n)};`);
    }
  });

  if (pending) fail(lines.length, 'expected an indented block at the end of the file');
  while (indents.length > 1) {
    indents.pop();
    scopes.pop();
    kinds.pop();
    out.push(pad() + '}');
  }

  // The whole program runs inside an async function so `await` works at the top level.
  const body = out.map((l) => '  ' + l).join('\n');
  return PRELUDE
    + 'async function __main() {\n' + body + '\n}\n'
    + 'var __nile = __main().catch(function (e) {\n'
    + "  var why = e && e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '';\n"
    + "  console.error('Nile error: ' + (e && e.message ? e.message : e) + why);\n"
    + '  process.exitCode = 1;\n'
    + '});\n';
}

module.exports = { compile };
