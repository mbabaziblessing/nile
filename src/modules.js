'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('./parser');
const { generate, PRELUDE, javascriptIdentifier } = require('./codegen');
const { formatCompileError } = require('./compiler');
const { formatDiagnostic } = require('./errors');

function moduleLabel(filePath, rootDirectory) {
  const relative = path.relative(rootDirectory, filePath);
  return relative || path.basename(filePath);
}

function isNileRequest(request) {
  return request.startsWith('./') || request.startsWith('../') || request.startsWith('/');
}

function parseImports(source, label) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const imports = [];
  const cleanedLines = lines.slice();

  function importError(line, column, message, tip) {
    const formatted = formatDiagnostic(line, column, message, source, tip);
    const error = new Error(`${label}: ${formatted}`);
    error.name = 'NileDiagnostic';
    error.line = line;
    error.column = column;
    error.diagnosticMessage = message;
    error.tip = tip;
    throw error;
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
      if (!isNileRequest(match[2])) {
        importError(
          lineNumber,
          column,
          'external imports need a default or named import',
          'use import name from "package" or import {name} from "package"',
        );
      }
      imports.push({ kind: 'nile', line: lineNumber, request: match[2], names: null });
      cleanedLines[index] = '';
      return;
    }

    match = trimmed.match(/^import\s+\{\s*([A-Za-z_]\w*(?:\s+as\s+[A-Za-z_]\w*)?(?:\s*,\s*[A-Za-z_]\w*(?:\s+as\s+[A-Za-z_]\w*)?)*)?\s*\}\s+from\s+(['"])(.+?)\2\s*$/);
    if (match) {
      const names = match[1] ? match[1].split(',').map((entry) => {
        const parts = entry.trim().match(/^([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?$/);
        return { imported: parts[1], local: parts[2] || parts[1] };
      }) : [];
      imports.push({
        kind: isNileRequest(match[3]) ? 'nile' : 'external',
        form: 'named',
        line: lineNumber,
        request: match[3],
        names,
      });
      cleanedLines[index] = '';
      return;
    }

    match = trimmed.match(/^import\s+([A-Za-z_]\w*)\s+from\s+(['"])(.+?)\2\s*$/);
    if (match) {
      imports.push({
        kind: isNileRequest(match[3]) ? 'nile' : 'external',
        form: 'default',
        line: lineNumber,
        request: match[3],
        names: [{ imported: 'default', local: match[1] }],
      });
      cleanedLines[index] = '';
      return;
    }

    importError(
      lineNumber,
      column,
      'invalid import; use a Nile-file path, a default import, or a named import',
      'use import "./file.nile", import name from "package", or import {name} from "package"',
    );
  });

  return { imports, source: cleanedLines.join('\n') };
}

const EXTERNAL_IMPORT_LOADER = `async function __nile_import_external(specifier, importerPath, importerLabel) {
  var moduleApi = require('module');
  var pathApi = require('path');
  var fsApi = require('fs');
  var importerRequire = moduleApi.createRequire(importerPath);
  if (specifier.indexOf('node:') === 0 || moduleApi.builtinModules.indexOf(specifier) >= 0) {
    try { return importerRequire(specifier); }
    catch (error) {
      throw new Error('Nile import error: could not load "' + specifier + '" imported by ' + importerLabel + ': ' + error.message);
    }
  }

  function findPackageRoot(packageName) {
    var directory = pathApi.dirname(importerPath);
    while (true) {
      var candidate = pathApi.join(directory, 'node_modules', packageName);
      if (fsApi.existsSync(candidate)) return candidate;
      var parent = pathApi.dirname(directory);
      if (parent === directory) return null;
      directory = parent;
    }
  }

  function selectExport(target, subpath, wildcard) {
    if (target === null || target === undefined) return null;
    if (typeof target === 'string') return wildcard === null ? target : target.replace('*', wildcard);
    if (Array.isArray(target)) {
      for (var i = 0; i < target.length; i++) {
        var selected = selectExport(target[i], subpath, wildcard);
        if (selected) return selected;
      }
      return null;
    }
    if (typeof target !== 'object') return null;
    var keys = Object.keys(target);
    var hasSubpaths = keys.some(function (key) { return key.charAt(0) === '.'; });
    if (hasSubpaths) {
      if (Object.prototype.hasOwnProperty.call(target, subpath)) return selectExport(target[subpath], subpath, null);
      for (var j = 0; j < keys.length; j++) {
        var star = keys[j].indexOf('*');
        if (star < 0) continue;
        var prefix = keys[j].slice(0, star);
        var suffix = keys[j].slice(star + 1);
        if (subpath.startsWith(prefix) && subpath.endsWith(suffix)) {
          var value = subpath.slice(prefix.length, subpath.length - suffix.length);
          return selectExport(target[keys[j]], subpath, value);
        }
      }
      return null;
    }
    var conditions = ['import', 'node', 'default'];
    for (var k = 0; k < conditions.length; k++) {
      if (Object.prototype.hasOwnProperty.call(target, conditions[k])) {
        var result = selectExport(target[conditions[k]], subpath, wildcard);
        if (result) return result;
      }
    }
    return null;
  }

  function resolveImportOnlyPackage(request) {
    var parts = request.split('/');
    var packageName = request.charAt(0) === '@' ? parts.slice(0, 2).join('/') : parts[0];
    var packageRoot = findPackageRoot(packageName);
    if (!packageRoot) return { packageName: packageName, found: false, resolved: null };
    var manifest = {};
    try { manifest = JSON.parse(fsApi.readFileSync(pathApi.join(packageRoot, 'package.json'), 'utf8')); } catch (error) {}
    var subpath = request.slice(packageName.length);
    subpath = subpath ? '.' + subpath : '.';
    var target;
    if (Object.prototype.hasOwnProperty.call(manifest, 'exports')) {
      target = selectExport(manifest.exports, subpath, null);
    } else {
      target = subpath === '.' ? (manifest.module || manifest.main || './index.js') : subpath.slice(1);
    }
    if (!target || target.charAt(0) !== '.') {
      return { packageName: packageName, found: true, resolved: null };
    }
    var resolved = pathApi.resolve(packageRoot, target);
    if (fsApi.existsSync(resolved) && fsApi.statSync(resolved).isFile()) {
      return { packageName: packageName, found: true, resolved: resolved };
    }
    return { packageName: packageName, found: true, resolved: null };
  }

  var resolved;
  try {
    resolved = importerRequire.resolve(specifier);
  } catch (error) {
    if (error && (error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED')) {
      var fallback = resolveImportOnlyPackage(specifier);
      if (fallback.resolved) {
        resolved = fallback.resolved;
      } else if (!fallback.found) {
        throw new Error("Nile package '" + fallback.packageName + "' is not installed (imported by " + importerLabel + ").\\nTip: run npm install " + fallback.packageName + " in your project folder.");
      } else {
        throw new Error('Nile import error: package "' + fallback.packageName + '" does not export "' + specifier.slice(fallback.packageName.length) + '" (imported by ' + importerLabel + ')');
      }
    } else {
      throw new Error('Nile import error: could not resolve "' + specifier + '" imported by ' + importerLabel + ': ' + error.message);
    }
  }

  try {
    return importerRequire(resolved);
  } catch (error) {
    if (error && (error.code === 'ERR_REQUIRE_ESM' || error.code === 'ERR_REQUIRE_ASYNC_MODULE')) {
      try {
        return await import(require('url').pathToFileURL(resolved).href);
      } catch (importError) {
        throw new Error('Nile import error: could not load "' + specifier + '" imported by ' + importerLabel + ': ' + importError.message);
      }
    }
    throw new Error('Nile import error: could not load "' + specifier + '" imported by ' + importerLabel + ': ' + error.message);
  }
}
`;

function publicNames(ast) {
  const names = new Set();
  function visit(statements) {
    for (const statement of statements) {
      if (statement.type === 'FunctionDeclaration' && !statement.name.startsWith('_')) {
        names.add(statement.name);
      } else if (statement.type === 'ClassDeclaration' && !statement.name.startsWith('_')) {
        names.add(statement.name);
      } else if ((statement.type === 'TypeDeclaration' || statement.type === 'EnumDeclaration')
          && !statement.name.startsWith('_')) {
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

function compileFile(entryFile, options = {}) {
  const rootFile = path.resolve(entryFile);
  const rootDirectory = path.dirname(rootFile);
  const packageBase = options.packageBase ? path.resolve(options.packageBase) : null;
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
      classes: [],
      enums: [],
    };
    records.set(absolute, record);
    active.push(absolute);

    try {
      const parsed = parseImports(source, label);
      for (const imported of parsed.imports) {
        if (imported.kind === 'nile' && !imported.request.endsWith('.nile')) {
          const error = formatDiagnostic(
            imported.line,
            1,
            'Nile module imports must end in .nile',
            source,
            'use a relative path to a .nile file',
          );
          throw new Error(`${label}: ${error}`);
        }
        if (imported.kind === 'external') {
          record.imports.push({ ...imported });
          continue;
        }

        const target = path.resolve(path.dirname(absolute), imported.request);
        const dependency = visit(target, {
          request: imported.request,
          importer: label,
        });
        if (imported.names) {
          for (const name of imported.names) {
            if (!dependency.names.includes(name.imported)) {
              const error = formatDiagnostic(
                imported.line,
                1,
                `module '${imported.request}' does not export '${name.imported}'`,
                source,
                'import a public name declared at the top level of the module',
              );
              throw new Error(`${label}: ${error}`);
            }
          }
        } else {
          imported.names = dependency.names.map((name) => ({ imported: name, local: name }));
        }
        record.imports.push({ ...imported, dependency });
      }

      const importedEnums = [];
      const importedVariantOwners = new Map();
      for (const imported of record.imports) {
        if (imported.kind !== 'nile') continue;
        for (const name of imported.names || []) {
          const enumInfo = imported.dependency.enums.find((item) => item.name === name.imported);
          if (!enumInfo) continue;
          importedEnums.push({
            enumName: enumInfo.name,
            localName: name.local,
            owner: enumInfo.owner,
            variants: enumInfo.variants,
          });
          for (const variant of enumInfo.variants) {
            const previous = importedVariantOwners.get(variant.name);
            if (previous && previous.owner !== enumInfo.owner) {
              const error = formatDiagnostic(
                imported.line,
                1,
                `variant '${variant.name}' is defined by both enums '${previous.enumName}' and '${enumInfo.name}'`,
                source,
                'rename or import only one of the enums that defines this variant',
              );
              throw new Error(`${label}: ${error}`);
            }
            importedVariantOwners.set(variant.name, {
              enumName: enumInfo.name,
              owner: enumInfo.owner,
            });
          }
        }
      }

      try {
        record.ast = parse(parsed.source, { enums: importedEnums });
      } catch (error) {
        throw new Error(`${label}: ${formatCompileError(error, parsed.source)}`);
      }
      record.names = publicNames(record.ast);
      record.classes = record.ast.body
        .filter((statement) => statement.type === 'ClassDeclaration')
        .map((statement) => statement.name);
      record.enums = record.ast.body
        .filter((statement) => statement.type === 'EnumDeclaration')
        .map((statement) => ({
          name: statement.name,
          owner: `${label}::${statement.name}`,
          variants: statement.variants.map((variant) => ({
            name: variant.name,
            fields: variant.fields.map((field) => ({ name: field.name })),
          })),
        }));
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
    const importedClasses = new Set();
    const importStatements = record.imports.map((item, index) => {
      const binding = `__nile_import_${index}`;
      const lines = item.kind === 'nile'
        ? [`var ${binding} = await __nile_load(${JSON.stringify(item.dependency.id)}, __nile_chain);`]
        : [`var ${binding} = await __nile_import_external(${JSON.stringify(item.request)}, ${JSON.stringify(packageBase || record.filePath)}, ${JSON.stringify(record.label)});`];
      for (const name of item.names || []) {
        importedNames.add(name.local);
        if (item.kind === 'nile' && item.dependency.classes.includes(name.imported)) {
          importedClasses.add(name.local);
        }
        if (item.kind === 'external' && name.imported === 'default') {
          lines.push(`var ${name.local} = ${binding} != null && Object.prototype.hasOwnProperty.call(${binding}, "default") ? ${binding}.default : ${binding};`);
        } else {
          if (item.kind === 'external') {
            const missingExport = `Nile import error: named export '${name.imported}' was not found in '${item.request}' (imported by ${record.label})`;
            lines.push(`if (!Object.prototype.hasOwnProperty.call(${binding}, ${JSON.stringify(name.imported)})) throw new Error(${JSON.stringify(missingExport)});`);
          }
          lines.push(`var ${name.local} = ${binding}[${JSON.stringify(name.imported)}];`);
        }
        if (item.kind === 'nile') {
          const enumInfo = item.dependency.enums.find((candidate) => candidate.name === name.imported);
          if (enumInfo) {
            for (const variant of enumInfo.variants) {
              importedNames.add(variant.name);
              lines.push(`var ${variant.name} = ${name.local}[${JSON.stringify(variant.name)}];`);
            }
          }
        }
      }
      return lines.join('\n');
    });

    let body;
    try {
      body = generate(record.ast, record.source, Array.from(importedNames), Array.from(importedClasses));
    } catch (error) {
      throw new Error(`${record.label}: ${formatCompileError(error, record.source)}`);
    }

    const exports = record.names
      .map((name) => `${JSON.stringify(name)}: ${javascriptIdentifier(name, record.ast, importedNames)}`)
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
    + EXTERNAL_IMPORT_LOADER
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
    + 'var __nile = __main().then(function () {\n'
    + '  __nile_report_unobserved_tasks();\n'
    + '}).catch(function (e) {\n'
    + '  __nile_report_unobserved_tasks();\n'
    + "  var why = e && e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '';\n"
    + "  console.error('Nile error: ' + (e && e.message ? e.message : e) + why);\n"
    + '  process.exitCode = 1;\n'
    + '});\n';
}

module.exports = { compileFile, parseImports };
