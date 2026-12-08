'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { compileFile } = require('../src/compiler');

const cliPath = path.join(__dirname, '../src/cli.js');

function makeProject(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nile-modules-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) {
    const filePath = path.join(root, name);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, source);
  }
  return root;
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

test('imports a chain of modules and executes shared dependencies once', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import "./a.nile"\nimport {message} from "./b.nile"\nprint(message)',
    'a.nile': 'import "./b.nile"\nprint("a loaded")',
    'b.nile': 'print("b loaded")\nmessage = "ready"',
  });
  assert.deepStrictEqual(await runBundle(compileFile(path.join(root, 'main.nile'))), [
    'b loaded', 'a loaded', 'ready',
  ]);
});

test('bare imports expose public names but keep underscore names private', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import "./helpers.nile"\nprint(greet("Nile"), answer)',
    'helpers.nile': 'answer = 42\n_secret = "hidden"\nfn greet(name):\n    return "Hello {name}"',
  });
  assert.deepStrictEqual(await runBundle(compileFile(path.join(root, 'main.nile'))), ['Hello Nile 42']);
});

test('selective imports only bind the requested public names', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {greet, pi} from "./helpers.nile"\nprint(greet("Ann"), pi)',
    'helpers.nile': 'pi = 3.14\nunused = 9\nfn greet(name):\n    return "Hi {name}"',
  });
  assert.deepStrictEqual(await runBundle(compileFile(path.join(root, 'main.nile'))), ['Hi Ann 3.14']);
});

test('selective import rejects underscore-private and unknown names', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {_hidden} from "./helpers.nile"',
    'helpers.nile': '_hidden = 1',
  });
  assert.throws(
    () => compileFile(path.join(root, 'main.nile')),
    /main\.nile: Line 1, column 1: module '\.\/helpers\.nile' does not export '_hidden'/,
  );
});

test('reports circular import cycle with all involved module names', (t) => {
  const root = makeProject(t, {
    'a.nile': 'import "./b.nile"',
    'b.nile': 'import "./a.nile"',
  });
  assert.throws(
    () => compileFile(path.join(root, 'a.nile')),
    /Circular import: a\.nile -> b\.nile -> a\.nile/,
  );
});

test('missing module error names the request and importer', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import "./missing.nile"',
  });
  assert.throws(
    () => compileFile(path.join(root, 'main.nile')),
    /Module not found: \.\/missing\.nile \(imported by main\.nile\)/,
  );
});

test('malformed import syntax shows the importer line and a tip', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import helpers',
  });
  assert.throws(
    () => compileFile(path.join(root, 'main.nile')),
    /main\.nile: Line 1, column 1: invalid import[\s\S]*Tip: use one of the supported/,
  );
});

test('compile errors in imported files include the importing file name', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import "./helpers.nile"',
    'helpers.nile': 'if true\n    print(1)',
  });
  assert.throws(
    () => compileFile(path.join(root, 'main.nile')),
    /helpers\.nile: Line 1, column \d+: expected ':' after the if condition[\s\S]*Tip:/,
  );
});

test('module example output matches its saved fixture', async () => {
  const example = path.join(__dirname, '../examples/modules/main.nile');
  const expected = fs.readFileSync(path.join(__dirname, 'expected/modules/main.out'), 'utf8');
  const output = (await runBundle(compileFile(example))).join('\n') + '\n';
  assert.strictEqual(output, expected);
});

test('build emits a standalone JavaScript bundle containing imported modules', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {greet} from "./helpers.nile"\nprint(greet("Build"))',
    'helpers.nile': 'fn greet(name):\n    return "Hello {name}"',
  });
  const mainFile = path.join(root, 'main.nile');
  const build = spawnSync(process.execPath, [cliPath, 'build', mainFile], { encoding: 'utf8' });
  assert.strictEqual(build.status, 0, build.stderr);
  const outputFile = path.join(root, 'main.js');
  assert.ok(fs.existsSync(outputFile));
  const run = spawnSync(process.execPath, [outputFile], { encoding: 'utf8' });
  assert.strictEqual(run.status, 0, run.stderr);
  assert.strictEqual(run.stdout.trim(), 'Hello Build');
});

test('CLI version and help show package version and usage', () => {
  const version = spawnSync(process.execPath, [cliPath, '--version'], { encoding: 'utf8' });
  assert.strictEqual(version.status, 0);
  assert.strictEqual(version.stdout.trim(), 'Nile 0.5.0');

  const help = spawnSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
  assert.strictEqual(help.status, 0);
  assert.match(help.stdout, /Nile 0\.5\.0/);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /--version/);
  assert.match(help.stdout, /--help/);
});
