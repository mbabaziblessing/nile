#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { compileFile } = require('./compiler');
const { version } = require('../package.json');

const args = process.argv.slice(2);
const [command, file] = args;

function usage() {
  console.log(`Nile ${version}

Usage:
  nile --version           show the Nile version
  nile --help              show this help
  nile run <file.nile>     run a Nile program
  nile build <file.nile>   compile to JavaScript (writes <file>.js)`);
}

if (command === '--version' || command === '-v') {
  console.log(`Nile ${version}`);
  process.exit(0);
}
if (command === '--help' || command === '-h') {
  usage();
  process.exit(0);
}
if (!['run', 'build'].includes(command) || !file) {
  usage();
  process.exit(command ? 1 : 0);
}

try {
  const outFile = path.join(path.dirname(file), path.basename(file, '.nile') + '.js');
  const options = command === 'build' ? { packageBase: path.resolve(outFile) } : {};
  const js = compileFile(path.resolve(file), options);
  if (command === 'run') {
    new Function('require', js)(require);
  } else {
    fs.writeFileSync(outFile, js);
    console.log('Wrote ' + outFile);
  }
} catch (err) {
  const message = err && err.message ? err.message : String(err);
  console.error('Nile error: ' + message);
  process.exit(1);
}
