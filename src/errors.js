'use strict';

class NileDiagnostic extends Error {
  constructor(line, column, message, source, tip) {
    super(formatDiagnostic(line, column, message, source, tip));
    this.name = 'NileDiagnostic';
    this.line = line;
    this.column = column;
    this.diagnosticMessage = message;
    this.tip = tip;
  }
}

function formatDiagnostic(line, column, message, source, tip) {
  const safeLine = Number.isInteger(line) ? line : 1;
  const safeColumn = Number.isInteger(column) && column > 0 ? column : 1;
  const sourceLines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  const sourceLine = sourceLines[safeLine - 1] || '';
  const shownColumn = Math.min(safeColumn, sourceLine.length + 1);
  const caret = ' '.repeat(Math.max(0, shownColumn - 1)) + '^';

  const diagnosticLines = [`Line ${safeLine}, column ${safeColumn}: ${message}`];
  if (sourceLine) diagnosticLines.push(`    ${sourceLine}`, `    ${caret}`);
  if (tip) diagnosticLines.push(`Tip: ${tip}`);
  return diagnosticLines.join('\n');
}

function diagnostic(line, column, message, source, tip) {
  return new NileDiagnostic(line, column, message, source, tip);
}

module.exports = { NileDiagnostic, formatDiagnostic, diagnostic };
