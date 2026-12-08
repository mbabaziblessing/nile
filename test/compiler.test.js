'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { compile } = require('../src/compiler');

// Compile Nile source, run it, and return what it printed.
function run(source) {
  const lines = [];
  const fakeConsole = { log: (...args) => lines.push(args.join(' ')) };
  new Function('console', compile(source))(fakeConsole);
  return lines;
}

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
