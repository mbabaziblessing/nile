'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { compile } = require('../src/compiler');
const { compile: compileLegacy } = require('../src/legacy-compiler');

// Compile Nile source, run it, and return what it printed.
function run(source) {
  const lines = [];
  const fakeConsole = { log: (...args) => lines.push(args.join(' ')) };
  new Function('console', compile(source))(fakeConsole);
  return lines;
}

// Same, for programs that use await. fakeFetch replaces the real network.
async function runAsync(source, fakeFetch) {
  const lines = [];
  const fakeConsole = { log: (...args) => lines.push(args.join(' ')), error: () => {} };
  await new Function('console', 'fetch', compile(source) + '\nreturn __nile;')(fakeConsole, fakeFetch);
  return lines;
}

const reply = (status, body) => async () => ({ status, ok: status < 400, text: async () => body });

test('hello example runs', () => {
  const src = fs.readFileSync(path.join(__dirname, '../examples/hello.nile'), 'utf8');
  const out = run(src);
  assert.strictEqual(out[0], 'Hello, World');
  assert.strictEqual(out[out.length - 1], 'It works!');
});

test('lists example runs', () => {
  const src = fs.readFileSync(path.join(__dirname, '../examples/lists.nile'), 'utf8');
  assert.deepStrictEqual(run(src), [
    '3', 'pineapple',
    'I like mango', 'I like banana', 'I like papaya', 'I like pineapple',
    'Ann 30', '31', '2', 'sum of 0 to 4 is 10',
  ]);
});

test('multi-line lists', () => {
  assert.deepStrictEqual(run('xs = [\n  1,\n  2,\n  3\n]\nprint(len(xs))'), ['3']);
});

test('inclusive range with ..', () => {
  assert.deepStrictEqual(run('for i in 1..3:\n    print(i)'), ['1', '2', '3']);
});

test('functions and recursion', () => {
  assert.deepStrictEqual(run('fn f(n):\n    if n <= 1:\n        return 1\n    return n * f(n - 1)\nprint(f(5))'), ['120']);
});

test('missing colon gives a clear error', () => {
  assert.throws(() => compile('if x\n    print(1)'), /Line 1: expected ':'/);
});

test('unclosed bracket gives a clear error', () => {
  assert.throws(() => compile('xs = [1, 2'), /never closed/);
});

test('get() returns status and parsed JSON', async () => {
  const out = await runAsync(
    'r = await get("http://x/api")\nprint(r.status, r.ok, r.data.name)',
    reply(200, '{"name":"nile"}'),
  );
  assert.deepStrictEqual(out, ['200 true nile']);
});

test('get() returns plain text when the reply is not JSON', async () => {
  const out = await runAsync('r = await get("http://x")\nprint(r.data)', reply(200, 'hello'));
  assert.deepStrictEqual(out, ['hello']);
});

test('post() sends a JSON body', async () => {
  let sent = null;
  const fakeFetch = async (url, options) => {
    sent = options;
    return { status: 201, ok: true, text: async () => '{}' };
  };
  await runAsync('r = await post("http://x", {name: "Ann"})\nprint(r.status)', fakeFetch);
  assert.strictEqual(sent.method, 'POST');
  assert.strictEqual(sent.body, '{"name":"Ann"}');
});

test('async fn can await', async () => {
  const out = await runAsync(
    'async fn title():\n    r = await get("http://x")\n    return r.data.t\nprint(await title())',
    reply(200, '{"t":"Nile"}'),
  );
  assert.deepStrictEqual(out, ['Nile']);
});

test('await inside a normal fn gives a clear error', () => {
  assert.throws(() => compile('fn f():\n    x = await get("http://x")'), /async fn/);
});

test('double-quoted strings interpolate expressions', () => {
  assert.deepStrictEqual(run('name = "Nile"\nage = 3\nprint("Hello {name}, you are {age + 1}")'), [
    'Hello Nile, you are 4',
  ]);
});

test('string interpolation supports literal braces', () => {
  assert.deepStrictEqual(run('print("Use {{name}} for {1 + 2}")'), [
    'Use {name} for 3',
  ]);
});

test('string interpolation supports nested quotes', () => {
  assert.deepStrictEqual(run('person = {name: "Ann", age: 30}\nprint("Name: {person["name"]}, age: {person["age"]}")'), [
    'Name: Ann, age: 30',
  ]);
});

test('string interpolation escapes template characters', () => {
  assert.deepStrictEqual(run('print("Cost: ${amount} and `code`")'), [
    'Cost: ${amount} and `code`',
  ]);
});

test('unclosed string interpolation brace gives a line number', () => {
  assert.throws(
    () => compile('name = "Nile"\nprint("Hello {name")'),
    /Line 2: a string interpolation brace is not closed/,
  );
});

test('non-network examples produce identical output with legacy and new compilers', () => {
  const examplesDir = path.join(__dirname, '../examples');
  for (const name of fs.readdirSync(examplesDir)) {
    if (!name.endsWith('.nile') || name === 'web.nile') continue;
    const source = fs.readFileSync(path.join(examplesDir, name), 'utf8');
    const legacyLines = [];
    const newLines = [];
    new Function('console', compileLegacy(source))({ log: (...args) => legacyLines.push(args.join(' ')) });
    new Function('console', compile(source))({ log: (...args) => newLines.push(args.join(' ')) });
    assert.deepStrictEqual(newLines, legacyLines, name + ' output differs');
  }
});
