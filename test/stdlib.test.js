'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { compile } = require('../src/compiler');

function run(source) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  new Function('console', 'require', compile(source) + '\nreturn __nile;')(fakeConsole, require);
  return output;
}

async function runAsync(source) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  await new Function('console', 'require', compile(source) + '\nreturn __nile;')(fakeConsole, require);
  return output;
}

function builtins(names) {
  const properties = names.map((name) => `${name}: ${name}`).join(', ');
  return new Function('require', compile('') + `\nreturn { ${properties} };`)(require);
}

test('text built-ins cover case conversion, trimming, splitting, joining, replacement and prefixes', () => {
  assert.deepStrictEqual(run(
    'print(upper("Nile"), lower("NILE"), trim("  Nile  "))\n'
    + 'parts = split("red,green,blue", ",")\n'
    + 'print(join(parts, "|"))\n'
    + 'print(replace("one one", "one", "two"))\n'
    + 'print(starts_with("Nile language", "Nile"), ends_with("Nile", "le"))',
  ), [
    'NILE nile Nile',
    'red|green|blue',
    'two two',
    'true true',
  ]);
});

test('list and object built-ins return expected values without mutating input', () => {
  assert.deepStrictEqual(run(
    'nums = [10, 2, 1, 2]\n'
    + 'print(join(sorted(nums), ","), join(nums, ","))\n'
    + 'print(join(reverse(nums), ","))\n'
    + 'print(sum(nums), min(nums), max(nums), first(nums), last(nums))\n'
    + 'print(join(unique(nums), ","))\n'
    + 'fn double(n):\n'
    + '    return n * 2\n'
    + 'fn is_big(n):\n'
    + '    return n > 2\n'
    + 'fn never(n):\n'
    + '    return false\n'
    + 'print(join(map([1, 2, 3], double), ","))\n'
    + 'print(join(filter(nums, is_big), ","))\n'
    + 'print(find(nums, is_big), find(nums, never))\n'
    + 'person = {name: "Ann", age: 30}\n'
    + 'print(join(values(person), ","))',
  ), [
    '1,2,2,10 10,2,1,2',
    '2,1,2,10',
    '15 1 10 10 2',
    '10,2,1',
    '2,4,6',
    '10',
    '10 ',
    'Ann,30',
  ]);
});

test('list helpers return none for empty first, last, min and max and find misses', () => {
  const { first, last, min, max, find } = builtins(['first', 'last', 'min', 'max', 'find']);
  assert.deepStrictEqual([
    first([]), last([]), min([]), max([]), find([1], () => false),
  ], [null, null, null, null, null]);
});

test('math built-ins and PI produce deterministic results', () => {
  assert.deepStrictEqual(run(
    'print(abs(-3), round(2.4), floor(2.9), ceil(2.1), sqrt(9), pow(2, 3))\n'
    + 'print(PI > 3 and PI < 4)',
  ), ['3 2 2 3 3 8', 'true']);
});

test('random functions return values within their documented ranges', () => {
  const { random, random_int } = builtins(['random', 'random_int']);
  const value = random();
  const integer = random_int(-2, 2);
  assert.ok(value >= 0 && value < 1);
  assert.ok(Number.isInteger(integer));
  assert.ok(integer >= -2 && integer <= 2);
  assert.strictEqual(random_int(4, 4), 4);
});

test('time helpers return documented shapes without asserting specific times', async () => {
  const { now, today } = builtins(['now', 'today']);
  assert.ok(Number.isFinite(now()));
  assert.match(today(), /^\d{4}-\d{2}-\d{2}$/);
  assert.deepStrictEqual(await runAsync('await sleep(1)\nprint("awake")'), ['awake']);
});

test('JSON helpers parse and format JSON and explain invalid input', () => {
  assert.deepStrictEqual(run(
    'data = from_json(\'{"name":"Nile","count":2}\')\n'
    + 'print(data.name, data.count)\n'
    + 'print(to_json({ok: true}))',
  ), ['Nile 2', '{\n  "ok": true\n}']);
  const { from_json } = builtins(['from_json']);
  assert.throws(() => from_json('{bad json}'), /invalid JSON:.*position|invalid JSON:.*Expected/i);
});

test('file built-ins create, read, append, list, detect, and delete files', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nile-stdlib-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const nested = path.join(root, 'nested', 'data.txt');
  const folder = path.dirname(nested);
  const {
    read_file, write_file, append_file, file_exists,
    list_files, make_folder, delete_file,
  } = builtins(['read_file', 'write_file', 'append_file', 'file_exists', 'list_files', 'make_folder', 'delete_file']);

  make_folder(folder);
  assert.strictEqual(file_exists(nested), false);
  write_file(nested, 'Nile');
  append_file(nested, ' lang');
  assert.strictEqual(read_file(nested), 'Nile lang');
  assert.deepStrictEqual(list_files(folder), ['data.txt']);
  assert.strictEqual(file_exists(nested), true);
  delete_file(nested);
  assert.strictEqual(file_exists(nested), false);
});

test('file errors include the missing file or folder path', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nile-stdlib-missing-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const missingFile = path.join(root, 'not-here.txt');
  const missingFolder = path.join(root, 'not-a-folder');
  const { read_file, list_files, delete_file } = builtins(['read_file', 'list_files', 'delete_file']);
  assert.throws(() => read_file(missingFile), (error) => error.message.includes(missingFile) && /does not exist/.test(error.message));
  assert.throws(() => list_files(missingFolder), (error) => error.message.includes(missingFolder) && /does not exist/.test(error.message));
  assert.throws(() => delete_file(missingFile), (error) => error.message.includes(missingFile) && /does not exist/.test(error.message));
});

test('membership operators handle strings, lists, and object keys', () => {
  assert.deepStrictEqual(run(
    'name = "Nile language"\n'
    + 'items = [1, 2, 3]\n'
    + 'user = {id: 7}\n'
    + 'print("ile" in name, 2 in items, "id" in user)\n'
    + 'print(8 not in items, "name" not in user, "x" not in name)',
  ), ['true true true', 'true true true']);
});
