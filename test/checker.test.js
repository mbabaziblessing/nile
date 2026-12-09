'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { checkSource } = require('../src/checker');
const { stdlibTypes } = require('../src/stdlib-types');

const repositoryRoot = path.join(__dirname, '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');

function problems(source) {
  return checkSource(source).map((problem) => problem.message);
}

function withTemporaryFile(source, callback) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nile-check-'));
  const file = path.join(directory, 'main.nile');
  try {
    fs.writeFileSync(file, source, 'utf8');
    return callback(file, directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('annotated variables accept compatible values and reject known mismatches', () => {
  assert.deepStrictEqual(problems('count: number = 4\nname: string = "Nile"'), []);
  const found = problems('count: number = "five"');
  assert.match(found[0], /expected number but got string/);
  assert.match(checkSource('count: number = "five"')[0].formatted, /Line 1, column \d+:/);
  assert.match(checkSource('count: number = "five"')[0].formatted, /\^/);
  assert.match(checkSource('count: number = "five"')[0].formatted, /Tip: change the value or change the annotation/);
  assert.strictEqual(problems('count: number = "five"\nname: string = 2').length, 2);
});

test('user function calls check arity and annotated argument types', () => {
  const valid = 'fn add(a: number, b: number) -> number:\n    return a + b\nprint(add(1, 2))';
  assert.deepStrictEqual(problems(valid), []);
  assert.match(problems('fn f(a: number):\n    return a\nf()')[0], /expects 1 argument\(s\) but got 0/);
  assert.match(
    problems('fn f(a: number):\n    return a\nf("x")')[0],
    /argument 1 to 'f' expected number but got string/,
  );
});

test('annotated returns are checked while untyped functions stay gradual', () => {
  assert.deepStrictEqual(problems('fn name() -> string:\n    return "Nile"'), []);
  assert.match(problems('fn age() -> number:\n    return "old"')[0], /return expected number but got string/);
  assert.deepStrictEqual(problems('fn unknown():\n    return "anything"\n    return nope'), [
    "unknown name 'nope'",
  ]);
});

test('type aliases, unions, optionals, lists, maps, object shapes and function arity work', () => {
  const valid = 'type UserId = number | string\n'
    + 'fn take(value: string) -> string:\n'
    + '    return value\n'
    + 'fn identity(value: number) -> number:\n'
    + '    return value\n'
    + 'fn use(value: string?, id: UserId, user: {name: string, age: number}, '
    + 'callback: fn(number) -> number, items: list[number], index: map[string, number]) -> string:\n'
    + '    take(value)\n'
    + '    return user.name\n'
    + 'values: list[number] = [1, 2]\n'
    + 'lookup: map[string, number] = {age: 30}\n'
    + 'shape: {name: string, age: number} = {name: "Ann", age: 30}\n'
    + 'use("Nile", 4, shape, identity, values, lookup)';
  assert.deepStrictEqual(problems(valid), []);

  const badList = problems('values: list[number] = [1, "two"]');
  assert.match(badList[0], /expected list\[number\] but got list\[number \| string\]/);
  assert.match(problems('user: {name: string} = {age: 3}')[0], /expected object but got object/);
  assert.match(
    problems('fn call(callback: fn(number) -> number):\n    return 1\nfn two(a, b):\n    return a\ncall(two)')[0],
    /expected function with 1 parameter\(s\) but got function with 2 parameter\(s\)/,
  );
});

test('operator checking accepts supported combinations and diagnoses incompatible operands', () => {
  const valid = 'a = 1 + 2\n'
    + 'b = "Nile" + " lang"\n'
    + 'c = [1] + [2]\n'
    + 'd = 3 * 4\n'
    + 'e = "a" < "b"\n'
    + 'f = true and "x" or none\n'
    + 'g = not {id: 1}\n'
    + 'h = 1 == "1"\n'
    + 'i = "x" in [1, "x"]\n'
    + 'maybe: string? = none\n'
    + 'text: string = maybe or "fallback"';
  assert.deepStrictEqual(problems(valid), []);
  const invalid = problems('1 + "text"\n"x" - 2\n1 * false\n1 < "x"');
  assert.strictEqual(invalid.length, 4);
  assert.match(invalid[0], /operator '\+' needs two numbers, two strings, or two lists/);
  assert.match(invalid[1], /operator '-' needs two numbers/);
  assert.match(invalid[2], /operator '\*' needs two numbers/);
  assert.match(invalid[3], /operator '<' needs two numbers or two strings/);
  assert.match(checkSource('1 + "x"')[0].formatted, /use interpolation: "\{x\}" or str\(x\)/);
});

test('unknown names report close suggestions and allow built-ins, imports and JavaScript globals', () => {
  const found = problems('prit("hello")');
  assert.match(found[0], /unknown name 'prit'; did you mean 'print'\?/);
  const valid = 'import path from "node:path"\n'
    + 'import express from "express"\n'
    + 'print(path.basename("a/b.txt"), Math.PI, JSON.stringify({ok: true}), URL)\n'
    + 'value = upper("nile")';
  assert.deepStrictEqual(problems(valid), []);
});

test('standard-library signatures cover every documented function and validate calls', () => {
  const docs = fs.readFileSync(path.join(repositoryRoot, 'docs', 'STDLIB.md'), 'utf8');
  for (const match of docs.matchAll(/\| `([a-z][a-z0-9_]*)\(/g)) {
    assert.ok(Object.prototype.hasOwnProperty.call(stdlibTypes, match[1]), `${match[1]} has a checker signature`);
  }
  const valid = 'print(upper(trim(" x ")), len([1]), range(2), sum([1, 2]))\n'
    + 'print(join(split("a,b", ","), "-"), starts_with("a", "a"))\n'
    + 'print(pow(2, 3), file_exists("README.md"), now(), today())\n'
    + 'r = await get("https://example.invalid")\n'
    + 'print(r.status, r.ok, r.data)\n'
    + 'reply = await post("https://example.invalid", {id: 1})\n'
    + 'print(reply.status, reply.ok, reply.data)';
  assert.deepStrictEqual(problems(valid), []);
  assert.match(problems('len()')[0], /expects 1 argument\(s\) but got 0/);
  assert.match(problems('upper(2)')[0], /argument 1 expected string but got number/);
  assert.match(problems('range(1, 2, 3)')[0], /expects 1 to 2 argument\(s\) but got 3/);
  assert.match(problems('get(1)')[0], /argument 1 expected string but got number/);
});

test('untyped programs do not produce type errors', () => {
  assert.deepStrictEqual(problems('value = 1\nname = "Nile"\nprint(value, name)\nfn f(x):\n    return x'), []);
});

test('the checker reports no more than 50 problems', () => {
  const source = Array.from({ length: 60 }, (_, index) => `print(missing_${index})`).join('\n');
  assert.strictEqual(checkSource(source).length, 50);
});

test('every example passes nile check without running the program', () => {
  const examples = path.join(repositoryRoot, 'examples');
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(fullPath);
      else if (entry.name.endsWith('.nile')) files.push(fullPath);
    }
  }
  visit(examples);
  assert.ok(files.length > 0);
  for (const file of files) {
    const relative = path.relative(repositoryRoot, file);
    const result = spawnSync(process.execPath, [cliPath, 'check', relative], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    });
    assert.strictEqual(result.status, 0, `${relative}\n${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /No problems found\./, relative);
  }
});

test('CLI check and run --check use exit codes and run only after a clean check', () => {
  withTemporaryFile('print("checked but not run")\ncount: number = "bad"', (file) => {
    const check = spawnSync(process.execPath, [cliPath, 'check', file], { encoding: 'utf8' });
    assert.strictEqual(check.status, 1);
    assert.match(check.stderr, /expected number but got string/);
    assert.match(check.stderr, /Found 1 problem in 1 file\./);

    const run = spawnSync(process.execPath, [cliPath, 'run', '--check', file], { encoding: 'utf8' });
    assert.strictEqual(run.status, 1);
    assert.doesNotMatch(run.stdout + run.stderr, /checked but not run/);
  });

  withTemporaryFile('print("ran")', (file) => {
    const check = spawnSync(process.execPath, [cliPath, 'check', file], { encoding: 'utf8' });
    assert.strictEqual(check.status, 0);
    assert.match(check.stdout, /No problems found\./);
    const run = spawnSync(process.execPath, [cliPath, 'run', '--check', file], { encoding: 'utf8' });
    assert.strictEqual(run.status, 0);
    assert.match(run.stdout, /No problems found\./);
    assert.match(run.stdout, /ran/);
  });
});
