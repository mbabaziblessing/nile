'use strict';
// Nile compiler v0.1: turns Nile source into JavaScript.

const WORDS = {
  and: '&&', or: '||', not: '!',
  true: 'true', false: 'false', none: 'null',
  print: 'console.log',
};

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

// Translate one Nile expression into a JavaScript expression.
function expr(src, line) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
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

  lines.forEach((rawLine, index) => {
    const n = index + 1;
    const code = stripComment(rawLine).replace(/\s+$/, '');
    if (!code.trim()) return;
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

    if (isElse) {
      if (!joinElse || closedKind !== 'if') fail(n, 'else/elif without a matching if');
      if (!opens) fail(n, "expected ':' at the end of the line");
      if (head === 'else') out.push(`${p}} else {`);
      else if ((m = head.match(/^elif\s+(.+)$/))) out.push(`${p}} else if (${expr(m[1], n)}) {`);
      else fail(n, `I don't understand: ${text}`);
      open('if', null);
    } else if (opens) {
      if ((m = head.match(/^fn\s+([A-Za-z_]\w*)\s*\((.*)\)$/))) {
        const params = m[2].split(',').map((s) => s.trim()).filter(Boolean);
        scopes[scopes.length - 1].add(m[1]);
        out.push(`${p}function ${m[1]}(${params.join(', ')}) {`);
        open('fn', new Set(params));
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
  return out.join('\n') + '\n';
}

module.exports = { compile };
