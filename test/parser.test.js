'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parse } = require('../src/parser');

test('parses assignments and assignment operators', () => {
  const ast = parse('x = 1\nx += 2\nx -= 3\nx *= 4\nx /= 5');
  assert.deepStrictEqual(ast.body.map((node) => [node.type, node.name, node.operator]), [
    ['Assignment', 'x', '='],
    ['Assignment', 'x', '+='],
    ['Assignment', 'x', '-='],
    ['Assignment', 'x', '*='],
    ['Assignment', 'x', '/='],
  ]);
});

test('operator precedence follows not, and, or, comparison, arithmetic rules', () => {
  const ast = parse('x = not 1 + 2 * 3 == 7 and 4 or false');
  const value = ast.body[0].value;
  assert.strictEqual(value.type, 'BinaryExpression');
  assert.strictEqual(value.operator, 'or');
  assert.strictEqual(value.left.operator, 'and');
  assert.strictEqual(value.left.left.operator, 'not');
  assert.strictEqual(value.left.left.argument.operator, '==');
  assert.strictEqual(value.left.left.argument.left.operator, '+');
  assert.strictEqual(value.left.left.argument.left.right.operator, '*');
  assert.strictEqual(value.right.value, false);
});

test('in and not in share comparison precedence', () => {
  const ast = parse('a = "x" in name and 3 not in items or not "id" in user');
  const value = ast.body[0].value;
  assert.strictEqual(value.operator, 'or');
  assert.strictEqual(value.left.operator, 'and');
  assert.strictEqual(value.left.left.operator, 'in');
  assert.strictEqual(value.left.right.operator, 'not in');
  assert.strictEqual(value.right.operator, 'not');
  assert.strictEqual(value.right.argument.operator, 'in');
});

test('parses unary minus, modulo, comparisons and ranges', () => {
  const ast = parse('a = -5 + 10 % 3\nb = 1 < 2 and 3 >= 3\nfor i in 1..3:\n    print(i)');
  assert.strictEqual(ast.body[0].value.right.operator, '%');
  assert.strictEqual(ast.body[0].value.left.operator, '-');
  assert.strictEqual(ast.body[1].value.operator, 'and');
  assert.strictEqual(ast.body[2].inclusive, true);
  assert.strictEqual(ast.body[2].iterable.operator, '..');
});

test('parses fn and async fn declarations', () => {
  const ast = parse('fn add(a, b):\n    return a + b\nasync fn load(url):\n    r = await get(url)\n    return r');
  assert.strictEqual(ast.body[0].type, 'FunctionDeclaration');
  assert.deepStrictEqual(ast.body[0].params, ['a', 'b']);
  assert.strictEqual(ast.body[0].async, false);
  assert.strictEqual(ast.body[1].type, 'FunctionDeclaration');
  assert.strictEqual(ast.body[1].async, true);
  assert.strictEqual(ast.body[1].body[0].value.type, 'AwaitExpression');
});

test('parses if, elif and else blocks', () => {
  const ast = parse('if a:\n    return 1\nelif b:\n    return 2\nelse:\n    return 3');
  assert.strictEqual(ast.body[0].type, 'IfStatement');
  assert.strictEqual(ast.body[0].elifs.length, 1);
  assert.strictEqual(ast.body[0].alternate[0].type, 'ReturnStatement');
});

test('parses while and for-in loops', () => {
  const ast = parse('while x:\n    x -= 1\nfor item in items:\n    print(item)');
  assert.strictEqual(ast.body[0].type, 'WhileStatement');
  assert.strictEqual(ast.body[1].type, 'ForStatement');
  assert.strictEqual(ast.body[1].inclusive, false);
  assert.strictEqual(ast.body[1].iterable.name, 'items');
});

test('parses return, break and continue', () => {
  const ast = parse('while true:\n    break\n    continue\nreturn 42');
  assert.strictEqual(ast.body[0].body[0].type, 'BreakStatement');
  assert.strictEqual(ast.body[0].body[1].type, 'ContinueStatement');
  assert.strictEqual(ast.body[1].argument.value, 42);
});

test('parses calls, indexing, member access and await', () => {
  const ast = parse('name = users[0].name\nr = await get(url)\nprint(name, r.status)');
  assert.strictEqual(ast.body[0].value.type, 'MemberExpression');
  assert.strictEqual(ast.body[0].value.computed, false);
  assert.strictEqual(ast.body[0].value.object.computed, true);
  assert.strictEqual(ast.body[1].value.type, 'AwaitExpression');
  assert.strictEqual(ast.body[2].expression.type, 'CallExpression');
  assert.strictEqual(ast.body[2].expression.arguments.length, 2);
});

test('parses lists and object literals', () => {
  const ast = parse('xs = [\n  1,\n  2,\n  3\n]\nperson = {name: "Ann", age: 30}');
  assert.strictEqual(ast.body[0].value.type, 'ListExpression');
  assert.strictEqual(ast.body[0].value.elements.length, 3);
  assert.strictEqual(ast.body[1].value.type, 'ObjectExpression');
  assert.strictEqual(ast.body[1].value.properties.length, 2);
});

test('parses interpolated strings and nested index expressions', () => {
  const ast = parse('s = "Hello {name}, age {age + 1}"\nt = "Name: {person["name"]}"');
  assert.strictEqual(ast.body[0].value.type, 'InterpolatedString');
  assert.strictEqual(ast.body[0].value.parts.length, 4);
  assert.strictEqual(ast.body[0].value.parts[1].type, 'Expression');
  assert.strictEqual(ast.body[1].value.parts[1].expression.object.name, 'person');
});

test('parses single-quoted strings as plain literals', () => {
  const ast = parse("s = 'Hello {name}'");
  assert.strictEqual(ast.body[0].value.type, 'Literal');
  assert.strictEqual(ast.body[0].value.value, 'Hello {name}');
});

test('missing colon reports line and column', () => {
  assert.throws(
    () => parse('if x\n    print(x)'),
    /Line 1, column 5: expected ':' after the if condition/,
  );
});

test('missing indented block reports line and column', () => {
  assert.throws(
    () => parse('fn f():\nprint(1)'),
    /Line 2, column 1: expected an indented block/,
  );
});

test('unclosed call reports line and column', () => {
  assert.throws(
    () => parse('print(1'),
    /Line 1, column 1: expected '\)' after function arguments/,
  );
});

test('unexpected expression reports line and column', () => {
  assert.throws(
    () => parse('x = )'),
    /Line 1, column 5: unexpected token '\)'/,
  );
});
