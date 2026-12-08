'use strict';

const { diagnostic } = require('./errors');

const KEYWORDS = new Set([
  'fn', 'async', 'class', 'new', 'if', 'elif', 'else', 'while', 'for', 'in',
  'return', 'break', 'continue', 'and', 'or', 'not',
  'true', 'false', 'none',
]);

function error(line, column, message) {
  let tip = 'check the spelling and punctuation on this line';
  if (/indentation/i.test(message)) tip = 'use exactly 4 spaces for each indentation level';
  if (/tabs/i.test(message)) tip = 'replace the tab with 4 spaces';
  if (/closing quote/i.test(message)) tip = 'add the matching quote at the end of the string';
  if (/interpolation brace/i.test(message)) tip = 'add } to close the interpolation';
  throw diagnostic(line, column, message, '', tip);
}

function isIdentifierStart(c) {
  return Boolean(c && /[A-Za-z_]/.test(c));
}

function isIdentifierPart(c) {
  return Boolean(c && /[A-Za-z0-9_]/.test(c));
}

function lex(source) {
  if (typeof source !== 'string') throw new TypeError('lexer source must be a string');

  const text = source.replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const tokens = [];
  const indentStack = [0];
  let bracketDepth = 0;

  function emit(type, value, line, column) {
    tokens.push({ type, value, line, column });
  }

  function stripComment(line) {
    let quote = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '#') {
        return line.slice(0, i);
      }
    }
    return line;
  }

  function findInterpolationEnd(line, start) {
    let depth = 1;
    let quote = null;
    for (let i = start; i < line.length; i++) {
      const c = line[i];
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
    return -1;
  }

  function lexFragment(fragment, line, startColumn) {
    let i = 0;
    while (i < fragment.length) {
      const c = fragment[i];
      if (/\s/.test(c)) {
        i++;
        continue;
      }
      const column = startColumn + i;

      if (isIdentifierStart(c)) {
        const start = i++;
        while (i < fragment.length && isIdentifierPart(fragment[i])) i++;
        const value = fragment.slice(start, i);
        emit(KEYWORDS.has(value) ? 'KEYWORD' : 'IDENTIFIER', value, line, column);
        continue;
      }

      if (/[0-9]/.test(c)) {
        const start = i++;
        let dots = 0;
        while (i < fragment.length && /[0-9.]/.test(fragment[i]) && dots < 2) {
          if (fragment[i] === '.') dots++;
          i++;
        }
        const value = fragment.slice(start, i).replace(/\.$/, '');
        emit('NUMBER', value, line, column);
        continue;
      }

      if (c === '"' || c === "'") {
        lexString(fragment, i, line, startColumn);
        i = lexString._end;
        continue;
      }

      const two = fragment.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '..', '->', '||', '&&'].includes(two)) {
        emit('OPERATOR', two, line, column);
        i += 2;
        continue;
      }
      if ('+-*/%=<>!|?'.includes(c)) {
        emit('OPERATOR', c, line, column);
        i++;
        continue;
      }
      if (c === '(') emit('LPAREN', c, line, column);
      else if (c === ')') emit('RPAREN', c, line, column);
      else if (c === '[') emit('LBRACKET', c, line, column);
      else if (c === ']') emit('RBRACKET', c, line, column);
      else if (c === '{') emit('LBRACE', c, line, column);
      else if (c === '}') emit('RBRACE', c, line, column);
      else if (c === ':') emit('COLON', c, line, column);
      else if (c === ',') emit('COMMA', c, line, column);
      else if (c === '.') emit('DOT', c, line, column);
      else error(line, column, `unexpected character ${JSON.stringify(c)}`);
      i++;
    }
  }

  function lexString(fragment, start, line, fragmentStartColumn) {
    const quote = fragment[start];
    const quoteColumn = fragmentStartColumn + start;
    let i = start + 1;

    if (quote === "'") {
      let value = '';
      while (i < fragment.length && fragment[i] !== "'") {
        if (fragment[i] === '\\') {
          if (i + 1 >= fragment.length) error(line, fragmentStartColumn + i, 'a string is missing its closing quote');
          const escapes = { n: '\n', r: '\r', t: '\t', '\\': '\\', "'": "'" };
          const escaped = fragment[i + 1];
          value += Object.prototype.hasOwnProperty.call(escapes, escaped) ? escapes[escaped] : '\\' + escaped;
          i += 2;
        } else {
          value += fragment[i++];
        }
      }
      if (i >= fragment.length) error(line, quoteColumn, 'a string is missing its closing quote');
      emit('STRING', value, line, quoteColumn);
      lexString._end = i + 1;
      return;
    }

    let text = '';
    let emitted = false;
    while (i < fragment.length) {
      const c = fragment[i];
      if (c === '\\') {
        if (i + 1 >= fragment.length) error(line, fragmentStartColumn + i, 'a string is missing its closing quote');
        const escaped = fragment[i + 1];
        const escapes = { n: '\n', r: '\r', t: '\t', '\\': '\\', '"': '"', '`': '`', '$': '$' };
        text += Object.prototype.hasOwnProperty.call(escapes, escaped) ? escapes[escaped] : '\\' + escaped;
        i += 2;
      } else if (fragment.startsWith('{{', i)) {
        text += '{';
        i += 2;
      } else if (fragment.startsWith('}}', i)) {
        text += '}';
        i += 2;
      } else if (fragment.startsWith('${', i)) {
        text += '${';
        i += 2;
      } else if (c === '{') {
        if (text.length > 0) {
          emit('STRING', text, line, fragmentStartColumn + start + 1);
          text = '';
          emitted = true;
        }
        emit('INTERPOLATION_START', '{', line, fragmentStartColumn + i);
        const end = findInterpolationEnd(fragment, i + 1);
        if (end < 0) error(line, fragmentStartColumn + i + 1, 'a string interpolation brace is not closed; add }');
        const expression = fragment.slice(i + 1, end);
        if (!expression.trim()) error(line, fragmentStartColumn + i + 1, 'a string interpolation expression cannot be empty');
        lexFragment(expression, line, fragmentStartColumn + i + 1);
        emit('INTERPOLATION_END', '}', line, fragmentStartColumn + end);
        i = end + 1;
      } else if (c === '"') {
        if (text.length > 0 || !emitted) {
          emit('STRING', text, line, fragmentStartColumn + start + 1);
        }
        lexString._end = i + 1;
        return;
      } else {
        text += c;
        i++;
      }
    }
    error(line, quoteColumn, 'a string is missing its closing quote');
  }

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const lineNumber = lineIndex + 1;
    let raw = lines[lineIndex];
    if (raw.includes('\t')) {
      const column = raw.indexOf('\t') + 1;
      error(lineNumber, column, 'use spaces for indentation, not tabs');
    }

    const code = stripComment(raw).replace(/\s+$/, '');
    if (!code.trim()) continue;

    const indentMatch = code.match(/^ */);
    const indent = indentMatch ? indentMatch[0].length : 0;
    const content = code.trimStart();

    if (bracketDepth === 0) {
      if (indent > indentStack[indentStack.length - 1]) {
        if (indent - indentStack[indentStack.length - 1] !== 4) {
          error(lineNumber, indent + 1, 'indentation must increase by exactly 4 spaces');
        }
        indentStack.push(indent);
        emit('INDENT', '    '.repeat(indentStack.length - 2), lineNumber, indent + 1);
      } else {
        while (indent < indentStack[indentStack.length - 1]) {
          indentStack.pop();
          emit('DEDENT', '', lineNumber, indent + 1);
        }
        if (indent !== indentStack[indentStack.length - 1]) {
          error(lineNumber, indent + 1, 'indentation does not match an outer block');
        }
      }
    }

    let i = indent;
    while (i < code.length) {
      const c = code[i];
      const column = i + 1;

      if (/\s/.test(c)) {
        i++;
        continue;
      }

      if (isIdentifierStart(c)) {
        const start = i++;
        while (i < code.length && isIdentifierPart(code[i])) i++;
        const value = code.slice(start, i);
        emit(KEYWORDS.has(value) ? 'KEYWORD' : 'IDENTIFIER', value, lineNumber, start + 1);
        continue;
      }

      if (/[0-9]/.test(c)) {
        const start = i++;
        let hasDot = false;
        while (i < code.length && /[0-9.]/.test(code[i])) {
          if (code[i] === '.' && i + 1 < code.length && code[i + 1] === '.') break;
          if (code[i] === '.') {
            if (hasDot) break;
            hasDot = true;
          }
          i++;
        }
        const value = code.slice(start, i);
        emit('NUMBER', value, lineNumber, start + 1);
        continue;
      }

      if (c === '"' || c === "'") {
        lexString(code, i, lineNumber, 0);
        i = lexString._end;
        continue;
      }

      const two = code.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '..', '->', '||', '&&'].includes(two)) {
        emit('OPERATOR', two, lineNumber, column);
        i += 2;
        continue;
      }
      if ('+-*/%=<>!|?'.includes(c)) {
        emit('OPERATOR', c, lineNumber, column);
        i++;
        continue;
      }

      if (c === '(') { emit('LPAREN', c, lineNumber, column); bracketDepth++; }
      else if (c === ')') { emit('RPAREN', c, lineNumber, column); bracketDepth = Math.max(0, bracketDepth - 1); }
      else if (c === '[') { emit('LBRACKET', c, lineNumber, column); bracketDepth++; }
      else if (c === ']') { emit('RBRACKET', c, lineNumber, column); bracketDepth = Math.max(0, bracketDepth - 1); }
      else if (c === '{') { emit('LBRACE', c, lineNumber, column); bracketDepth++; }
      else if (c === '}') { emit('RBRACE', c, lineNumber, column); bracketDepth = Math.max(0, bracketDepth - 1); }
      else if (c === ':') emit('COLON', c, lineNumber, column);
      else if (c === ',') emit('COMMA', c, lineNumber, column);
      else if (c === '.') emit('DOT', c, lineNumber, column);
      else error(lineNumber, column, `unexpected character ${JSON.stringify(c)}`);
      i++;
    }

    if (bracketDepth === 0) emit('NEWLINE', '\n', lineNumber, code.length + 1);
  }

  while (indentStack.length > 1) {
    indentStack.pop();
    emit('DEDENT', '', lines.length || 1, 1);
  }
  emit('EOF', '', (lines.length || 1), 1);
  return tokens;
}

function tokenize(source) {
  return lex(source);
}

module.exports = { lex, tokenize, KEYWORDS };
