'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('./parser');
const { generate, PRELUDE } = require('./codegen');
const { formatCompileError } = require('./compiler');
const { formatDiagnostic } = require('./errors');

function moduleLabel(filePath, rootDirectory) {
  const relative = path.relative(rootDirectory, filePath);
  return relative || path.basename(filePath);
}

function parseImports(source, label) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const imports = [];
  const cleanedLines = lines.slice();

  function importError(line, column, message, tip) {
    throw new Error(`${label}: ${formatDiagnostic(line, column, message, source, tip)}`);
  }

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!/^import\b/.test(trimmed)) return;
    const lineNumber = index + 1;
    const column = line.length - line.trimStart().length + 1;
    if (column !== 1) {
      importError(lineNumber, column, 'imports must be at the top level', 'move the import to the start of the file');
    }

    let match = trimmed.match(/^import\s+(['"])(.+?)\1\s*$/);
    if (match) {
      imports.push({ line: lineNumber, request: match[2], names: null });
      cleanedLines[index] = '';
      return;
    }

    match = trimmed.match(/^import\s+\{\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)?\s*\}\s+from\s+(['"])(.+?)\2\s*$/);
    if (match) {
      const names = match[1] ? match[1].split(',').map((name) => name.trim()) : [];
      imports.push({ line: lineNumber, request: match[3], names });
      cleanedLines[index] = '';
      return;
    }

    importError(
      lineNumber,
      column,
      'invalid import; use import "./file.nile" or import {name} from "./file.nile"',
      'use one of the supported Nile-file import forms',
    );
  });

  return { imports, source: cleanedLines.join('\n') };
}

function publicNames(ast) {
  const names = new Set();
  function visit(statements) {
    for (const statement of statements) {
      if (statement.type === 'FunctionDeclaration' && !statement.name.startsWith('_')) {
        names.add(statement.name);
      } else if (statement.type === 'Assignment') {
        if (statement.name && !statement.name.startsWith('_')) names.add(statement.name);
      } else if (statement.type === 'ForStatement') {
        if (!statement.name.startsWith('_')) names.add(statement.name);
        visit(statement.body);
      } else if (statement.type === 'WhileStatement') {
        visit(statement.body);
      } else if (statement.type === 'IfStatement') {
        visit(statement.consequent);
        for (const branch of statement.elifs) visit(branch.consequent);
        if (statement.alternate) visit(statement.alternate);
      }
    }
  }
  visit(ast.body);
  return Array.from(names);
}

function compileFile(entryFile) {
  const rootFile = path.resolve(entryFile);
  const rootDirectory = path.dirname(rootFile);
  const records = new Map();
  const active = [];
  let nextId = 0;

  function visit(filePath, requestFrom) {
    const absolute = path.resolve(filePath);
    const cycleAt = active.indexOf(absolute);
    if (cycleAt >= 0) {
      const cycle = active.slice(cycleAt).concat(absolute)
        .map((item) => moduleLabel(item, rootDirectory));
      throw new Error(`Circular import: ${cycle.join(' -> ')}`);
    }
    if (records.has(absolute)) return records.get(absolute);

    const label = moduleLabel(absolute, rootDirectory);
    let source;
    try {
      source = fs.readFileSync(absolute, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (requestFrom) {
        throw new Error(`Module not found: ${requestFrom.request} (imported by ${requestFrom.importer})`);
      }
      throw new Error(`Nile file not found: ${label}`);
    }

    const record = {
      id: `m${nextId++}`,
      filePath: absolute,
      label,
      source,
      ast: null,
      imports: [],
      names: [],
    };
    records.set(absolute, record);
    active.push(absolute);

    try {
      const parsed = parseImports(source, label);
      try {
        record.ast = parse(parsed.source);
      } catch (error) {
        throw new Error(`${label}: ${formatCompileError(error, parsed.source)}`);
      }
      record.names = publicNames(record.ast);
      for (const imported of parsed.imports) {
        if (!imported.request.endsWith('.nile')) {
          const error = formatDiagnostic(
            imported.line,
            1,
            'Nile module imports must end in .nile',
            source,
            'use a relative path to a .nile file',
          );
          throw new Error(`${label}: ${error}`);
        }
        const target = path.resolve(path.dirname(absolute), imported.request);
        const dependency = visit(target, {
          request: imported.request,
          importer: label,
        });
        if (imported.names) {
          for (const name of imported.names) {
            if (!dependency.names.includes(name)) {
              const error = formatDiagnostic(
                imported.line,
                1,
                `module '${imported.request}' does not export '${name}'`,
                source,
                'import a public name declared at the top level of the module',
              );
              throw new Error(`${label}: ${error}`);
            }
          }
        } else {
          imported.names = dependency.names.slice();
        }
        record.imports.push({ ...imported, dependency });
      }
    } catch (error) {
      records.delete(absolute);
      throw error;
    } finally {
      active.pop();
    }

    return record;
  }

  const root = visit(rootFile, null);
  const ordered = Array.from(records.values());
  const moduleSources = ordered.map((record) => {
    const importedNames = new Set();
    const importStatements = record.imports.map((item, index) => {
      const binding = `__nile_import_${index}`;
      const lines = [
        `var ${binding} = await __nile_load(${JSON.stringify(item.dependency.id)}, __nile_chain);`,
      ];
      for (const name of item.names) {
        importedNames.add(name);
        lines.push(`var ${name} = ${binding}[${JSON.stringify(name)}];`);
      }
      return lines.join('\n');
    });

    let body;
    try {
      body = generate(record.ast, record.source, Array.from(importedNames));
    } catch (error) {
      throw new Error(`${record.label}: ${formatCompileError(error, record.source)}`);
    }

    const exports = record.names
      .map((name) => `${JSON.stringify(name)}: ${name}`)
      .join(', ');
    const inner = [...importStatements, body].filter(Boolean).join('\n');
    return `${JSON.stringify(record.id)}: async function (__nile_chain) {\n`
      + '  try {\n'
      + inner.split('\n').map((line) => '    ' + line).join('\n') + '\n'
      + `    return { ${exports} };\n`
      + '  } catch (error) {\n'
      + `    if (error && !error.__nileFile) { error.message = ${JSON.stringify(record.label + ': ')} + (error.message || String(error)); error.__nileFile = true; }\n`
      + '    throw error;\n'
      + '  }\n'
      + '}';
  });

  return PRELUDE
    + 'var __nile_modules = {\n' + moduleSources.map((source) => '  ' + source.replace(/\n/g, '\n  ')).join(',\n') + '\n};\n'
    + 'var __nile_module_cache = Object.create(null);\n'
    + 'function __nile_load(id, chain) {\n'
    + '  if (Object.prototype.hasOwnProperty.call(__nile_module_cache, id)) return __nile_module_cache[id];\n'
    + '  var nextChain = chain.concat(id);\n'
    + '  var task = __nile_modules[id](nextChain);\n'
    + '  __nile_module_cache[id] = task;\n'
    + '  return task;\n'
    + '}\n'
    + 'async function __main() {\n'
    + `  await __nile_load(${JSON.stringify(root.id)}, []);\n`
    + '}\n'
    + 'var __nile = __main().catch(function (e) {\n'
    + "  var why = e && e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '';\n"
    + "  console.error('Nile error: ' + (e && e.message ? e.message : e) + why);\n"
    + '  process.exitCode = 1;\n'
    + '});\n';
}

module.exports = { compileFile };
