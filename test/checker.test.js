'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSyncNoColor } = require('../test-support/child-process');
const { checkSource, checkFile } = require('../src/checker');
const { stdlibTypes } = require('../src/stdlib-types');

const repositoryRoot = path.join(__dirname, '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');
const errorFixtures = path.join(__dirname, 'fixtures', 'check-errors');

function problems(source) {
  return checkSource(source).map((problem) => problem.message);
}

function fixtureProblems(name) {
  return checkFile(path.join(errorFixtures, name)).map((problem) => problem.message);
}

function fixtureDiagnostics(name) {
  return checkFile(path.join(errorFixtures, name));
}

test('annotated variables accept compatible values and reject known mismatches', () => {
  assert.deepStrictEqual(problems('count: number = 4\nname: string = "Nile"'), []);
  const found = fixtureProblems('core-errors.nile');
  assert.match(found[0], /expected number but got string/);
  const diagnostic = fixtureDiagnostics('core-errors.nile')[0];
  assert.match(diagnostic.formatted, /Line 1, column \d+:/);
  assert.match(diagnostic.formatted, /\^/);
  assert.match(diagnostic.formatted, /Tip: change the value or change the annotation/);
});

test('user function calls check arity and annotated argument types', () => {
  const valid = 'fn add(a: number, b: number) -> number:\n    return a + b\nprint(add(1, 2))';
  assert.deepStrictEqual(problems(valid), []);
  const found = fixtureProblems('core-errors.nile');
  assert.ok(found.some((message) => /expects 1 argument\(s\) but got 0/.test(message)));
  assert.ok(found.some((message) => /argument 1 to 'add' expected number but got string/.test(message)));
});

test('annotated returns are checked while untyped functions stay gradual', () => {
  assert.deepStrictEqual(problems('fn name() -> string:\n    return "Nile"'), []);
  const found = fixtureProblems('core-errors.nile');
  assert.ok(found.some((message) => /return expected number but got string/.test(message)));
  assert.ok(found.some((message) => /unknown name 'missing_name'/.test(message)));
});

test('type aliases, unions, optionals, lists, maps, object shapes and function arity work', () => {
  const valid = 'type UserId = number | string\n'
    + 'fn take(value: string) -> string:\n'
    + '    return value\n'
    + 'fn identity(value: number) -> number:\n'
    + '    return value\n'
    + 'fn use(value: string?, id: UserId, user: {name: string, age: number}, '
    + 'callback: fn(number) -> number, items: list[number], index: map[string, number]) -> string:\n'
    + '    if value != none:\n'
    + '        take(value)\n'
    + '    return user.name\n'
    + 'values: list[number] = [1, 2]\n'
    + 'lookup: map[string, number] = {age: 30}\n'
    + 'shape: {name: string, age: number} = {name: "Ann", age: 30}\n'
    + 'use("Nile", 4, shape, identity, values, lookup)';
  assert.deepStrictEqual(problems(valid), []);

  const found = fixtureProblems('core-errors.nile');
  assert.ok(found.some((message) => /expected list\[number\] but got list\[number \| string\]/.test(message)));
  assert.ok(found.some((message) => /expected object but got object/.test(message)));
  assert.ok(found.some((message) => /expected function with 1 parameter\(s\) but got function with 2 parameter\(s\)/.test(message)));
  assert.match(fixtureProblems('narrowing-errors.nile')[0], /expected string but got string \| none/);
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
  const invalid = fixtureProblems('core-errors.nile');
  assert.ok(invalid.some((message) => /operator '\+' needs two numbers, two strings, or two lists/.test(message)));
  assert.ok(invalid.some((message) => /operator '-' needs two numbers/.test(message)));
  assert.ok(invalid.some((message) => /operator '\*' needs two numbers/.test(message)));
  assert.ok(invalid.some((message) => /operator '<' needs two numbers or two strings/.test(message)));
  const plus = fixtureDiagnostics('core-errors.nile').find((item) => item.message.includes("operator '+'"));
  assert.match(plus.formatted, /use interpolation: "\{x\}" or str\(x\)/);
});

test('unknown names report close suggestions and allow built-ins, imports and JavaScript globals', () => {
  const found = fixtureProblems('unknown-swapped.nile');
  assert.match(found[0], /unknown name 'cuont'/);
  const typo = fixtureProblems('unknown-typo.nile');
  assert.match(typo[0], /unknown name 'prit'/);
  const valid = 'import path from "node:path"\n'
    + 'import express from "express"\n'
    + 'print(path.basename("a/b.txt"), Math.PI, JSON.stringify({ok: true}), URL)\n'
    + 'value = upper("nile")';
  assert.deepStrictEqual(problems(valid), []);
});

test('unknown-name diagnostics put suggestions in the tip and format source on following lines', () => {
  const suggested = fixtureDiagnostics('unknown-swapped.nile').find((problem) => problem.message.includes('cuont'));
  assert.strictEqual(
    suggested.formatted,
    "Line 2, column 7: unknown name 'cuont'\n"
      + '    print(cuont)\n'
      + '          ^\n'
      + "Tip: did you mean 'count'?",
  );
  const unsuggested = fixtureDiagnostics('unknown-no-suggestion.nile')[0];
  assert.strictEqual(
    unsuggested.formatted,
    "Line 1, column 7: unknown name 'absolutely_missing_name'\n"
      + '    print(absolutely_missing_name)\n'
      + '          ^\n'
      + 'Tip: define the name or check its spelling',
  );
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
  const invalid = fixtureProblems('core-errors.nile');
  assert.ok(invalid.some((message) => /function expects 1 argument\(s\) but got 0/.test(message)));
  assert.ok(invalid.some((message) => /argument 1 expected string but got number/.test(message)));
  assert.ok(invalid.some((message) => /expects 1 to 2 argument\(s\) but got 3/.test(message)));
  assert.ok(invalid.some((message) => /argument 1 expected string but got number/.test(message)));
});

test('untyped programs do not produce type errors', () => {
  assert.deepStrictEqual(problems('value = 1\nname = "Nile"\nprint(value, name)\nfn f(x):\n    return x'), []);
});

test('the checker reports no more than 50 problems', () => {
  assert.strictEqual(fixtureDiagnostics('many-errors.nile').length, 50);
});

test('record constructors check counts and field types; known records reject unknown fields', () => {
  const found = fixtureProblems('record-errors.nile');
  assert.ok(found.some((message) => /expects 2 argument\(s\) but got 1/.test(message)));
  assert.ok(found.some((message) => /expects 2 argument\(s\) but got 3/.test(message)));
  assert.ok(found.some((message) => /argument 2 to 'User' expected number but got string/.test(message)));
  assert.ok(found.some((message) => /has no field 'agge'/.test(message)));
  const typo = fixtureDiagnostics('record-errors.nile').find((problem) => problem.message.includes("'agge'"));
  assert.match(typo.formatted, /Tip: did you mean 'age'\?/);
  assert.deepStrictEqual(problems(
    'type User:\n    name: string\n    age: number = 18\nu = User("Ann")\nprint(u.age)',
  ), []);
});

test('enum constructors validate fields and match checks exhaustiveness, bindings and repeated cases', () => {
  const enumErrors = fixtureProblems('enum-errors.nile');
  assert.ok(enumErrors.some((message) => /argument 1 to 'Circle' expected number but got string/.test(message)));
  assert.ok(enumErrors.some((message) => /function 'Circle' expects 1 argument\(s\) but got 0/.test(message)));
  assert.ok(enumErrors.some((message) => /operator '-' needs two numbers; got string and number/.test(message)));
  const matchFound = fixtureProblems('match-errors.nile');
  assert.ok(matchFound.some((message) => /non-exhaustive match: missing Rect, Empty/.test(message)));
  assert.ok(matchFound.some((message) => /unreachable match case 'Circle'/.test(message)));
  assert.match(fixtureProblems('unknown-variant.nile')[0], /unknown variant 'Triangle'/);
  assert.match(
    fixtureProblems('match-pattern-arity.nile')[0],
    /variant 'Rect' has 2 fields but the pattern gives 1 names/,
  );
  assert.deepStrictEqual(problems(
    'enum Shape:\n    Circle(radius: number)\n    Empty\n'
      + 'fn area(shape: Shape) -> number:\n'
      + '    match shape:\n'
      + '        Circle(radius):\n'
      + '            return radius * radius\n'
      + '        Empty:\n'
      + '            return 0\n'
      + 'area(Shape.Circle(2))',
  ), []);
});

test('classes check constructors, methods, inherited members and annotated parameters', () => {
  const found = fixtureProblems('class-errors.nile');
  assert.ok(found.some((message) => /argument 1 to 'Dog.init' expected number but got string/.test(message)));
  assert.ok(found.some((message) => /function 'Dog.init' expects 1 argument\(s\) but got 0/.test(message)));
  assert.ok(found.some((message) => /argument 1 to 'Dog.speak' expected number but got string/.test(message)));
  assert.ok(found.some((message) => /function 'Dog.speak' expects 1 argument\(s\) but got 0/.test(message)));
  assert.ok(found.some((message) => /class 'Dog' has no member 'agge'/.test(message)));
  const typo = fixtureDiagnostics('class-errors.nile').find((problem) => problem.message.includes("'agge'"));
  assert.match(typo.formatted, /Tip: did you mean 'age'\?/);
  assert.ok(found.some((message) => /operator '\+' needs two numbers, two strings, or two lists; got number and string/.test(message)));
  assert.deepStrictEqual(problems(
    'class Parent:\n'
      + '    fn init(self, value: number):\n'
      + '        self.value = value\n'
      + '    fn read(self) -> number:\n'
      + '        return self.value\n'
      + 'class Child(Parent):\n'
      + '    fn init(self, value: number):\n'
      + '        super(value)\n'
      + '    fn read_more(self) -> number:\n'
      + '        return super.read()\n'
      + 'child = Child(4)\n'
      + 'n: number = child.read_more()',
  ), []);
});

test('Nile imports preserve signatures and attribute diagnostics to each module', () => {
  const file = path.join(errorFixtures, 'imports', 'main.nile');
  const found = checkFile(file);
  assert.ok(found.some((problem) => /argument 2 to 'add' expected number/.test(problem.message)));
  assert.ok(found.some((problem) => /argument 2 to 'User' expected number/.test(problem.message)));
  assert.ok(found.some((problem) => /argument 1 to 'Circle' expected number/.test(problem.message)));
  assert.ok(found.some((problem) => /class 'Pet' has no member 'missing'/.test(problem.message)));
  const helperError = found.find((problem) => problem.file === 'helper.nile');
  assert.ok(helperError);
  assert.match(helperError.message, /unknown name 'missing_helper'/);
  assert.ok(found.some((problem) => problem.file === file));
});

test('nullable values narrow across branches, terminating guards, and short-circuit expressions', () => {
  assert.deepStrictEqual(problems(
    'type User:\n    name: string\n'
      + 'fn by_true(user: User?):\n'
      + '    if user != none:\n'
      + '        print(user.name)\n'
      + 'fn by_false(user: User?):\n'
      + '    if user == none:\n'
      + '        print("none")\n'
      + '    else:\n'
      + '        print(user.name)\n'
      + 'fn after_return(user: User?):\n'
      + '    if user == none:\n'
      + '        return\n'
      + '    print(user.name)\n'
      + 'fn by_elif(value: string?):\n'
      + '    if value == none:\n'
      + '        print("none")\n'
      + '    elif value != none:\n'
      + '        print(value)\n'
      + 'fn by_and(user: User?):\n'
      + '    if user != none and user.name == "A":\n'
      + '        print(user.name)\n'
      + 'fn by_or(user: User?):\n'
      + '    if user == none or user.name == "A":\n'
      + '        print(user.name)\n'
      + 'fn by_break(user: User?):\n'
      + '    while true:\n'
      + '        if user == none:\n'
      + '            break\n'
      + '        print(user.name)\n'
      + '        break\n'
      + 'fn by_continue(user: User?):\n'
      + '    while true:\n'
      + '        if user == none:\n'
      + '            continue\n'
      + '        print(user.name)\n'
      + '        break',
  ), []);
  assert.match(fixtureProblems('narrowing-errors.nile')[0], /expected string but got string \| none/);
});

test('generic calls infer type parameters from argument types', () => {
  assert.deepStrictEqual(problems(
    'fn first[T](items: list[T]) -> T:\n'
      + '    return items[0]\n'
      + 'n: number = first([1, 2])\n'
      + 's: string = first(["a", "b"])',
  ), []);
  assert.match(fixtureProblems('generic-errors.nile')[0], /expected string but got number/);
});

test('check --json emits only shaped diagnostics and preserves user-entered paths', () => {
  const relativeFile = path.relative(repositoryRoot, path.join(errorFixtures, 'imports', 'main.nile'));
  const result = spawnSyncNoColor(process.execPath, [cliPath, 'check', '--json', relativeFile], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  assert.strictEqual(result.status, 1);
  assert.strictEqual(result.stderr, '');
  const diagnostics = JSON.parse(result.stdout);
  assert.ok(diagnostics.some((item) => item.file === relativeFile));
  assert.ok(diagnostics.some((item) => item.file === 'helper.nile'));
  for (const diagnostic of diagnostics) {
    assert.deepStrictEqual(Object.keys(diagnostic), ['file', 'line', 'column', 'message', 'tip']);
  }
  const textResult = spawnSyncNoColor(process.execPath, [cliPath, 'check', relativeFile], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  assert.strictEqual(textResult.status, 1);
  assert.match(textResult.stderr, /Found \d+ problems? in 2 files\./);
  const clean = spawnSyncNoColor(process.execPath, [cliPath, 'check', '--json', 'examples/checked/main.nile'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  assert.strictEqual(clean.status, 0);
  assert.strictEqual(clean.stdout.trim(), '[]');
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
    const result = spawnSyncNoColor(process.execPath, [cliPath, 'check', relative], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    });
    assert.strictEqual(result.status, 0, `${relative}\n${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /No problems found\./, relative);
  }
});

test('checked examples run with their saved output', () => {
  for (const name of ['main', 'bare', 'results', 'tasks']) {
    const example = path.join(repositoryRoot, 'examples', 'checked', `${name}.nile`);
    const expected = fs.readFileSync(path.join(__dirname, 'expected', 'checked', `${name}.out`), 'utf8');
    const result = spawnSyncNoColor(process.execPath, [cliPath, 'run', example], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    });
    assert.strictEqual(result.status, 0, `${name}\n${result.stderr}`);
    assert.strictEqual(result.stdout.replace(/\r\n/g, '\n'), expected);
  }
});

test('CLI check and run --check use exit codes and run only after a clean check', () => {
  const invalidFile = path.join(errorFixtures, 'core-errors.nile');
  const check = spawnSyncNoColor(process.execPath, [cliPath, 'check', invalidFile], { encoding: 'utf8' });
  assert.strictEqual(check.status, 1);
  assert.match(check.stderr, /expected number but got string/);
  assert.match(check.stderr, /Found \d+ problems? in 1 file\./);

  const run = spawnSyncNoColor(process.execPath, [cliPath, 'run', '--check', invalidFile], { encoding: 'utf8' });
  assert.strictEqual(run.status, 1);

  const validFile = path.join(repositoryRoot, 'examples', 'hello.nile');
  const validCheck = spawnSyncNoColor(process.execPath, [cliPath, 'check', validFile], { encoding: 'utf8' });
  assert.strictEqual(validCheck.status, 0);
  assert.match(validCheck.stdout, /No problems found\./);
  const validRun = spawnSyncNoColor(process.execPath, [cliPath, 'run', '--check', validFile], { encoding: 'utf8' });
  assert.strictEqual(validRun.status, 0);
  assert.match(validRun.stdout, /No problems found\./);
});
