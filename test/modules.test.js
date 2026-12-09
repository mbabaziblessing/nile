'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { compileFile } = require('../src/compiler');
const packageVersion = require('../package.json').version;
const { spawnSyncNoColor } = require('../test-support/child-process');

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

test('imports CommonJS and ESM packages with default, named, and renamed imports', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {greet as nileGreet} from "./helpers.nile"\n'
      + 'import common from "fake-common"\n'
      + 'import {greet as commonGreet} from "fake-common"\n'
      + 'import modern from "fake-esm"\n'
      + 'import {message as esmMessage} from "fake-esm"\n'
      + 'print(nileGreet("Nile"), common.kind, commonGreet("Nile"), modern.kind, esmMessage)',
    'helpers.nile': 'fn greet(name):\n    return "Hello {name}"',
    'node_modules/fake-common/package.json': '{"name":"fake-common","version":"1.0.0","main":"index.js"}',
    'node_modules/fake-common/index.js': "module.exports = { kind: 'commonjs', greet: function (name) { return 'Hi ' + name; } };",
    'node_modules/fake-esm/package.json': '{"name":"fake-esm","version":"1.0.0","type":"module","exports":{"import":"./index.js"}}',
    'node_modules/fake-esm/index.js': 'const messageText = await Promise.resolve("ESM named");\n'
      + 'export default { kind: "esm" };\n'
      + 'export const message = messageText;',
  });
  assert.deepStrictEqual(await runBundle(compileFile(path.join(root, 'main.nile'))), [
    'Hello Nile commonjs Hi Nile esm ESM named',
  ]);
});

test('imports Node built-ins as default and named exports', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import path from "node:path"\n'
      + 'import {createHash as hash} from "node:crypto"\n'
      + 'print(path.basename("/x/y/file.txt"), hash("sha256").update("nile").digest("hex"))',
  });
  assert.deepStrictEqual(await runBundle(compileFile(path.join(root, 'main.nile'))), [
    'file.txt 50de90d0bd0f777a5682f0362a4de201e96e15d89a5757d8428f194c3832f870',
  ]);
});

test('resolves npm packages from the folder of the importing Nile file', async (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {message} from "./feature/entry.nile"\nprint(message)',
    'feature/entry.nile': 'import label from "feature-only-package"\nmessage = label',
    'feature/node_modules/feature-only-package/package.json': '{"name":"feature-only-package","version":"1.0.0","main":"index.js"}',
    'feature/node_modules/feature-only-package/index.js': "module.exports = 'found beside importer';",
  });
  assert.deepStrictEqual(await runBundle(compileFile(path.join(root, 'main.nile'))), [
    'found beside importer',
  ]);
});

test('missing packages name the importer and suggest npm install', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import absent from "not-installed-nile-package"',
  });
  const run = spawnSyncNoColor(process.execPath, [cliPath, 'run', path.join(root, 'main.nile')], { encoding: 'utf8' });
  const output = run.stdout + run.stderr;
  assert.strictEqual(run.status, 1);
  assert.match(output, /not-installed-nile-package/);
  assert.match(output, /main\.nile/);
  assert.match(output, /Tip: run npm install not-installed-nile-package in your project folder\./);
  assert.doesNotMatch(output, /at __nile|at Object\./);
});

test('missing named exports show the requested name and importer', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {absent} from "fake-common"',
    'node_modules/fake-common/package.json': '{"name":"fake-common","version":"1.0.0","main":"index.js"}',
    'node_modules/fake-common/index.js': 'module.exports = { present: true };',
  });
  const run = spawnSyncNoColor(process.execPath, [cliPath, 'run', path.join(root, 'main.nile')], { encoding: 'utf8' });
  const output = run.stdout + run.stderr;
  assert.strictEqual(run.status, 1);
  assert.match(output, /named export 'absent' was not found/);
  assert.match(output, /main\.nile/);
  assert.doesNotMatch(output, /at __nile|at Object\./);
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
    /main\.nile: Line 1, column 1: invalid import[\s\S]*Tip: use import/,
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
  const build = spawnSyncNoColor(process.execPath, [cliPath, 'build', mainFile], { encoding: 'utf8' });
  assert.strictEqual(build.status, 0, build.stderr);
  const outputFile = path.join(root, 'main.js');
  assert.ok(fs.existsSync(outputFile));
  const run = spawnSyncNoColor(process.execPath, [outputFile], { encoding: 'utf8' });
  assert.strictEqual(run.status, 0, run.stderr);
  assert.strictEqual(run.stdout.trim(), 'Hello Build');
});

test('built bundles load npm packages installed beside the output file', (t) => {
  const root = makeProject(t, {
    'main.nile': 'import {message} from "fake-build-package"\nprint(message)',
    'node_modules/fake-build-package/package.json': '{"name":"fake-build-package","version":"1.0.0","main":"index.js"}',
    'node_modules/fake-build-package/index.js': "exports.message = 'built package';",
  });
  const mainFile = path.join(root, 'main.nile');
  const build = spawnSyncNoColor(process.execPath, [cliPath, 'build', mainFile], { encoding: 'utf8' });
  assert.strictEqual(build.status, 0, build.stderr);
  const run = spawnSyncNoColor(process.execPath, [path.join(root, 'main.js')], { encoding: 'utf8' });
  assert.strictEqual(run.status, 0, run.stderr);
  assert.strictEqual(run.stdout.trim(), 'built package');
});

test('CLI version and help show package version and usage', () => {
  const versionResult = spawnSyncNoColor(process.execPath, [cliPath, '--version'], { encoding: 'utf8' });
  assert.strictEqual(versionResult.status, 0);
  assert.strictEqual(versionResult.stdout.trim(), `Nile ${packageVersion}`);

  const help = spawnSyncNoColor(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
  assert.strictEqual(help.status, 0);
  assert.ok(help.stdout.includes(`Nile ${packageVersion}`));
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /--version/);
  assert.match(help.stdout, /--help/);
  assert.match(help.stdout, /nile check <file\.nile>/);
  assert.match(help.stdout, /nile check --json <file>/);
  assert.match(help.stdout, /nile run --check <file>/);
});
