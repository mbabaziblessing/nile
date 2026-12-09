'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { compile } = require('../src/compiler');
const { parse } = require('../src/parser');
const { checkSource, checkFile } = require('../src/checker');
const { spawnSyncNoColor } = require('../test-support/child-process');

const fixtureDirectory = path.join(__dirname, 'fixtures', 'check-errors');
const cliPath = path.join(__dirname, '..', 'src', 'cli.js');

async function run(source) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  await new Function('console', 'require', compile(source) + '\nreturn __nile;')(fakeConsole, require);
  return output;
}

function fixture(name) {
  return fs.readFileSync(path.join(fixtureDirectory, name), 'utf8');
}

test('parses postfix ? on calls, nested expressions, and async functions', () => {
  const ast = parse(
    'fn add(left: Result[number, string], right: Result[number, string]) -> Result[number, string]:\n'
      + '    return Ok((left? + right?))\n'
      + 'async fn load() -> Result[number, string]:\n'
      + '    return Ok(await attempt(fn_value)?)',
  );
  const expression = ast.body[0].body[0].argument.arguments[0];
  assert.strictEqual(expression.type, 'BinaryExpression');
  assert.strictEqual(expression.left.type, 'TryExpression');
  assert.strictEqual(expression.right.type, 'TryExpression');
  assert.strictEqual(ast.body[1].body[0].argument.arguments[0].type, 'TryExpression');
});

test('postfix ? outside functions and before another expression gives a caret and tip', () => {
  assert.throws(
    () => parse(fixture('result-outside-function.nile')),
    (error) => /can only be used inside a function/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: return the Result from a function or move \? inside one/.test(error.message),
  );
  assert.throws(
    () => parse(fixture('result-postfix-spacing.nile')),
    (error) => /postfix '\?' cannot be followed by an expression/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: put \? directly after the Result expression/.test(error.message),
  );
});

test('built-in Result variants participate in patterns and reserve their variant names', () => {
  const ast = parse(
    'fn unwrap_result(value: Result[number, string]) -> number:\n'
      + '    match value:\n'
      + '        Ok(number):\n'
      + '            return number\n'
      + '        Err(message):\n'
      + '            return 0',
  );
  assert.deepStrictEqual(ast.body[0].body[0].cases.map((item) => item.pattern.variantName), ['Ok', 'Err']);
  assert.throws(
    () => parse(fixture('result-variant-collision.nile')),
    /variant 'Ok' is defined by both enums 'Result' and 'UserReply'/,
  );
  assert.throws(
    () => parse(fixture('result-type-collision.nile')),
    /duplicate type or enum name 'Result'/,
  );
});

test('Result constructors render readably and equals compares their content', async () => {
  assert.deepStrictEqual(await run(
    'print(Ok(5), Err("oops"), Result.Ok(6), Result.Err("bad"), '
      + 'equals(Ok([1, 2]), Ok([1, 2])), Ok(1) == Ok(1), '
      + 'str(Ok(7)), "interpolated={Err(\'oops\')}")',
  ), [
    'Ok(value=5) Err(error=oops) Ok(value=6) Err(error=bad) true false Ok(value=7) interpolated=Err(error=oops)',
  ]);
});

test('Result helpers support success, failure, unwrapping, defaults, and sync attempts', async () => {
  assert.deepStrictEqual(await run(
    'fn add(a, b):\n'
      + '    return a + b\n'
      + 'fn parse_json(text):\n'
      + '    return from_json(text)\n'
      + 'ok = attempt(add, 2, 3)\n'
      + 'bad = attempt(parse_json, "not json")\n'
      + 'print(is_ok(ok), is_err(bad), unwrap(ok), unwrap_or(bad, 7), starts_with(bad.error, "invalid JSON:"))',
  ), ['true true 5 7 true']);
});

test('postfix ? propagates Err unchanged through nested expressions', async () => {
  assert.deepStrictEqual(await run(
    'fn combine(left: Result[number, string], right: Result[number, string]) -> Result[number, string]:\n'
      + '    return Ok((left? + right?))\n'
      + 'success = combine(Ok(2), Ok(3))\n'
      + 'failure = Err("stop")\n'
      + 'propagated = combine(Ok(2), failure)\n'
      + 'print(success, propagated, failure == propagated)',
  ), ['Ok(value=5) Err(error=stop) true']);
});

test('postfix ? and attempt work in async functions', async () => {
  assert.deepStrictEqual(await run(
    'async fn load():\n'
      + '    return 8\n'
      + 'async fn fail():\n'
      + '    return from_json("not json")\n'
      + 'async fn propagate_failure() -> Result[number, string]:\n'
      + '    return Ok(await attempt(fail)?)\n'
      + 'async fn main() -> Result[number, string]:\n'
      + '    value = await attempt(load)?\n'
      + '    bad = await attempt(fail)\n'
      + '    print(is_err(bad))\n'
      + '    return Ok(value + unwrap_or(bad, 2))\n'
      + 'result = await main()\n'
      + 'propagated = await propagate_failure()\n'
      + 'print(result, is_err(propagated), starts_with(propagated.error, "invalid JSON:"))',
  ), ['true', 'Ok(value=10) true true']);
});

test('unwrap failure reports the Err value at runtime', () => {
  const file = path.join(fixtureDirectory, 'result-unwrap-error.nile');
  const child = spawnSyncNoColor(process.execPath, [cliPath, 'run', file], { encoding: 'utf8' });
  assert.strictEqual(child.status, 1);
  assert.match(child.stderr, /Nile Result error: cannot unwrap Err\(error=missing\)/);
});

test('Result constructor arity is checked and errors clearly at runtime', () => {
  const file = path.join(fixtureDirectory, 'result-constructor-error.nile');
  const child = spawnSyncNoColor(process.execPath, [cliPath, 'run', file], { encoding: 'utf8' });
  assert.strictEqual(child.status, 1);
  assert.match(child.stderr, /Nile enum error: Ok expects 1 value\(s\) but got 0/);
});

test('checker accepts Result returns, ? propagation, helpers, async attempt and exhaustive matches', () => {
  const source = 'fn parse(text: string) -> Result[number, string]:\n'
    + '    return Ok(num(text))\n'
    + 'qualified: Result[number, string] = Result.Ok(1)\n'
    + 'qualified_error: Result[number, string] = Result.Err("failed")\n'
    + 'fn add(text: string) -> Result[number, string]:\n'
    + '    value = parse(text)?\n'
    + '    return Ok(value + 1)\n'
    + 'async fn load(text: string) -> number:\n'
    + '    return num(text)\n'
    + 'async fn main() -> Result[number, string]:\n'
    + '    result: Result[number, string] = await attempt(load, "5")\n'
    + '    match result:\n'
    + '        Ok(value):\n'
    + '            print(unwrap_or(add("4"), value))\n'
    + '        Err(error):\n'
    + '            print(error)\n'
    + '    return result\n'
    + 'fn catch_all(value: Result[number, string]):\n'
    + '    match value:\n'
    + '        Ok(number):\n'
    + '            print(number)\n'
    + '        _:\n'
    + '            print("handled")\n'
    + 'await main()';
  assert.deepStrictEqual(checkSource(source), []);
});

test('checker diagnoses invalid Result returns, propagation, defaults, unwrapping and matches', () => {
  const problems = checkFile(path.join(fixtureDirectory, 'result-errors.nile'));
  const messages = problems.map((problem) => problem.message);
  assert.ok(messages.some((message) => /postfix '\?' requires the enclosing function to return Result/.test(message)));
  assert.ok(messages.some((message) => /postfix '\?' error type expected number but got string/.test(message)));
  assert.ok(messages.some((message) => /return expected Result\[number, string\] but got Result\[string, any\]/.test(message)));
  assert.ok(messages.some((message) => /return expected Result\[number, string\] but got number/.test(message)));
  assert.ok(messages.some((message) => /argument 2 to 'unwrap_or' expected number but got string/.test(message)));
  assert.ok(messages.some((message) => /argument 1 expected Result\[any, any\] but got number/.test(message)));
  assert.ok(messages.some((message) => /function 'Ok' expects 1 argument\(s\) but got 0/.test(message)));
  assert.ok(messages.some((message) => /non-exhaustive match: missing Err/.test(message)));
  assert.ok(messages.some((message) => /expected Result\[string, string\] but got Result\[number, any\]/.test(message)));
  assert.ok(messages.some((message) => /expected Result\[number, number\] but got Result\[any, string\]/.test(message)));
});

test('checked and runtime Result examples have deterministic output', async () => {
  const example = path.join(__dirname, '..', 'examples', 'results.nile');
  const expected = fs.readFileSync(path.join(__dirname, 'expected', 'results.out'), 'utf8').trimEnd().split(/\r?\n/);
  assert.deepStrictEqual(await run(fs.readFileSync(example, 'utf8')), expected);

  const checked = path.join(__dirname, '..', 'examples', 'checked', 'results.nile');
  assert.deepStrictEqual(checkFile(checked), []);
});
