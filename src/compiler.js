'use strict';

const { parse } = require('./parser');
const { generate, PRELUDE } = require('./codegen');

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

function legacyError(error) {
  let message = error && error.message ? error.message : String(error);
  const m = message.match(/^Line (\d+)(?:,\s*column\s*\d+)?:\s*(.*)$/);
  if (!m) return message;
  const line = m[1];
  const detail = m[2];
  if (/string interpolation brace is not closed/i.test(detail)) {
    return `Line ${line}: a string interpolation brace is not closed; add }`;
  }
  if (/string is missing its closing quote/i.test(detail)) {
    return `Line ${line}: a string is missing its closing quote`;
  }
  if (/expected ':' after/i.test(detail)) {
    return `Line ${line}: expected ':' at the end of the line`;
  }
  return message;
}

function compile(source) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('\t')) throw new Error(`Line ${i + 1}: use spaces for indentation, not tabs`);
  }
  if (bracketDepth(source) !== 0) throw new Error(`Line ${lines.length}: a bracket is opened but never closed`);

  try {
    const ast = parse(source);
    const body = generate(ast, source);
    return PRELUDE
      + 'async function __main() {\n' + body + '\n}\n'
      + 'var __nile = __main().catch(function (e) {\n'
      + "  var why = e && e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '';\n"
      + "  console.error('Nile error: ' + (e && e.message ? e.message : e) + why);\n"
      + '  process.exitCode = 1;\n'
      + '});\n';
  } catch (error) {
    throw new Error(legacyError(error));
  }
}

module.exports = { compile };
