'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compile } = require('../src/compiler');
const { parse } = require('../src/parser');
const { checkFile, checkSource } = require('../src/checker');
const { spawnSyncNoColor } = require('../test-support/child-process');

const repositoryRoot = path.join(__dirname, '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');

async function run(source) {
  const output = [];
  const fakeConsole = {
    log: (...values) => output.push(values.join(' ')),
    error: (...values) => output.push(values.join(' ')),
  };
  await new Function('console', 'require', 'process', `${compile(source)}\nreturn __nile;`)(
    fakeConsole,
    require,
    { exitCode: 0 },
  );
  return output;
}

test('list literals remain lists and comprehensions parse after their first expression', () => {
  const ast = parse('values = [1, 2]\nitems = [n for n in range(3) if n > 0]');
  assert.strictEqual(ast.body[0].value.type, 'ListExpression');
  assert.strictEqual(ast.body[1].value.type, 'ListComprehension');
  assert.match(compile('for = 4\nitems = [for]\nprint(items[0])'), /__nile_for/);
});

test('comprehensions preserve order, nested filters, local scope, and object conversion', async () => {
  const output = await run(
    'for = 4\n'
      + 'single = [for]\n'
      + 'outside = 9\n'
      + 'values = [outside for outside in [1, 2]]\n'
      + 'nested = [x * y for x in [1, 2] for y in [2, 3] if x != y]\n'
      + 'object = to_object([["answer", n] for n in [42]])\n'
      + 'print(single[0], outside, join(values, ","), join(nested, ","), object.answer)',
  );
  assert.deepStrictEqual(output, ['4 9 1,2 2,3,6 42']);
});

test('await in comprehensions runs sequentially at top level and in async functions', async () => {
  const output = await run(
    'async fn double(n):\n'
      + '    await sleep(1)\n'
      + '    print("finished {n}")\n'
      + '    return n * 2\n'
      + 'values = [await double(n) for n in [1, 2, 3]]\n'
      + 'print(join(values, ","))\n'
      + 'async fn collect():\n'
      + '    return [await double(n) for n in [4, 5]]\n'
      + 'print(join(await collect(), ","))',
  );
  assert.deepStrictEqual(output, [
    'finished 1', 'finished 2', 'finished 3', '2,4,6',
    'finished 4', 'finished 5', '8,10',
  ]);
});

test('postfix question marks and object comprehensions have targeted errors', () => {
  const fixtures = path.join(__dirname, 'fixtures', 'check-errors');
  const read = (file) => fs.readFileSync(path.join(fixtures, file), 'utf8');
  assert.throws(
    () => compile(read('comprehension-question.nile')),
    /postfix '\?' is not supported inside a list comprehension[\s\S]*Tip: handle the Result outside the comprehension because/,
  );
  assert.throws(
    () => compile(read('comprehension-object.nile')),
    /object comprehensions are not implemented[\s\S]*object comprehensions are planned/,
  );
  assert.throws(
    () => compile(read('comprehension-await-sync.nile')),
    /'await' can only be used inside an 'async fn' or at the top level/,
  );
});

test('checker infers comprehension item types, filters, and loop scope', () => {
  const valid = checkSource(
    'type User:\n'
      + '    name: string\n'
      + 'maybe: User? = User("Ann")\n'
      + 'users: list[User?] = [maybe, none]\n'
      + 'names: list[string] = [user.name for user in users if user != none]\n'
      + 'values: list[number] = [n * n for n in range(4) if n > 1]\n'
      + 'inclusive: list[number] = [n for n in 1..3]\n'
      + 'text: list[string] = [letter for letter in "nile"]\n'
      + 'dynamic: any = [1, 2]\n'
      + 'any_values: list[any] = [item for item in dynamic]\n'
      + 'object_keys: list[string] = [key for key in keys({name: "Ann"})]\n'
      + 'object = to_object([[name, len(name)] for name in names])',
  );
  assert.deepStrictEqual(valid, []);

  const leaked = checkFile(path.join(__dirname, 'fixtures', 'check-errors', 'comprehension-scope.nile'));
  assert.ok(leaked.some((problem) => /unknown name 'item'/.test(problem.message)));
  const nonIterable = checkFile(path.join(__dirname, 'fixtures', 'check-errors', 'comprehension-non-iterable.nile'));
  assert.ok(nonIterable.some((problem) => /cannot iterate over number/.test(problem.message)));
});

test('comprehension examples run with their saved output and type-check', () => {
  for (const [file, expectedFile] of [
    ['examples/comprehensions.nile', 'test/expected/comprehensions.out'],
    ['examples/checked/comprehensions.nile', 'test/expected/checked/comprehensions.out'],
  ]) {
    const result = spawnSyncNoColor(process.execPath, [cliPath, 'run', file], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    });
    assert.strictEqual(result.status, 0, `${file}\n${result.stderr}`);
    const expected = fs.readFileSync(path.join(repositoryRoot, expectedFile), 'utf8');
    assert.strictEqual(result.stdout.replace(/\r\n/g, '\n'), expected);

    const check = spawnSyncNoColor(process.execPath, [cliPath, 'check', file], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    });
    assert.strictEqual(check.status, 0, `${file}\n${check.stdout}\n${check.stderr}`);
  }
});
