'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { compile } = require('../src/compiler');
const { parse } = require('../src/parser');
const { checkSource } = require('../src/checker');
const { spawnSyncNoColor } = require('../test-support/child-process');

const repositoryRoot = path.join(__dirname, '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');
const fixtures = path.join(__dirname, 'fixtures', 'check-errors');

async function run(source) {
  const output = [];
  const fakeConsole = {
    log: (...args) => output.push(args.join(' ')),
    error: (...args) => output.push(args.join(' ')),
  };
  await new Function('console', 'require', compile(source) + '\nreturn __nile;')(fakeConsole, require);
  return output;
}

test('spawn parses as a prefix call while a variable named spawn stays usable', async () => {
  const ast = parse('spawn = 4\nprint(spawn)\ntask = spawn work(2)');
  assert.strictEqual(ast.body[2].value.type, 'SpawnExpression');
  assert.strictEqual(ast.body[2].value.argument.type, 'CallExpression');
  assert.deepStrictEqual(await run(
    'fn spawn(value):\n'
      + '    return value + 1\n'
      + 'print(spawn(4))',
  ), ['5']);
});

test('spawn requires a call and reports the correct form', () => {
  assert.throws(
    () => parse('task = spawn 4'),
    (error) => /must be followed by a call expression/.test(error.message)
      && /\^/.test(error.message)
      && /Tip: write spawn function_name\(arguments\)/.test(error.message),
  );
});

test('spawn captures synchronous throws until await and tasks work with attempts', async () => {
  assert.deepStrictEqual(await run(
    'fn add(a, b):\n'
      + '    return a + b\n'
      + 'fn fail():\n'
      + '    return unwrap(Err("broken"))\n'
      + 'async fn wait(task):\n'
      + '    return await task\n'
      + 'task = spawn add(2, 3)\n'
      + 'print(await task)\n'
      + 'result = await attempt(wait, spawn fail())\n'
      + 'match result:\n'
      + '    Ok(value):\n'
      + '        print(value)\n'
      + '    Err(message):\n'
      + '        print(message)',
  ), ['5', 'Nile Result error: cannot unwrap Err(error=broken)']);
});

test('a task awaited after other work is not reported as unawaited', async () => {
  const output = await run(
    'fn fail():\n'
      + '    return unwrap(Err("late"))\n'
      + 'async fn wait(task):\n'
      + '    return await task\n'
      + 'task = spawn fail()\n'
      + 'await sleep(20)\n'
      + 'result = await attempt(wait, task)\n'
      + 'print(is_err(result))',
  );
  assert.deepStrictEqual(output, ['true']);
});

test('all preserves input order, all_results captures failures, and race returns the first result', async () => {
  const example = fs.readFileSync(path.join(repositoryRoot, 'examples', 'tasks.nile'), 'utf8');
  const expected = fs.readFileSync(path.join(__dirname, 'expected', 'tasks.out'), 'utf8').trimEnd().split(/\r?\n/);
  assert.deepStrictEqual(await run(example), expected);
});

test('unawaited task failures print a Nile error and identify the spawn line', () => {
  const file = path.join(fixtures, 'task-unawaited-failure.nile');
  const result = spawnSyncNoColor(process.execPath, [cliPath, 'run', file], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  assert.strictEqual(result.status, 1);
  assert.match(result.stderr, /Nile error: task failed: Nile Result error: cannot unwrap Err\(error=broken\)/);
  assert.match(result.stderr, /spawned at line 4/);
  assert.doesNotMatch(result.stderr, /at fail_now/);
});

test('checker understands Task annotations, spawn, await and task collection helpers', () => {
  const source = 'fn get_count() -> number:\n'
    + '    return 3\n'
    + 'async fn get_label() -> string:\n'
    + '    return "nile"\n'
    + 'tasks: list[Task[number]] = [spawn get_count(), spawn get_count()]\n'
    + 'count: number = await spawn get_count()\n'
    + 'values: list[number] = await all(tasks)\n'
    + 'outcomes: list[Result[number, string]] = await all_results(tasks)\n'
    + 'winner: number = await race(tasks)\n'
    + 'pause: Task[none] = sleep(10)\n'
    + 'label: string = await spawn get_label()';
  assert.deepStrictEqual(checkSource(source), []);
});

test('checker reports using a Task as its result and suggests await', () => {
  const source = fs.readFileSync(path.join(fixtures, 'task-not-awaited.nile'), 'utf8');
  const problems = checkSource(source).map((problem) => problem);
  assert.ok(problems.some((problem) => /expected number but got Task\[number\]/.test(problem.message)
    && /use await to get the task result/.test(problem.tip)));
});
