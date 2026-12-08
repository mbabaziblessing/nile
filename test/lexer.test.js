'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { lex, tokenize, KEYWORDS } = require('../src/lexer');

function types(source) {
  return lex(source).map((token) => token.type);
}

test('exports both lex and tokenize', () => {
  assert.strictEqual(typeof lex, 'function');
  assert.strictEqual(typeof tokenize, 'function');
  assert.deepStrictEqual(tokenize('x = 1'), lex('x = 1'));
  assert.ok(KEYWORDS.has('fn'));
});

test('tokenizes identifiers, keywords, numbers and operators', () => {
  const tokens = lex('name = 12\nif name != 0:\n    return name');
  assert.strictEqual(tokens.find((token) => token.type === 'KEYWORD' && token.value === 'if').line, 2);
  assert.deepStrictEqual(
    tokens.filter((token) => token.type === 'NUMBER').map((token) => token.value),
    ['12', '0'],
  );
  assert.ok(tokens.some((token) => token.type === 'OPERATOR' && token.value === '!='));
  assert.ok(tokens.some((token) => token.type === 'COLON'));
});

test('emits NEWLINE and EOF tokens with locations', () => {
  const tokens = lex('x = 1');
  assert.deepStrictEqual(tokens.map((token) => token.type), [
    'IDENTIFIER', 'OPERATOR', 'NUMBER', 'NEWLINE', 'EOF',
  ]);
  for (const token of tokens) {
    assert.strictEqual(typeof token.line, 'number');
    assert.strictEqual(typeof token.column, 'number');
  }
  assert.strictEqual(tokens[0].line, 1);
  assert.strictEqual(tokens[0].column, 1);
});

test('emits INDENT and DEDENT for 4-space blocks', () => {
  const tokens = lex('fn work():\n    if true:\n        print(1)\n    print(2)\nprint(3)');
  assert.strictEqual(tokens.filter((token) => token.type === 'INDENT').length, 2);
  assert.strictEqual(tokens.filter((token) => token.type === 'DEDENT').length, 2);
});

test('rejects non-4-space indentation', () => {
  assert.throws(
    () => lex('fn f():\n  print(1)'),
    /Line 2, column 3: indentation must increase by exactly 4 spaces/,
  );
});

test('rejects indentation that does not match an outer block', () => {
  assert.throws(
    () => lex('fn f():\n    print(1)\n   print(2)'),
    /Line 3, column 4: indentation does not match an outer block/,
  );
});

test('rejects tabs with line and column', () => {
  assert.throws(
    () => lex('fn f():\n\tprint(1)'),
    /Line 2, column 1: use spaces for indentation, not tabs/,
  );
});

test('ignores comments, including comments after code', () => {
  const tokens = lex('name = "Ann" # greeting\n# whole-line comment\nprint(name)');
  assert.strictEqual(tokens.some((token) => token.value === '#'), false);
  assert.strictEqual(tokens.some((token) => token.value === 'greeting'), false);
  assert.strictEqual(tokens.filter((token) => token.type === 'IDENTIFIER').length, 3);
});

test('tokenizes double and single quoted strings with quotes and escapes', () => {
  const tokens = lex('a = "He said \\"hi\\"" \nb = \'Nile rocks\'');
  const strings = tokens.filter((token) => token.type === 'STRING');
  assert.deepStrictEqual(strings.map((token) => token.value), ['He said "hi"', 'Nile rocks']);
});

test('tokenizes interpolated strings into text and expression parts', () => {
  const tokens = lex('print("Hello {name}, you are {age + 1}")');
  const interpolationStarts = tokens.filter((token) => token.type === 'INTERPOLATION_START');
  const interpolationEnds = tokens.filter((token) => token.type === 'INTERPOLATION_END');
  assert.strictEqual(interpolationStarts.length, 2);
  assert.strictEqual(interpolationEnds.length, 2);
  assert.deepStrictEqual(
    tokens.filter((token) => token.type === 'STRING').map((token) => token.value),
    ['Hello ', ', you are '],
  );
});

test('interpolation supports nested quotes', () => {
  const tokens = lex('print("Name: {person["name"]}, mark: {{done}}")');
  assert.ok(tokens.some((token) => token.type === 'IDENTIFIER' && token.value === 'person'));
  assert.ok(tokens.some((token) => token.type === 'STRING' && token.value === 'Name: '));
  assert.ok(tokens.some((token) => token.type === 'INTERPOLATION_START'));
  assert.strictEqual(tokens.filter((token) => token.type === 'LBRACE').length, 0);
  assert.ok(tokens.some((token) => token.type === 'STRING' && token.value === ', mark: {done}'));
});

test('literal braces and JavaScript dollar braces stay in string text', () => {
  const tokens = lex('print("{{name}} ${amount}")');
  assert.deepStrictEqual(
    tokens.filter((token) => token.type === 'STRING').map((token) => token.value),
    ['{name} ${amount}'],
  );
  assert.strictEqual(tokens.filter((token) => token.type === 'INTERPOLATION_START').length, 0);
});

test('reports unclosed interpolation braces with line and column', () => {
  assert.throws(
    () => lex('name = "Nile"\nprint("Hello {name")'),
    /Line 2, column 14: a string interpolation brace is not closed/,
  );
});

test('reports unterminated strings with line and column', () => {
  assert.throws(
    () => lex('name = "Nile'),
    /Line 1, column 7: a string is missing its closing quote/,
  );
});

test('does not emit NEWLINE or INDENT for lines inside open brackets', () => {
  const tokens = lex('xs = [\n  1,\n  2\n]\nprint(len(xs))');
  assert.deepStrictEqual(
    tokens.filter((token) => token.type === 'NUMBER').map((token) => token.value),
    ['1', '2'],
  );
  assert.strictEqual(tokens.filter((token) => token.type === 'NEWLINE').length, 2);
  assert.strictEqual(tokens.filter((token) => token.type === 'INDENT').length, 0);
});

test('handles CRLF and range operators', () => {
  const tokens = lex('for i in 1..3:\r\n    print(i)\r\n');
  assert.strictEqual(tokens.find((token) => token.type === 'OPERATOR' && token.value === '..').line, 1);
  assert.deepStrictEqual(
    tokens.filter((token) => token.type === 'NUMBER').map((token) => token.value),
    ['1', '3'],
  );
});

test('tokenizes function arrows, union pipes and optional markers as operators', () => {
  const tokens = lex('fn f(a: number, b: string) -> bool | none?');
  assert.ok(tokens.some((token) => token.type === 'OPERATOR' && token.value === '->'));
  assert.ok(tokens.some((token) => token.type === 'COMMA' && token.value === ','));
  assert.ok(tokens.some((token) => token.type === 'OPERATOR' && token.value === '|'));
  assert.ok(tokens.some((token) => token.type === 'OPERATOR' && token.value === '?'));
});
