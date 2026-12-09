'use strict';

const { parse } = require('./parser');
const { generate, PRELUDE } = require('./codegen');
const { NileDiagnostic, diagnostic, formatDiagnostic } = require('./errors');

function bracketDepth(src) {
  const stack = [];
  let quote = null;
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if ('([{'.includes(c)) stack.push(c);
    else if (')]}'.includes(c) && stack.length && stack[stack.length - 1] === pairs[c]) stack.pop();
  }
  return stack.length;
}

function tipFor(detail) {
  if (/indentation/i.test(detail)) return 'use exactly 4 spaces for each indentation level';
  if (/tabs/i.test(detail)) return 'replace the tab with 4 spaces';
  if (/closing quote/i.test(detail)) return 'add the matching quote at the end of the string';
  if (/interpolation brace/i.test(detail)) return 'add } to close the interpolation';
  if (/bracket is opened/i.test(detail)) return 'add the missing closing bracket';
  if (/await/i.test(detail)) return "move 'await' into an 'async fn' or remove it";
  if (/expected ':' (after|at)/i.test(detail) || /end of the line/i.test(detail)) return "add ':' at the end of the line";
  if (/indented block/i.test(detail)) return 'add a 4-space-indented block below this line';
  if (/else\/elif without/i.test(detail)) return 'put else or elif directly after an if block';
  return 'check the spelling and punctuation near this line';
}

function findBracketColumn(source) {
  const stack = [];
  let quote = null;
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if ('([{'.includes(c)) {
      stack.push({ c, i });
    } else if (')]}'.includes(c)) {
      if (stack.length && stack[stack.length - 1].c === pairs[c]) stack.pop();
    }
  }
  if (!stack.length) return { line: 1, column: 1 };
  const index = stack[stack.length - 1].i;
  const before = source.slice(0, index).replace(/\r\n?/g, '\n');
  const line = before.split('\n').length;
  const lineStart = before.lastIndexOf('\n') + 1;
  return { line, column: index - lineStart + 1 };
}

function formatCompileError(error, source) {
  if (error instanceof NileDiagnostic) {
    const first = error.message.split('\n')[0];
    const m = first.match(/^Line (\d+), column (\d+):\s*(.*)$/);
    if (m) {
      const tip = error.tip || tipFor(m[3]);
      return formatDiagnostic(Number(m[1]), Number(m[2]), m[3], source, tip);
    }
  }
  const message = error && error.message ? error.message : String(error);
  const m = message.match(/^Line (\d+)(?:,\s*column\s*(\d+))?:\s*(.*)$/);
  if (m) {
    const line = Number(m[1]);
    const column = m[2] ? Number(m[2]) : 1;
    return formatDiagnostic(line, column, m[3], source, tipFor(m[3]));
  }
  return formatDiagnostic(1, 1, message, source, 'check the line and syntax');
}

function compile(source) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  if (bracketDepth(source) !== 0) {
    const where = findBracketColumn(source);
    throw new NileDiagnostic(
      where.line,
      where.column,
      'a bracket is opened but never closed',
      source,
      'add the missing closing bracket',
    );
  }

  try {
    const ast = parse(source);
    const body = generate(ast, source);
    return PRELUDE
      + 'async function __main() {\n' + body + '\n}\n'
      + 'var __nile = __main().then(function () {\n'
      + '  __nile_report_unobserved_tasks();\n'
      + '}).catch(function (e) {\n'
      + '  __nile_report_unobserved_tasks();\n'
      + "  var why = e && e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '';\n"
      + "  console.error('Nile error: ' + (e && e.message ? e.message : e) + why);\n"
      + '  process.exitCode = 1;\n'
      + '});\n';
  } catch (error) {
    throw new Error(formatCompileError(error, source));
  }
}

function compileFile(filePath) {
  return require('./modules').compileFile(filePath);
}

module.exports = { compile, compileFile, formatCompileError };
