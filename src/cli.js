#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { compileFile } = require('./compiler');
const { checkFile } = require('./checker');
const { version } = require('../package.json');

const args = process.argv.slice(2);
const [command, file] = args;

function usage() {
  console.log(`Nile ${version}

Usage:
  nile --version           show the Nile version
  nile --help              show this help
  nile run <file.nile>     run a Nile program
  nile run --check <file>  check a Nile program before running it
  nile check <file.nile>   check a Nile program without running it
  nile check --json <file> print diagnostics as JSON
  nile build <file.nile>   compile to JavaScript (writes <file>.js)`);
}

function printCheckResult(problems, filename) {
  for (const problem of problems) {
    const formatted = problem.formatted || problem.message;
    const prefix = problem.filename && formatted.startsWith(problem.filename + ':')
      ? ''
      : (problem.filename || filename) + ': ';
    console.error(prefix + formatted);
  }
  if (problems.length === 0) {
    console.log('No problems found.');
    return true;
  }
  const noun = problems.length === 1 ? 'problem' : 'problems';
  const fileCount = new Set(problems.map((problem) => problem.file || problem.filename || filename)).size;
  console.error(`Found ${problems.length} ${noun} in ${fileCount} ${fileCount === 1 ? 'file' : 'files'}.`);
  return false;
}

if (command === '--version' || command === '-v') {
  console.log(`Nile ${version}`);
  process.exit(0);
}
if (command === '--help' || command === '-h') {
  usage();
  process.exit(0);
}
const runWithCheck = command === 'run' && file === '--check';
const targetFile = runWithCheck ? args[2] : file;
if (command === 'check') {
  const jsonMode = file === '--json';
  const checkTarget = jsonMode ? args[2] : file;
  if (!checkTarget) {
    usage();
    process.exit(1);
  }
  const problems = checkFile(checkTarget);
  if (jsonMode) {
    console.log(JSON.stringify(problems.map((problem) => ({
      file: problem.file || problem.filename || checkTarget,
      line: problem.line || 1,
      column: problem.column || 1,
      message: problem.message,
      tip: problem.tip || '',
    }))));
    if (problems.length) process.exit(1);
    process.exit(0);
  }
  if (!printCheckResult(problems, checkTarget)) process.exit(1);
  process.exit(0);
}
if (!['run', 'build'].includes(command) || !targetFile) {
  usage();
  process.exit(command ? 1 : 0);
}

try {
  if (runWithCheck) {
    const problems = checkFile(targetFile);
    if (!printCheckResult(problems, targetFile)) process.exit(1);
  }
  const outFile = path.join(path.dirname(targetFile), path.basename(targetFile, '.nile') + '.js');
  const options = command === 'build' ? { packageBase: path.resolve(outFile) } : {};
  const js = compileFile(path.resolve(targetFile), options);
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
