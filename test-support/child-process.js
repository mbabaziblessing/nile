'use strict';

const childProcess = require('node:child_process');

function noColorOptions(options = {}) {
  const env = { ...(options.env || process.env) };
  delete env.FORCE_COLOR;
  env.NO_COLOR = '1';
  return { ...options, env };
}

function spawnSyncNoColor(command, args, options = {}) {
  return childProcess.spawnSync(command, args, noColorOptions(options));
}

module.exports = { noColorOptions, spawnSyncNoColor };
