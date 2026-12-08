#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { compile } = require('./compiler');

const [command, file] = process.argv.slice(2);

function usage() {
  console.log('Nile 0.1.0\n\nUsage:\n  nile run <file.nile>     run a Nile program\n  nile build <file.nile>   compile to JavaScript (writes <file>.js)');
  process.exit(command ? 1 : 0);
}

if (!['run', 'build'].includes(command) || !file) usage();

try {
  const js = compile(fs.readFileSync(file, 'utf8'));
  if (command === 'run') {
    new Function(js)();
  } else {
    const outFile = path.join(path.dirname(file), path.basename(file, '.nile') + '.js');
    fs.writeFileSync(outFile, js);
    console.log('Wrote ' + outFile);
  }
} catch (err) {
  const message = err && err.message ? err.message : String(err);
  console.error('Nile error: ' + message);
  process.exit(1);
}
