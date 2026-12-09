'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { compile } = require('../src/compiler');
const { parse } = require('../src/parser');

function run(source) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  new Function('console', 'require', compile(source))(fakeConsole, require);
  return output;
}

test('parses parameter, return, async, method, and generic function annotations', () => {
  const ast = parse(
    'fn add(a: number, b: number) -> number:\n'
      + '    return a + b\n'
      + 'async fn load(id: string?) -> Result[number, string]:\n'
      + '    return id\n'
      + 'fn first[T](items: list[T]) -> T:\n'
      + '    return items[0]\n'
      + 'class Calculator:\n'
      + '    fn add(self, a: number, b: number) -> number:\n'
      + '        return a + b\n'
      + '    async fn identity(self, value: string) -> string:\n'
      + '        return value',
  );
  assert.deepStrictEqual(ast.body[0].params, ['a', 'b']);
  assert.deepStrictEqual(ast.body[0].paramTypes.map((type) => type.name), ['number', 'number']);
  assert.strictEqual(ast.body[0].returnType.name, 'number');
  assert.strictEqual(ast.body[1].async, true);
  assert.strictEqual(ast.body[1].paramTypes[0].type, 'UnionType');
  assert.deepStrictEqual(ast.body[1].returnType.arguments.map((type) => type.name), ['number', 'string']);
  assert.deepStrictEqual(ast.body[2].typeParameters.map((type) => type.name), ['T']);
  assert.strictEqual(ast.body[2].paramTypes[0].arguments[0].name, 'T');
  assert.strictEqual(ast.body[2].returnType.name, 'T');
  assert.strictEqual(ast.body[3].methods[0].paramTypes[0], null);
  assert.strictEqual(ast.body[3].methods[0].returnType.name, 'number');
  assert.strictEqual(ast.body[3].methods[1].async, true);
});

test('parses unions, optional types, object shapes, function types, grouping and class names', () => {
  const ast = parse(
    'class Box:\n'
      + '    fn value(self) -> number:\n'
      + '        return 1\n'
      + 'enum Shape:\n'
      + '    Circle(radius: number)\n'
      + 'fn inspect(data: {name: string, active: bool}, cb: fn(number, string) -> bool, '
      + 'shape: Shape, box: Box, value: (number | string)?) -> any:\n'
      + '    return none',
  );
  const declaration = ast.body[2];
  assert.strictEqual(declaration.paramTypes[0].type, 'ObjectType');
  assert.deepStrictEqual(declaration.paramTypes[0].properties.map((field) => field.type.name), ['string', 'bool']);
  assert.strictEqual(declaration.paramTypes[1].type, 'FunctionType');
  assert.deepStrictEqual(declaration.paramTypes[1].parameters.map((type) => type.name), ['number', 'string']);
  assert.strictEqual(declaration.paramTypes[1].returnType.name, 'bool');
  assert.strictEqual(declaration.paramTypes[2].name, 'Shape');
  assert.strictEqual(declaration.paramTypes[3].name, 'Box');
  assert.strictEqual(declaration.paramTypes[4].type, 'UnionType');
  assert.strictEqual(declaration.paramTypes[4].members[0].type, 'GroupType');
  assert.strictEqual(declaration.returnType.name, 'any');
  assert.strictEqual(ast.body[1].variants[0].fields[0].annotation.name, 'number');
});

test('parses annotated variables, type aliases and full types in records and enum variants', () => {
  const ast = parse(
    'count: number = 0\n'
      + 'type UserId = number | string\n'
      + 'type User:\n'
      + '    ids: list[UserId?]\n'
      + '    profile: {name: string, age: number}\n'
      + 'enum Reply:\n'
      + '    Success(value: map[string, number | none])\n'
      + '    Empty',
  );
  assert.strictEqual(ast.body[0].annotation.name, 'number');
  assert.strictEqual(ast.body[1].type, 'TypeAliasDeclaration');
  assert.strictEqual(ast.body[1].value.type, 'UnionType');
  assert.strictEqual(ast.body[2].fields[0].annotation.arguments[0].type, 'UnionType');
  assert.strictEqual(ast.body[2].fields[1].annotation.type, 'ObjectType');
  assert.strictEqual(ast.body[3].variants[0].fields[0].annotation.type, 'GenericType');
  assert.strictEqual(ast.body[3].variants[0].fields[0].annotation.arguments[0].type, 'NamedType');
  assert.strictEqual(ast.body[3].variants[0].fields[0].annotation.arguments[1].type, 'UnionType');
});

test('type aliases are distinguished from record declarations by equals', () => {
  const ast = parse('type UserId = number\ntype User:\n    id: UserId');
  assert.strictEqual(ast.body[0].type, 'TypeAliasDeclaration');
  assert.strictEqual(ast.body[1].type, 'TypeDeclaration');
});

test('annotations and type aliases erase to the same JavaScript and runtime output', () => {
  const typed = 'type NumberOrText = number | string\n'
    + 'fn add(a: number, b: number) -> number:\n'
    + '    return a + b\n'
    + 'count: number = 0\n'
    + 'count = add(count, 2)\n'
    + 'print(count)';
  const untyped = 'fn add(a, b):\n'
    + '    return a + b\n'
    + 'count = 0\n'
    + 'count = add(count, 2)\n'
    + 'print(count)';
  assert.strictEqual(compile(typed).replace(/\s+/g, ''), compile(untyped).replace(/\s+/g, ''));
  assert.deepStrictEqual(run(typed), run(untyped));
  assert.deepStrictEqual(run(typed), ['2']);
});

test('malformed types use source carets, line numbers and helpful tips', () => {
  assert.throws(
    () => compile('fn f(value: ): \n    return value'),
    (error) => /Line 1, column \d+: expected a type expression/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: add a type name/.test(error.message),
  );
  assert.throws(
    () => compile('fn f(value: list[number):\n    return value'),
    (error) => /Line 1, column \d+: a bracket is opened but never closed/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: add the missing closing bracket/.test(error.message),
  );
  assert.throws(
    () => compile('type Missing ='),
    (error) => /Line 1, column \d+: expected a type expression/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: add a type name/.test(error.message),
  );
  assert.throws(
    () => compile('fn f(value: number | ): \n    return value'),
    (error) => /expected a type expression/.test(error.message) && /\^/.test(error.message) && /Tip:/.test(error.message),
  );
});

test('class method self must remain unannotated', () => {
  assert.throws(
    () => parse('class Box:\n    fn value(self: Box):\n        return 1'),
    /self parameter must not have a type annotation/,
  );
});
