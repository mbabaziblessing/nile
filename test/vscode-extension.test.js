'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const extensionRoot = path.join(__dirname, '../editors/vscode');

function findJsonFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return findJsonFiles(target);
    return entry.name.endsWith('.json') ? [target] : [];
  });
}

test('all VS Code extension JSON files parse', () => {
  const jsonFiles = findJsonFiles(extensionRoot);
  assert.ok(jsonFiles.length > 0);
  for (const file of jsonFiles) {
    assert.doesNotThrow(() => JSON.parse(fs.readFileSync(file, 'utf8')), path.relative(extensionRoot, file));
  }
});

test('extension manifest contributes the Nile language, grammar and snippets', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8'));
  assert.strictEqual(manifest.name, 'nile');
  assert.strictEqual(manifest.displayName, 'Nile');
  assert.strictEqual(manifest.version, '0.1.0');
  assert.strictEqual(manifest.publisher, 'blessdevelopers');
  assert.strictEqual(manifest.engines.vscode, '^1.80.0');
  assert.deepStrictEqual(manifest.categories, ['Programming Languages']);

  const language = manifest.contributes.languages.find((item) => item.id === 'nile');
  assert.deepStrictEqual(language, {
    id: 'nile',
    aliases: ['Nile'],
    extensions: ['.nile'],
    configuration: './language-configuration.json',
  });
  assert.ok(manifest.contributes.grammars.some((item) => item.language === 'nile'
    && item.scopeName === 'source.nile'
    && item.path === './syntaxes/nile.tmLanguage.json'));
  assert.ok(manifest.contributes.snippets.some((item) => item.language === 'nile'
    && item.path === './snippets/nile.json'));

  const snippets = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'snippets/nile.json'), 'utf8'));
  for (const prefix of ['fn', 'class', 'enum', 'match', 'for', 'if', 'import', 'spawn', 'comprehension']) {
    assert.ok(Object.values(snippets).some((snippet) => snippet.prefix === prefix), `missing ${prefix} snippet`);
  }
});

test('TextMate grammar includes every standard-library function', () => {
  const grammar = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'syntaxes/nile.tmLanguage.json'), 'utf8'));
  const builtinPattern = grammar.patterns.find((pattern) => pattern.name === 'support.function.builtin.nile');
  assert.ok(builtinPattern, 'missing built-in function grammar rule');
  const builtinRegex = new RegExp(builtinPattern.match);
  const standardLibrary = fs.readFileSync(path.join(__dirname, '../docs/STDLIB.md'), 'utf8');
  const signatures = Array.from(standardLibrary.matchAll(/^\|\s*`([^`]+)`\s*\|/gm), (match) => match[1]);
  const functions = new Set();
  for (const signature of signatures) {
    for (const part of signature.split('/')) {
      const match = part.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (match) functions.add(match[1]);
    }
  }
  assert.ok(functions.size > 0);
  for (const name of functions) {
    assert.match(`${name}(`, builtinRegex, `missing built-in ${name}`);
  }
});

test('TextMate grammar highlights built-in types after annotations and return arrows', () => {
  const grammar = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'syntaxes/nile.tmLanguage.json'), 'utf8'));
  const typePattern = grammar.patterns.find((pattern) => pattern.name === 'storage.type.builtin.nile');
  assert.ok(typePattern, 'missing built-in type grammar rule');
  const typeRegex = new RegExp(typePattern.match);
  for (const name of ['number', 'string', 'bool', 'none', 'any', 'Result', 'Task']) {
    assert.match(`: ${name}`, typeRegex, `missing annotation highlight for ${name}`);
    assert.match(`-> ${name}`, typeRegex, `missing return-type highlight for ${name}`);
  }
  assert.match('[number', typeRegex);
  assert.match('| string', typeRegex);
});

test('TextMate grammar highlights spawn only when used as a prefix', () => {
  const grammar = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'syntaxes/nile.tmLanguage.json'), 'utf8'));
  const spawnPattern = grammar.patterns.find((pattern) => pattern.name === 'keyword.control.nile'
    && new RegExp(pattern.match).test('spawn fetch_page(url)'));
  assert.ok(spawnPattern, 'missing contextual spawn keyword rule');
  const spawnRegex = new RegExp(spawnPattern.match);
  assert.match('spawn fetch_page(url)', spawnRegex);
  assert.doesNotMatch('spawn = 1', spawnRegex);
});

test('TextMate grammar highlights comprehension clauses as keywords', () => {
  const grammar = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'syntaxes/nile.tmLanguage.json'), 'utf8'));
  const keywordPattern = grammar.patterns.find((pattern) => pattern.name === 'keyword.control.nile'
    && new RegExp(pattern.match).test('for'));
  assert.ok(keywordPattern, 'missing keyword grammar rule');
  const keywordRegex = new RegExp(keywordPattern.match);
  for (const word of ['for', 'in', 'if']) {
    assert.match(`[value ${word} item in items ${word} ready]`, keywordRegex, `missing ${word} keyword`);
  }
});

test('main npm package does not include editors', () => {
  const manifest = require('../package.json');
  assert.ok(!manifest.files.includes('editors'));
  assert.ok(!manifest.files.includes('editors/vscode'));
});
