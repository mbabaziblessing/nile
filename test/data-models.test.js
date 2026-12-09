'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { compile, compileFile } = require('../src/compiler');
const { parse } = require('../src/parser');
const { spawnSyncNoColor } = require('../test-support/child-process');

const cliPath = path.join(__dirname, '../src/cli.js');

function run(source) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  new Function('console', 'require', compile(source))(fakeConsole, require);
  return output;
}

async function runBundle(bundle) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  await new Function('console', 'require', bundle + '\nreturn __nile;')(fakeConsole, require);
  return output;
}

function makeProject(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nile-data-models-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, source);
  }
  return root;
}

function runCliError(t, source) {
  const root = makeProject(t, { 'main.nile': source });
  return spawnSyncNoColor(process.execPath, [cliPath, 'run', path.join(root, 'main.nile')], { encoding: 'utf8' });
}

test('parses contextual type, enum and match statements without reserving their names', () => {
  const ast = parse(
    'type User:\n    name: string\n'
      + 'enum Shape:\n    Circle(radius: number)\n    Empty\n'
      + 'match Shape.Empty:\n    Empty:\n        print("empty")\n'
      + 'type = "type"\nenum = "enum"\nmatch = "match"',
  );
  assert.strictEqual(ast.body[0].type, 'TypeDeclaration');
  assert.strictEqual(ast.body[0].fields[0].annotation.name, 'string');
  assert.strictEqual(ast.body[1].type, 'EnumDeclaration');
  assert.strictEqual(ast.body[2].type, 'MatchStatement');
  assert.strictEqual(ast.body[2].cases[0].pattern.type, 'VariantPattern');
  assert.deepStrictEqual(ast.body.slice(3).map((item) => item.name), ['type', 'enum', 'match']);
});

test('record values support optional defaults and render in print, str and interpolation', () => {
  assert.deepStrictEqual(run(
    'type User:\n'
      + '    name: string\n'
      + '    age: number = 18\n'
      + 'user = User("Ann")\n'
      + 'print(user, str(user), "record={user}")',
  ), [
    'User(name=Ann, age=18) User(name=Ann, age=18) record=User(name=Ann, age=18)',
  ]);
});

test('record annotations are ignored and positional fields are kept in declaration order', () => {
  assert.deepStrictEqual(run(
    'type Pair:\n'
      + '    first: number\n'
      + '    second\n'
      + 'pair = Pair("not checked", 2)\n'
      + 'print(pair.first, pair.second)',
  ), ['not checked 2']);
});

test('record constructor arity errors name the record, fields, and received count', (t) => {
  const tooFew = runCliError(t, 'type User:\n    name: string\n    age: number\nuser = User("Ann")');
  assert.strictEqual(tooFew.status, 1);
  assert.match(tooFew.stderr, /User expects 2 values \(name, age\) but got 1/);

  const tooMany = runCliError(t, 'type User:\n    name: string\nuser = User("Ann", 2)');
  assert.strictEqual(tooMany.status, 1);
  assert.match(tooMany.stderr, /User expects 1 value \(name\) but got 2/);
});

test('enum variants support qualified and bare constructors and data-less values', () => {
  assert.deepStrictEqual(run(
    'enum Shape:\n'
      + '    Circle(radius: number)\n'
      + '    Empty\n'
      + 'print(Shape.Circle(2), Circle(3), Shape.Empty, Empty)',
  ), ['Circle(radius=2) Circle(radius=3) Empty Empty']);
});

test('duplicate enum variants report both enum names', () => {
  assert.throws(
    () => compile('enum First:\n    Shared\nenum Second:\n    Shared'),
    (error) => /variant 'Shared' is defined by both enums 'First' and 'Second'/.test(error.message)
      && /Line 4, column/.test(error.message)
      && /\^/.test(error.message)
      && /Tip:/.test(error.message),
  );
});

test('match handles enum bindings, qualified patterns, and returns inside functions', () => {
  assert.deepStrictEqual(run(
    'enum Shape:\n'
      + '    Circle(radius: number)\n'
      + '    Rect(w: number, h: number)\n'
      + '    Empty\n'
      + 'fn area(shape):\n'
      + '    match shape:\n'
      + '        Shape.Circle(r):\n'
      + '            return 3 * r * r\n'
      + '        Rect(w, h):\n'
      + '            return w * h\n'
      + '        Empty:\n'
      + '            return 0\n'
      + 'print(area(Shape.Circle(2)), area(Rect(2, 3)), area(Empty))',
  ), ['12 6 0']);
});

test('match supports literals, wildcard and lowercase catch-all bindings', () => {
  assert.deepStrictEqual(run(
    'fn label(value):\n'
      + '    match value:\n'
      + '        0:\n'
      + '            return "zero"\n'
      + '        "go":\n'
      + '            return "go"\n'
      + '        true:\n'
      + '            return "true"\n'
      + '        false:\n'
      + '            return "false"\n'
      + '        none:\n'
      + '            return "none"\n'
      + '        _:\n'
      + '            return "other"\n'
      + 'print(label(0), label("go"), label(true), label(false), label(none), label(9))\n'
      + 'match 11:\n'
      + '    value:\n'
      + '        print(value)',
  ), ['zero go true false none other', '11']);
});

test('break and continue inside match cases control the surrounding loop', () => {
  assert.deepStrictEqual(run(
    'total = 0\n'
      + 'for i in 1..5:\n'
      + '    match i:\n'
      + '        2:\n'
      + '            continue\n'
      + '        4:\n'
      + '            break\n'
      + '        _:\n'
      + '            total += i\n'
      + 'print(total)',
  ), ['4']);
});

test('generated match temporaries do not overwrite user variables', () => {
  assert.deepStrictEqual(run(
    '__nile_match_0 = "keep"\n'
      + 'match 1:\n'
      + '    1:\n'
      + '        print("matched")\n'
      + 'print(__nile_match_0)',
  ), ['matched', 'keep']);
});

test('unmatched match values produce a clear runtime error containing the value', (t) => {
  const result = runCliError(t, 'match 42:\n    0:\n        print("zero")');
  assert.strictEqual(result.status, 1);
  assert.match(result.stderr, /Nile match error: no case matched value 42/);
  assert.doesNotMatch(result.stderr, /at __nile|at Object\./);
});

test('unknown variants and patterns with the wrong number of fields are compile errors', () => {
  assert.throws(
    () => compile('enum Shape:\n    Circle(radius)\nmatch Shape.Circle(1):\n    Triangle:\n        print(0)'),
    (error) => /unknown variant 'Triangle'/.test(error.message) && /\^/.test(error.message) && /Tip:/.test(error.message),
  );
  assert.throws(
    () => compile('enum Shape:\n    Rect(w, h)\nmatch Shape.Rect(1, 2):\n    Rect(w):\n        print(w)'),
    (error) => /variant 'Rect' has 2 fields but the pattern gives 1 names/.test(error.message)
      && /\^/.test(error.message)
      && /Tip:/.test(error.message),
  );
});

test('equals deeply compares lists, objects, records and enum values; == remains identity', () => {
  assert.deepStrictEqual(run(
    'type User:\n'
      + '    name\n'
      + '    details\n'
      + 'enum Shape:\n'
      + '    Circle(radius)\n'
      + 'a = User("Ann", {scores: [1, 2]})\n'
      + 'b = User("Ann", {scores: [1, 2]})\n'
      + 'x = Shape.Circle(2)\n'
      + 'y = Shape.Circle(2)\n'
      + 'print(equals([1, {a: 2}], [1, {a: 2}]), equals(a, b), equals(x, y), a == b)',
  ), ['true true true false']);
});

test('importing an enum also imports its bare variants and supports renamed enum names', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import "./shapes.nile"\n'
      + 'import {Shape as Figures} from "./shapes.nile"\n'
      + 'value = Circle(7)\n'
      + 'match value:\n'
      + '    Figures.Circle(radius):\n'
      + '        print(radius)\n'
      + '    Figures.Empty:\n'
      + '        print(0)\n'
      + 'print(Shape.Empty)',
    'shapes.nile': 'enum Shape:\n    Circle(radius: number)\n    Empty',
  });
  assert.deepStrictEqual(await runBundle(compileFile(path.join(root, 'main.nile'))), ['7', 'Empty']);
});

test('imports of enums with colliding bare variants name both enums', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {First} from "./first.nile"\nimport {Second} from "./second.nile"',
    'first.nile': 'enum First:\n    Shared',
    'second.nile': 'enum Second:\n    Shared',
  });
  assert.throws(
    () => compileFile(path.join(root, 'main.nile')),
    /variant 'Shared' is defined by both enums 'First' and 'Second'/,
  );
});
