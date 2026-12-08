'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { compile, compileFile } = require('../src/compiler');
const { parse } = require('../src/parser');

async function run(source) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  await new Function('console', 'require', compile(source) + '\nreturn __nile;')(fakeConsole, require);
  return output;
}

async function runFile(filePath) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  await new Function('console', 'require', compileFile(filePath) + '\nreturn __nile;')(fakeConsole, require);
  return output;
}

function makeProject(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nile-classes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) {
    const filePath = path.join(root, name);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, source);
  }
  return root;
}

test('parses classes, methods, inheritance, super, and new expressions', () => {
  const ast = parse(
    'class Child(Parent):\n'
    + '    fn init(self, value):\n'
    + '        super(value)\n'
    + '    fn read(self):\n'
    + '        return super.read()\n'
    + 'item = new URL("https://x.com")',
  );
  assert.strictEqual(ast.body[0].type, 'ClassDeclaration');
  assert.strictEqual(ast.body[0].parent, 'Parent');
  assert.strictEqual(ast.body[0].methods[0].name, 'init');
  assert.strictEqual(ast.body[1].value.type, 'NewExpression');
});

test('a class without init uses the JavaScript default constructor', async () => {
  assert.deepStrictEqual(await run(
    'class Greeter:\n'
    + '    fn greet(self):\n'
    + '        return "Hello"\n'
    + 'g = Greeter()\n'
    + 'print(g.greet())',
  ), ['Hello']);
});

test('init, methods, interpolation, member updates, indexing, and method locals work', async () => {
  assert.deepStrictEqual(await run(
    'local = "outside"\n'
    + 'class Person:\n'
    + '    fn init(self, name):\n'
    + '        self.name = name\n'
    + '        self.scores = [3]\n'
    + '    fn describe(self):\n'
    + '        local = self.name + "!"\n'
    + '        return "{local} {self.scores[0]}"\n'
    + '    fn set_score(self, index, value):\n'
    + '        self.scores[index] = value\n'
    + 'p = Person("Ada")\n'
    + 'p.set_score(0, 4)\n'
    + 'print(p.describe(), p.name, local)',
  ), ['Ada! 4 Ada outside']);
});

test('inheritance supports super constructor and parent method calls', async () => {
  const example = path.join(__dirname, '../examples/classes.nile');
  const output = await runFile(example);
  assert.deepStrictEqual(output, ['Rex says woof', 'Pip says woof (squeaky)', 'sit 1']);
});

test('async class methods can await', async () => {
  assert.deepStrictEqual(await run(
    'class Greeter:\n'
    + '    fn init(self, name):\n'
    + '        self.name = name\n'
    + '    async fn greet(self):\n'
    + '        await sleep(1)\n'
    + '        return "{self.name} ready"\n'
    + 'g = Greeter("Nile")\n'
    + 'print(await g.greet())',
  ), ['Nile ready']);
});

test('imported Nile classes can be called without new, including renamed imports', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {Dog as ImportedDog} from "./helpers.nile"\n'
      + 'dog = ImportedDog("Rex")\n'
      + 'print(dog.speak())',
    'helpers.nile': 'class Dog:\n'
      + '    fn init(self, name):\n'
      + '        self.name = name\n'
      + '    fn speak(self):\n'
      + '        return "{self.name} says woof"',
  });
  assert.deepStrictEqual(await runFile(path.join(root, 'main.nile')), ['Rex says woof']);
});

test('new constructs Node built-in classes explicitly', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {URL} from "node:url"\n'
      + 'u = new URL("https://x.com/a")\n'
      + 'print(new URL("https://x.com/b").hostname, u.pathname)',
  });
  assert.deepStrictEqual(await runFile(path.join(root, 'main.nile')), ['x.com /a']);
});

test('method without self has a caret, tip, and clear error', () => {
  assert.throws(
    () => compile('class Dog:\n    fn speak():\n        return "woof"'),
    (error) => /Line 2, column/.test(error.message)
      && /must have 'self' as its first parameter/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: add 'self' as the first method parameter/.test(error.message),
  );
});

test('empty class body has a caret and a suggestion', () => {
  assert.throws(
    () => compile('class Empty:\n'),
    (error) => /Line 1, column/.test(error.message)
      && /class body must contain at least one method/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: add at least one/.test(error.message),
  );
});

test('super outside a class has a caret and a suggestion', () => {
  assert.throws(
    () => compile('super()'),
    (error) => /Line 1, column/.test(error.message)
      && /super can only be used inside a class method/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: use super only/.test(error.message),
  );
});

test('subclass init must call super before using self', () => {
  assert.throws(
    () => compile(
      'class Parent:\n'
      + '    fn init(self):\n'
      + '        self.ready = true\n'
      + 'class Child(Parent):\n'
      + '    fn init(self):\n'
      + '        self.ready = true\n'
      + '        super()',
    ),
    (error) => /Line 6, column/.test(error.message)
      && /super\(\.\.\.\) must be called before any use of self/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: call super/.test(error.message),
  );
});

test('subclass init without super is rejected clearly', () => {
  assert.throws(
    () => compile(
      'class Parent:\n'
      + '    fn init(self):\n'
      + '        self.ready = true\n'
      + 'class Child(Parent):\n'
      + '    fn init(self):\n'
      + '        self.ready = true',
    ),
    /subclass init method must call super/,
  );
});

test('async init is rejected with a helpful constructor diagnostic', () => {
  assert.throws(
    () => compile('class Dog:\n    async fn init(self):\n        await sleep(1)'),
    (error) => /Line 2, column/.test(error.message)
      && /init cannot be async/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: move async setup/.test(error.message),
  );
});
