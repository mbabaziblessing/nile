'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('./parser');
const { formatCompileError } = require('./compiler');
const { formatDiagnostic } = require('./errors');
const { parseImports } = require('./modules');
const {
  stdlibTypes,
  stdlibValues,
  any,
  number,
  string,
  bool,
  none,
  task,
  result,
} = require('./stdlib-types');

const javascriptGlobals = new Set([
  'console', 'Math', 'JSON', 'Date', 'Object', 'Array', 'Number', 'String',
  'Boolean', 'Promise', 'process', 'URL', 'URLSearchParams', 'setTimeout',
  'clearTimeout', 'setInterval', 'clearInterval', 'fetch', 'Error', 'TypeError',
  'RangeError', 'Map', 'Set', 'Symbol', 'RegExp', 'Buffer', 'NaN', 'Infinity',
  'globalThis', 'require', 'module', '__dirname', '__filename', 'Intl',
  'BigInt', 'WeakMap', 'WeakSet', 'Proxy', 'Reflect', 'encodeURI',
  'encodeURIComponent', 'decodeURI', 'decodeURIComponent', 'isNaN',
  'parseInt', 'parseFloat', 'queueMicrotask', 'structuredClone',
]);

function isAny(type) {
  return !type || type.kind === 'any';
}

function isResultType(type) {
  return type && type.kind === 'enum' && type.identity === 'nile::Result';
}

function resultArguments(type) {
  return isResultType(type) ? type.typeArguments || [any, any] : [any, any];
}

function resultEnumOf(type) {
  if (isResultType(type)) return type;
  return type && type.kind === 'enumValue' && isResultType(type.enumType) ? type.enumType : null;
}

function unionOf(types) {
  const flattened = [];
  for (const type of types) {
    if (!type || type.kind === 'any') return any;
    for (const member of type.kind === 'union' ? type.members : [type]) {
      if (!flattened.some((existing) => sameType(existing, member))) flattened.push(member);
    }
  }
  if (!flattened.length) return any;
  return flattened.length === 1 ? flattened[0] : { kind: 'union', members: flattened };
}

function sameType(left, right) {
  if (left === right) return true;
  if (!left || !right || left.kind !== right.kind) return false;
  if (left.kind === 'list') return sameType(left.item, right.item);
  if (left.kind === 'task') return sameType(left.value, right.value);
  if (left.kind === 'map') return sameType(left.value, right.value);
  if (left.kind === 'union') {
    return left.members.length === right.members.length
      && left.members.every((member) => right.members.some((candidate) => sameType(member, candidate)));
  }
  if (left.kind === 'object') {
    const leftKeys = Object.keys(left.fields);
    const rightKeys = Object.keys(right.fields);
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right.fields, key)
        && sameType(left.fields[key], right.fields[key]));
  }
  if (left.kind === 'function') return left.parameters.length === right.parameters.length;
  if (['record', 'enum', 'class', 'instance', 'enumValue'].includes(left.kind)) {
    if (left.identity !== right.identity) return false;
    if (left.kind === 'enumValue' && left.variant.name !== right.variant.name) return false;
    if (left.kind === 'enum' && isResultType(left) && isResultType(right)) {
      return resultArguments(left).every((argument, index) => sameType(argument, resultArguments(right)[index]));
    }
    return true;
  }
  if (left.kind === 'typevar') return left.name === right.name;
  return true;
}

function classIsOrExtends(classType, expectedClass) {
  const seen = new Set();
  for (let current = classType; current && !seen.has(current); current = current.parent) {
    if (current === expectedClass) return true;
    seen.add(current);
  }
  return false;
}

function fieldsFor(type) {
  if (type.kind === 'object') return type.fields;
  if (type.kind === 'record') return type.fields;
  if (type.kind === 'instance') {
    const hierarchy = [];
    for (let current = type.classType; current; current = current.parent) hierarchy.unshift(current);
    const fields = new Map();
    for (const classType of hierarchy) {
      for (const [name, field] of classType.fields) fields.set(name, field);
    }
    return fields;
  }
  return null;
}

function iterableItem(type) {
  if (!type || type.kind === 'any') return { item: any, valid: true };
  if (type.kind === 'list') return { item: type.item, valid: true };
  if (type.kind === 'string') return { item: string, valid: true };
  if (type.kind === 'union') {
    const members = type.members.map(iterableItem);
    if (members.some((member) => !member.valid)) return { item: any, valid: false };
    return { item: unionOf(members.map((member) => member.item)), valid: true };
  }
  return { item: any, valid: false };
}

function compatible(actual, expected) {
  if (isAny(actual) || isAny(expected)) return true;
  if (actual.kind === 'union') {
    return actual.members.every((member) => compatible(member, expected));
  }
  if (expected.kind === 'union') return expected.members.some((member) => compatible(actual, member));
  if (actual.kind === 'none') return expected.kind === 'none';
  if (expected.kind === 'enum' && ['enumValue', 'enum'].includes(actual.kind)) {
    const actualEnum = actual.kind === 'enumValue' ? actual.enumType : actual;
    if (actualEnum.identity !== expected.identity) return false;
    if (isResultType(expected) && isResultType(actualEnum)) {
      return resultArguments(actualEnum).every((argument, index) => compatible(argument, resultArguments(expected)[index]));
    }
    return true;
  }
  if (expected.kind === 'record' && actual.kind === 'record') return actual === expected;
  if (expected.kind === 'instance' && actual.kind === 'instance') {
    return classIsOrExtends(actual.classType, expected.classType);
  }
  if (expected.kind === 'map' && actual.kind === 'object') {
    return Object.values(actual.fields).every((value) => compatible(value, expected.value));
  }
  if (expected.kind === 'map' && actual.kind === 'map') return compatible(actual.value, expected.value);
  if (expected.kind === 'object' && ['record', 'instance'].includes(actual.kind)) {
    const fields = fieldsFor(actual);
    return Object.entries(expected.fields).every(([name, expectedType]) => (
      fields.has(name) && compatible(fields.get(name).type, expectedType)
    ));
  }
  if (actual.kind !== expected.kind) return false;
  if (actual.kind === 'list') return compatible(actual.item, expected.item);
  if (actual.kind === 'task') return compatible(actual.value, expected.value);
  if (actual.kind === 'map') return compatible(actual.value, expected.value);
  if (actual.kind === 'object') {
    return Object.entries(expected.fields).every(([name, expectedType]) => (
      Object.prototype.hasOwnProperty.call(actual.fields, name)
        && compatible(actual.fields[name], expectedType)
    ));
  }
  if (actual.kind === 'function') return actual.parameters.length === expected.parameters.length;
  return true;
}

function displayType(type) {
  if (isAny(type)) return 'any';
  if (type.kind === 'list') return `list[${displayType(type.item)}]`;
  if (type.kind === 'task') return `Task[${displayType(type.value)}]`;
  if (type.kind === 'map') return `map[string, ${displayType(type.value)}]`;
  if (type.kind === 'union') return type.members.map(displayType).join(' | ');
  if (type.kind === 'object') return 'object';
  if (type.kind === 'function') return `function with ${type.parameters.length} parameter(s)`;
  if (isResultType(type)) {
    return `Result[${resultArguments(type).map(displayType).join(', ')}]`;
  }
  if (type.kind === 'instance') return type.classType.name;
  if (type.kind === 'enumValue') return isResultType(type.enumType) ? displayType(type.enumType) : type.enumType.name;
  if (type.kind === 'record' || type.kind === 'enum' || type.kind === 'class') return type.name;
  if (type.kind === 'typevar') return type.name;
  return type.kind;
}

function mismatchTip(actual, expected, fallback) {
  if (actual && actual.kind === 'task' && (!expected || expected.kind !== 'task')) {
    return 'use await to get the task result';
  }
  return fallback;
}

function substituteType(type, substitutions) {
  if (!type) return any;
  if (type.kind === 'typevar') return substitutions.get(type.name) || any;
  if (type.kind === 'list') return { kind: 'list', item: substituteType(type.item, substitutions) };
  if (type.kind === 'task') return task(substituteType(type.value, substitutions));
  if (isResultType(type)) {
    const [value, error] = resultArguments(type);
    return result(substituteType(value, substitutions), substituteType(error, substitutions));
  }
  if (type.kind === 'map') {
    return {
      kind: 'map',
      key: substituteType(type.key, substitutions),
      value: substituteType(type.value, substitutions),
    };
  }
  if (type.kind === 'union') return unionOf(type.members.map((member) => substituteType(member, substitutions)));
  if (type.kind === 'object') {
    const fields = {};
    for (const [name, fieldType] of Object.entries(type.fields)) fields[name] = substituteType(fieldType, substitutions);
    return { kind: 'object', fields };
  }
  if (type.kind === 'function') {
    return {
      kind: 'function',
      parameters: type.parameters.map((parameter) => substituteType(parameter, substitutions)),
      result: substituteType(type.result, substitutions),
    };
  }
  return type;
}

function inferTypeVariables(expected, actual, substitutions) {
  if (!expected || !actual || isAny(actual)) return;
  if (expected.kind === 'union') {
    const candidates = expected.members.filter((member) => (
      member.kind === 'typevar' || compatible(actual, member)
    ));
    for (const member of candidates) inferTypeVariables(member, actual, substitutions);
    return;
  }
  if (actual.kind === 'union') {
    for (const member of actual.members) inferTypeVariables(expected, member, substitutions);
    return;
  }
  if (expected.kind === 'typevar') {
    const existing = substitutions.get(expected.name);
    substitutions.set(expected.name, existing ? unionOf([existing, actual]) : actual);
    return;
  }
  if (expected.kind === 'list' && actual.kind === 'list') {
    inferTypeVariables(expected.item, actual.item, substitutions);
  } else if (expected.kind === 'task' && actual.kind === 'task') {
    inferTypeVariables(expected.value, actual.value, substitutions);
  } else if (isResultType(expected) && isResultType(actual)) {
    const expectedArguments = resultArguments(expected);
    const actualArguments = resultArguments(actual);
    inferTypeVariables(expectedArguments[0], actualArguments[0], substitutions);
    inferTypeVariables(expectedArguments[1], actualArguments[1], substitutions);
  } else if (expected.kind === 'map' && actual.kind === 'map') {
    inferTypeVariables(expected.value, actual.value, substitutions);
  } else if (expected.kind === 'object' && actual.kind === 'object') {
    for (const [name, expectedField] of Object.entries(expected.fields)) {
      if (Object.prototype.hasOwnProperty.call(actual.fields, name)) {
        inferTypeVariables(expectedField, actual.fields[name], substitutions);
      }
    }
  }
}

function withoutNone(type) {
  if (!type || type.kind !== 'union') return type;
  const members = type.members.filter((member) => member.kind !== 'none');
  if (!members.length) return none;
  return members.length === 1 ? members[0] : { kind: 'union', members };
}

function typeFromSyntax(node, aliases, genericNames = new Set(), resolving = new Set(), namedTypes = new Map(), preserveGeneric = false) {
  if (!node) return any;
  if (node.type === 'GroupType') return typeFromSyntax(node.inner, aliases, genericNames, resolving, namedTypes, preserveGeneric);
  if (node.type === 'NamedType') {
    if (genericNames.has(node.name)) return preserveGeneric ? { kind: 'typevar', name: node.name } : any;
    if (node.name === 'any') return any;
    if (node.name === 'number') return number;
    if (node.name === 'string') return string;
    if (node.name === 'bool') return bool;
    if (node.name === 'none') return none;
    if (node.name === 'Result') return result();
    if (node.name === 'Task') return task();
    if (aliases.has(node.name)) {
      if (resolving.has(node.name)) return any;
      const next = new Set(resolving);
      next.add(node.name);
      return typeFromSyntax(aliases.get(node.name), aliases, genericNames, next, namedTypes, preserveGeneric);
    }
    if (namedTypes.has(node.name)) {
      const namedType = namedTypes.get(node.name);
      if (namedType.kind === 'class') return { kind: 'instance', classType: namedType, identity: namedType.identity };
      return namedType;
    }
    return any;
  }
  if (node.type === 'UnionType') {
    return unionOf(node.members.map((member) => typeFromSyntax(member, aliases, genericNames, resolving, namedTypes, preserveGeneric)));
  }
  if (node.type === 'GenericType') {
    const baseName = node.base.name;
    const args = node.arguments.map((argument) => typeFromSyntax(argument, aliases, genericNames, resolving, namedTypes, preserveGeneric));
    if (baseName === 'list') return { kind: 'list', item: args[0] || any };
    if (baseName === 'map') return { kind: 'map', key: args[0] || string, value: args[1] || any };
    if (baseName === 'Result') return result(args[0] || any, args[1] || any);
    if (baseName === 'Task') return task(args[0] || any);
    return any;
  }
  if (node.type === 'ObjectType') {
    const fields = {};
    for (const property of node.properties) {
      fields[property.name] = typeFromSyntax(property.type, aliases, genericNames, resolving, namedTypes, preserveGeneric);
    }
    return { kind: 'object', fields };
  }
  if (node.type === 'FunctionType') {
    return {
      kind: 'function',
      parameters: node.parameters.map((parameter) => typeFromSyntax(parameter, aliases, genericNames, resolving, namedTypes, preserveGeneric)),
      result: typeFromSyntax(node.returnType, aliases, genericNames, resolving, namedTypes, preserveGeneric),
    };
  }
  return any;
}

function tokenOf(node) {
  if (!node) return null;
  if (node.token && Number.isInteger(node.token.line)) return node.token;
  if (node.type === 'Identifier' || node.type === 'Literal') return node.token || null;
  if (node.callee) return tokenOf(node.callee);
  if (node.argument) return tokenOf(node.argument);
  if (node.left) return tokenOf(node.left);
  if (node.value && typeof node.value === 'object') return tokenOf(node.value);
  if (Array.isArray(node.elements) && node.elements.length) return tokenOf(node.elements[0]);
  if (Array.isArray(node.arguments) && node.arguments.length) return tokenOf(node.arguments[0]);
  return null;
}

function damerauLevenshtein(left, right) {
  const rows = left.length;
  const columns = right.length;
  const sentinel = rows + columns;
  const matrix = Array.from({ length: rows + 2 }, () => Array(columns + 2).fill(0));
  matrix[0][0] = sentinel;
  for (let i = 0; i <= rows; i++) {
    matrix[i + 1][0] = sentinel;
    matrix[i + 1][1] = i;
  }
  for (let j = 0; j <= columns; j++) {
    matrix[0][j + 1] = sentinel;
    matrix[1][j + 1] = j;
  }

  const lastSeen = new Map();
  for (let i = 1; i <= rows; i++) {
    let lastMatch = 0;
    for (let j = 1; j <= columns; j++) {
      const previousRow = lastSeen.get(right[j - 1]) || 0;
      const previousColumn = lastMatch;
      let cost = 1;
      if (left[i - 1] === right[j - 1]) {
        cost = 0;
        lastMatch = j;
      }
      matrix[i + 1][j + 1] = Math.min(
        matrix[i][j] + cost,
        matrix[i + 1][j] + 1,
        matrix[i][j + 1] + 1,
        matrix[previousRow][previousColumn]
          + (i - previousRow - 1) + 1 + (j - previousColumn - 1),
      );
    }
    lastSeen.set(left[i - 1], i);
  }
  return matrix[rows + 1][columns + 1];
}

class Checker {
  constructor(source, filename, imports, importSymbols = new Map(), namedTypes = new Map()) {
    this.source = source;
    this.filename = filename;
    this.imports = imports;
    this.importSymbols = importSymbols;
    this.namedTypes = new Map(namedTypes);
    this.problems = [];
    this.scopes = [new Map()];
    this.aliases = new Map();
    this.returnTypes = [];
    this.narrowings = [new Map()];
    this.classContexts = [];
    this.suppressProblems = false;
    this.declarePrelude();
  }

  declarePrelude() {
    const global = this.scopes[0];
    const resultType = result();
    this.namedTypes.set('Result', resultType);
    this.namedTypes.set('Task', task());
    global.set('Result', { type: resultType, builtin: true });
    global.set('Ok', { resultVariant: 'Ok', builtin: true });
    global.set('Err', { resultVariant: 'Err', builtin: true });
    for (const [name, signature] of Object.entries(stdlibTypes)) {
      const functionType = { kind: 'function', parameters: signature.parameters, result: signature.result };
      global.set(name, { type: functionType, signature, builtin: true });
    }
    for (const [name, type] of Object.entries(stdlibValues)) global.set(name, { type, builtin: true });
    for (const name of javascriptGlobals) global.set(name, { type: any, builtin: true });
    for (const imported of this.imports) {
      if (imported.kind !== 'external') continue;
      for (const binding of imported.names || []) global.set(binding.local, { type: any, imported: true });
    }
    for (const [name, symbol] of this.importSymbols) global.set(name, symbol);
  }

  addProblem(token, message, tip) {
    if (this.suppressProblems || this.problems.length >= 50) return;
    const location = token && Number.isInteger(token.line)
      ? token
      : { line: 1, column: 1 };
    const problem = {
      filename: this.filename,
      file: this.filename,
      line: location.line,
      column: location.column,
      message,
      tip,
      formatted: formatDiagnostic(location.line, location.column, message, this.source, tip),
    };
    this.problems.push(problem);
  }

  typeFor(node, generics = new Set(), preserveGeneric = false) {
    return typeFromSyntax(node, this.aliases, generics, new Set(), this.namedTypes, preserveGeneric);
  }

  signatureFor(node) {
    const generics = new Set((node.typeParameters || []).map((parameter) => parameter.name));
    const params = node.paramTypes.map((type) => type ? this.typeFor(type, generics, true) : any);
    const bodyParameters = node.paramTypes.map((type) => type ? this.typeFor(type, generics) : any);
    const result = node.returnType ? this.typeFor(node.returnType, generics, true) : any;
    const bodyResult = node.returnType ? this.typeFor(node.returnType, generics) : any;
    return {
      parameters: params,
      result,
      bodyParameters,
      bodyResult,
      genericNames: generics,
      generic: generics.size > 0,
      minArgs: node.params.length,
      maxArgs: node.params.length,
      name: node.name,
      declaration: node,
    };
  }

  collectAliases(statements) {
    for (const statement of statements) {
      if (statement.type === 'TypeAliasDeclaration') this.aliases.set(statement.name, statement.value);
    }
  }

  prepareNamedTypes(statements) {
    const identity = (name) => `${this.filename}::${name}`;
    for (const statement of statements) {
      if (statement.type === 'TypeDeclaration') {
        const record = {
          kind: 'record',
          name: statement.name,
          identity: identity(statement.name),
          fields: new Map(),
          declaration: statement,
        };
        this.namedTypes.set(statement.name, record);
      } else if (statement.type === 'EnumDeclaration') {
        const enumeration = {
          kind: 'enum',
          name: statement.name,
          identity: identity(statement.name),
          variants: new Map(),
          declaration: statement,
        };
        for (const variant of statement.variants) {
          const entry = {
            name: variant.name,
            token: variant.token,
            fields: [],
            enumType: enumeration,
            declaration: variant,
          };
          enumeration.variants.set(variant.name, entry);
        }
        this.namedTypes.set(statement.name, enumeration);
      } else if (statement.type === 'ClassDeclaration') {
        this.namedTypes.set(statement.name, {
          kind: 'class',
          name: statement.name,
          identity: identity(statement.name),
          parent: null,
          fields: new Map(),
          methods: new Map(),
          declaration: statement,
        });
      }
    }

    for (const statement of statements) {
      if (statement.type === 'TypeDeclaration') {
        const record = this.namedTypes.get(statement.name);
        for (const field of statement.fields) {
          record.fields.set(field.name, {
            type: field.annotation ? this.typeFor(field.annotation) : any,
            token: field.token,
            hasDefault: field.hasDefault,
          });
        }
      } else if (statement.type === 'EnumDeclaration') {
        const enumeration = this.namedTypes.get(statement.name);
        for (const variant of statement.variants) {
          const entry = enumeration.variants.get(variant.name);
          entry.fields = variant.fields.map((field) => ({
            name: field.name,
            type: field.annotation ? this.typeFor(field.annotation) : any,
            hasDefault: field.hasDefault,
            token: field.token,
          }));
        }
      } else if (statement.type === 'ClassDeclaration') {
        const classType = this.namedTypes.get(statement.name);
        if (statement.parent && this.namedTypes.has(statement.parent)) {
          const parent = this.namedTypes.get(statement.parent);
          if (parent.kind === 'class') classType.parent = parent;
        }
        for (const method of statement.methods) {
          const signature = this.methodSignature(method, classType);
          classType.methods.set(method.name, signature);
          this.collectClassFields(method.body, classType);
        }
      }
    }
  }

  methodSignature(method, classType) {
    const full = this.signatureFor(method);
    const parameters = full.parameters.slice(1);
    const bodyParameters = full.bodyParameters.slice(1);
    return {
      ...full,
      parameters,
      bodyParameters,
      minArgs: Math.max(0, method.params.length - 1),
      maxArgs: Math.max(0, method.params.length - 1),
      name: `${classType.name}.${method.name}`,
      declaration: method,
    };
  }

  collectClassFields(statements, classType) {
    const visit = (nodes) => {
      for (const node of nodes) {
        if (node.type === 'Assignment' && node.target && node.target.type === 'MemberExpression'
            && !node.target.computed && node.target.object.type === 'Identifier'
            && node.target.object.name === 'self') {
          if (!classType.fields.has(node.target.property.name)) {
            classType.fields.set(node.target.property.name, { type: any, token: node.target.property.token });
          }
        } else if (node.type === 'IfStatement') {
          visit(node.consequent);
          for (const branch of node.elifs) visit(branch.consequent);
          if (node.alternate) visit(node.alternate);
        } else if (node.type === 'WhileStatement' || node.type === 'ForStatement') {
          visit(node.body);
        }
      }
    };
    visit(statements);
  }

  variantSymbol(variant) {
    if (!variant.fields.length) {
      return {
        type: { kind: 'enumValue', enumType: variant.enumType, variant, identity: variant.enumType.identity },
        variant,
      };
    }
    const required = variant.fields.filter((field) => !field.hasDefault).length;
    const signature = {
      parameters: variant.fields.map((field) => field.type),
      result: { kind: 'enumValue', enumType: variant.enumType, variant, identity: variant.enumType.identity },
      minArgs: required,
      maxArgs: variant.fields.length,
      name: variant.name,
    };
    return {
      type: { kind: 'function', parameters: signature.parameters, result: signature.result },
      signature,
      variant,
    };
  }

  findVariant(name) {
    for (const type of this.namedTypes.values()) {
      if (type.kind === 'enum' && type.variants.has(name)) return type.variants.get(name);
    }
    return null;
  }

  registerDeclarations(statements, scope) {
    for (const statement of statements) {
      if (statement.type === 'Assignment' && statement.name) {
        const declaredType = statement.annotation ? this.typeFor(statement.annotation) : null;
        if (!scope.has(statement.name)) {
          scope.set(statement.name, { type: declaredType || any, declaredType });
        } else if (declaredType) {
          scope.set(statement.name, { type: declaredType, declaredType });
        }
      } else if (statement.type === 'FunctionDeclaration') {
        const signature = this.signatureFor(statement);
        scope.set(statement.name, {
          type: { kind: 'function', parameters: signature.parameters, result: signature.result },
          signature,
        });
      } else if (statement.type === 'ClassDeclaration' || statement.type === 'TypeDeclaration'
          || statement.type === 'TypeAliasDeclaration') {
        const declarationType = statement.type === 'TypeAliasDeclaration'
          ? this.typeFor(statement.value)
          : this.namedTypes.get(statement.name) || any;
        scope.set(statement.name, { type: declarationType });
      } else if (statement.type === 'EnumDeclaration') {
        const enumeration = this.namedTypes.get(statement.name) || any;
        scope.set(statement.name, { type: enumeration });
        for (const variant of enumeration.variants.values()) {
          scope.set(variant.name, this.variantSymbol(variant));
        }
      } else if (statement.type === 'ForStatement') {
        if (!scope.has(statement.name)) scope.set(statement.name, { type: any });
        this.registerDeclarations(statement.body, scope);
      } else if (statement.type === 'WhileStatement') {
        this.registerDeclarations(statement.body, scope);
      } else if (statement.type === 'IfStatement') {
        this.registerDeclarations(statement.consequent, scope);
        for (const branch of statement.elifs) this.registerDeclarations(branch.consequent, scope);
        if (statement.alternate) this.registerDeclarations(statement.alternate, scope);
      }
    }
  }

  lookup(name) {
    for (let index = this.scopes.length - 1; index >= 0; index--) {
      if (this.scopes[index].has(name)) return this.scopes[index].get(name);
    }
    return null;
  }

  currentScope() {
    return this.scopes[this.scopes.length - 1];
  }

  activeNarrowing(name) {
    for (let index = this.narrowings.length - 1; index >= 0; index--) {
      if (this.narrowings[index].has(name)) return this.narrowings[index].get(name);
    }
    return null;
  }

  narrowFrom(test, truth) {
    const result = new Map();
    if (!test) return result;
    if (test.type === 'BinaryExpression' && (test.operator === 'and' || test.operator === 'or')) {
      if ((test.operator === 'and' && truth) || (test.operator === 'or' && !truth)) {
        for (const [name, type] of this.narrowFrom(test.left, truth)) result.set(name, type);
        for (const [name, type] of this.narrowFrom(test.right, truth)) result.set(name, type);
      }
      return result;
    }
    if (test.type !== 'BinaryExpression' || !['==', '!='].includes(test.operator)) return result;
    let identifier = test.left;
    let literal = test.right;
    if (identifier.type !== 'Identifier' || literal.type !== 'Literal' || literal.value !== null) {
      identifier = test.right;
      literal = test.left;
    }
    if (identifier.type !== 'Identifier' || literal.type !== 'Literal' || literal.value !== null) return result;

    const isNonNull = test.operator === '!=' ? truth : !truth;
    const symbol = this.lookup(identifier.name);
    if (!symbol) return result;
    if (isNonNull) result.set(identifier.name, withoutNone(symbol.type || any));
    else if ((symbol.type || any).kind === 'union'
        && (symbol.type || any).members.some((member) => member.kind === 'none')) {
      result.set(identifier.name, none);
    }
    return result;
  }

  mergeNarrowings(...maps) {
    const result = new Map();
    for (const map of maps) {
      for (const [name, type] of map) {
        if (!result.has(name)) result.set(name, type);
        else {
          const previous = result.get(name);
          if (compatible(previous, type)) result.set(name, type);
          else if (!compatible(type, previous)) result.set(name, unionOf([previous, type]));
        }
      }
    }
    return result;
  }

  withNarrowing(narrowing, callback) {
    this.narrowings.push(narrowing);
    try {
      return callback();
    } finally {
      this.narrowings.pop();
    }
  }

  blockTerminates(statements) {
    if (!statements.length) return false;
    const last = statements[statements.length - 1];
    if (['ReturnStatement', 'BreakStatement', 'ContinueStatement'].includes(last.type)) return true;
    if (last.type === 'IfStatement' && last.alternate) {
      return this.blockTerminates(last.consequent)
        && last.elifs.every((branch) => this.blockTerminates(branch.consequent))
        && this.blockTerminates(last.alternate);
    }
    return false;
  }

  suggestFrom(name, values) {
    let best = null;
    let score = Infinity;
    for (const candidate of values) {
      const distance = damerauLevenshtein(name.toLowerCase(), candidate.toLowerCase());
      if (distance < score) {
        best = candidate;
        score = distance;
      }
    }
    return score <= (name.length >= 5 ? 2 : 1) ? best : null;
  }

  suggest(name) {
    const candidates = new Set();
    for (const scope of this.scopes) {
      for (const key of scope.keys()) candidates.add(key);
    }
    return this.suggestFrom(name, candidates);
  }

  unknown(name, token) {
    const suggestion = this.suggest(name);
    const tip = suggestion ? `did you mean '${suggestion}'?` : 'define the name or check its spelling';
    this.addProblem(token, `unknown name '${name}'`, tip);
  }

  check(ast) {
    this.collectAliases(ast.body);
    this.prepareNamedTypes(ast.body);
    this.registerDeclarations(ast.body, this.scopes[0]);
    for (const statement of ast.body) this.checkStatement(statement);
    return this.problems;
  }

  checkStatement(node) {
    switch (node.type) {
      case 'Assignment': {
        const valueType = this.infer(node.value);
        if (node.target) {
          if (node.target.type === 'MemberExpression' && !node.target.computed
              && node.target.object.type === 'Identifier' && node.target.object.name === 'self'
              && this.classContexts.length) {
            const classType = this.classContexts[this.classContexts.length - 1];
            const name = node.target.property.name;
            const field = classType.fields.get(name);
            if (node.operator !== '=') {
              const result = this.checkOperator(node.operator[0], field ? field.type : any, valueType, node.token);
              classType.fields.set(name, { type: field ? unionOf([field.type, result]) : result, token: node.token });
            } else {
              classType.fields.set(name, {
                type: field && !isAny(field.type) ? unionOf([field.type, valueType]) : valueType,
                token: node.target.property.token,
              });
            }
            return;
          }
          const targetType = this.infer(node.target);
          if (node.operator !== '=') this.checkOperator(node.operator[0], targetType, valueType, node.token);
          return;
        }
        const scope = this.currentScope();
        const symbol = scope.get(node.name) || { type: any, declaredType: null };
        if (symbol.resultVariant) delete symbol.resultVariant;
        if (node.annotation) {
          symbol.declaredType = this.typeFor(node.annotation);
          symbol.type = symbol.declaredType;
        }
        if (node.operator !== '=') {
          const resultType = this.checkOperator(node.operator[0], symbol.type, valueType, node.token);
          if (symbol.declaredType && !isAny(resultType) && !compatible(resultType, symbol.declaredType)) {
            this.addProblem(
              tokenOf(node.value) || node.token,
              `expected ${displayType(symbol.declaredType)} but got ${displayType(resultType)}`,
              mismatchTip(resultType, symbol.declaredType, 'change the value or change the annotation'),
            );
          }
          symbol.type = symbol.declaredType || resultType;
        } else if (symbol.declaredType && !compatible(valueType, symbol.declaredType)) {
          this.addProblem(
            tokenOf(node.value) || node.token,
            `expected ${displayType(symbol.declaredType)} but got ${displayType(valueType)}`,
            mismatchTip(valueType, symbol.declaredType, 'change the value or change the annotation'),
          );
        } else {
          symbol.type = symbol.declaredType || valueType;
        }
        scope.set(node.name, symbol);
        for (const narrowing of this.narrowings) narrowing.delete(node.name);
        return;
      }
      case 'FunctionDeclaration':
        this.checkFunction(node);
        return;
      case 'IfStatement':
        this.infer(node.test);
        this.withNarrowing(this.narrowFrom(node.test, true), () => {
          for (const statement of node.consequent) this.checkStatement(statement);
        });
        let priorFalse = this.narrowFrom(node.test, false);
        for (const branch of node.elifs) {
          this.infer(branch.test);
          const branchNarrowing = this.mergeNarrowings(priorFalse, this.narrowFrom(branch.test, true));
          this.withNarrowing(branchNarrowing, () => {
            for (const statement of branch.consequent) this.checkStatement(statement);
          });
          priorFalse = this.mergeNarrowings(priorFalse, this.narrowFrom(branch.test, false));
        }
        if (node.alternate) {
          this.withNarrowing(priorFalse, () => {
            for (const statement of node.alternate) this.checkStatement(statement);
          });
        } else if (this.blockTerminates(node.consequent)) {
          for (const [name, type] of priorFalse) this.narrowings[this.narrowings.length - 1].set(name, type);
        }
        return;
      case 'WhileStatement':
        this.infer(node.test);
        this.withNarrowing(new Map(), () => {
          for (const statement of node.body) this.checkStatement(statement);
        });
        return;
      case 'ForStatement': {
        const iterable = this.infer(node.iterable);
        let item = any;
        if (node.iterable.type === 'BinaryExpression' && node.iterable.operator === '..') item = number;
        else if (iterable.kind === 'list') item = iterable.item;
        else if (iterable.kind === 'string') item = string;
        const symbol = this.currentScope().get(node.name) || { type: any };
        symbol.type = item;
        this.currentScope().set(node.name, symbol);
        this.withNarrowing(new Map(), () => {
          for (const statement of node.body) this.checkStatement(statement);
        });
        return;
      }
      case 'ReturnStatement': {
        const actual = node.argument ? this.infer(node.argument) : none;
        const expected = this.returnTypes[this.returnTypes.length - 1];
        if (expected && !isAny(expected) && !compatible(actual, expected)) {
          this.addProblem(
            tokenOf(node.argument) || node.token,
            `return expected ${displayType(expected)} but got ${displayType(actual)}`,
            mismatchTip(actual, expected, 'change the returned value or the function return annotation'),
          );
        }
        return;
      }
      case 'MatchStatement':
        {
        const subjectType = this.infer(node.discriminant);
        const matchedEnum = subjectType.kind === 'enumValue' ? subjectType.enumType : subjectType;
        const handled = new Set();
        let hasCatchAll = false;
        for (const item of node.cases) {
          const scope = new Map();
          if (item.pattern.type === 'BindingPattern') {
            scope.set(item.pattern.name, { type: subjectType });
            hasCatchAll = true;
          }
          if (item.pattern.type === 'WildcardPattern') hasCatchAll = true;
          if (item.pattern.type === 'VariantPattern') {
            const variant = this.variantForPattern(item.pattern, matchedEnum);
            if (variant) {
              const variantKey = `${variant.enumType.identity}::${variant.name}`;
              if (handled.has(variantKey)) {
                this.addProblem(
                  item.pattern.token,
                  `warning: unreachable match case '${variant.name}'`,
                  'remove the repeated case',
                );
              }
              handled.add(variantKey);
              item.pattern.bindings.forEach((name, index) => {
                scope.set(name, { type: variant.fields[index] ? variant.fields[index].type : any });
              });
            } else {
              for (const name of item.pattern.bindings) scope.set(name, { type: any });
            }
          }
          this.registerDeclarations(item.body, scope);
          this.scopes.push(scope);
          this.withNarrowing(new Map(), () => {
            for (const statement of item.body) this.checkStatement(statement);
          });
          this.scopes.pop();
        }
        if (matchedEnum.kind === 'enum' && !hasCatchAll) {
          const missing = Array.from(matchedEnum.variants.keys())
            .filter((name) => !handled.has(`${matchedEnum.identity}::${name}`));
          if (missing.length) {
            this.addProblem(
              node.token,
              `non-exhaustive match: missing ${missing.join(', ')}`,
              'add the missing cases or a `_` case',
            );
          }
        }
        return;
        }
      case 'ExpressionStatement':
        this.infer(node.expression);
        return;
      case 'TypeDeclaration':
      case 'TypeAliasDeclaration':
      case 'EnumDeclaration':
      case 'BreakStatement':
      case 'ContinueStatement':
        return;
      case 'ClassDeclaration':
        this.checkClass(node);
        return;
      default:
        return;
    }
  }

  checkFunction(node, classType = null, knownSignature = null) {
    const signature = knownSignature || this.signatureFor(node);
    const scope = new Map();
    this.registerDeclarations(node.body, scope);
    const firstParameter = classType ? 1 : 0;
    if (classType) {
      scope.set('self', {
        type: { kind: 'instance', classType, identity: classType.identity },
      });
    }
    node.params.slice(firstParameter).forEach((name, index) => {
      scope.set(name, { type: signature.bodyParameters[index] || any });
    });
    this.scopes.push(scope);
    this.returnTypes.push(signature.bodyResult || signature.result);
    this.narrowings.push(new Map());
    if (classType) this.classContexts.push(classType);
    for (const statement of node.body) this.checkStatement(statement);
    if (classType) this.classContexts.pop();
    this.narrowings.pop();
    this.returnTypes.pop();
    this.scopes.pop();
  }

  checkClass(node) {
    const classType = this.namedTypes.get(node.name);
    if (!classType || classType.kind !== 'class') return;
    const methods = node.methods.slice().sort((left, right) => (
      Number(right.name === 'init') - Number(left.name === 'init')
    ));
    this.suppressProblems = true;
    try {
      for (const method of methods) {
        const signature = classType.methods.get(method.name);
        this.checkFunction(method, classType, signature);
      }
    } finally {
      this.suppressProblems = false;
    }
    for (const method of methods) {
      const signature = classType.methods.get(method.name);
      this.checkFunction(method, classType, signature);
    }
  }

  variantForPattern(pattern, subjectType = null) {
    const matchedEnum = resultEnumOf(subjectType);
    if (matchedEnum && matchedEnum.variants.has(pattern.variantName)) {
      return matchedEnum.variants.get(pattern.variantName);
    }
    if (pattern.enumName && this.namedTypes.has(pattern.enumName)) {
      const type = this.namedTypes.get(pattern.enumName);
      if (type.kind === 'enum' && type.variants.has(pattern.variantName)) {
        return type.variants.get(pattern.variantName);
      }
    }
    return this.findVariant(pattern.variantName);
  }

  classMember(classType, name) {
    const seen = new Set();
    for (let current = classType; current && !seen.has(current); current = current.parent) {
      if (current.fields.has(name)) return { type: current.fields.get(name).type };
      if (current.methods.has(name)) {
        const signature = current.methods.get(name);
        return {
          type: { kind: 'function', parameters: signature.parameters, result: signature.result },
          signature,
        };
      }
      seen.add(current);
    }
    return null;
  }

  resolveMember(objectType, property, token) {
    if (property === null) return { type: any };
    if (objectType.kind === 'enum') {
      const variant = objectType.variants.get(property);
      if (variant) return this.variantSymbol(variant);
      const suggestion = this.suggestFrom(property, objectType.variants.keys());
      const tip = suggestion ? `did you mean '${suggestion}'?` : 'use a variant declared by this enum';
      this.addProblem(token, `unknown variant '${property}' for enum '${objectType.name}'`, tip);
      return { type: any };
    }
    if (objectType.kind === 'object'
        && Object.prototype.hasOwnProperty.call(objectType.fields, property)) {
      return { type: objectType.fields[property] };
    }
    if (objectType.kind === 'record') {
      if (objectType.fields.has(property)) return { type: objectType.fields.get(property).type };
      const suggestion = this.suggestFrom(property, objectType.fields.keys());
      const tip = suggestion ? `did you mean '${suggestion}'?` : 'use a field declared on this record';
      this.addProblem(token, `record '${objectType.name}' has no field '${property}'`, tip);
      return { type: any };
    }
    if (objectType.kind === 'instance') {
      const member = this.classMember(objectType.classType, property);
      if (member) return member;
      const names = new Set();
      for (let current = objectType.classType; current; current = current.parent) {
        for (const name of current.fields.keys()) names.add(name);
        for (const name of current.methods.keys()) names.add(name);
      }
      const suggestion = this.suggestFrom(property, names);
      const tip = suggestion
        ? `did you mean '${suggestion}'?`
        : 'use a field or method declared on this class or a parent';
      this.addProblem(token, `class '${objectType.classType.name}' has no member '${property}'`, tip);
      return { type: any };
    }
    if (objectType.kind === 'map') return { type: objectType.value };
    if ((objectType.kind === 'list' || objectType.kind === 'string') && property === 'length') {
      return { type: number };
    }
    return { type: any };
  }

  constructorSignature(classType) {
    for (let current = classType; current; current = current.parent) {
      if (current.methods.has('init')) return current.methods.get('init');
    }
    return { parameters: [], minArgs: 0, maxArgs: 0, name: classType.name, result: any };
  }

  checkRecordConstructor(node, record) {
    const fields = Array.from(record.fields.entries());
    const required = fields.filter(([, field]) => !field.hasDefault).length;
    const signature = {
      parameters: fields.map(([, field]) => field.type),
      result: record,
      minArgs: required,
      maxArgs: fields.length,
      name: record.name,
    };
    return this.checkCall(node, { signature }, node.arguments);
  }

  checkCall(node, callee, args) {
    const signature = callee && callee.signature;
    const functionType = callee && callee.type && callee.type.kind === 'function' ? callee.type : null;
    const parameters = signature ? signature.parameters : functionType && functionType.parameters;
    if (!parameters) return any;

    const minArgs = signature ? signature.minArgs : parameters.length;
    const maxArgs = signature ? signature.maxArgs : parameters.length;
    if (args.length < minArgs || args.length > maxArgs) {
      const expected = minArgs === maxArgs ? `${minArgs}` : `${minArgs} to ${maxArgs}`;
      const name = signature && signature.name ? ` '${signature.name}'` : '';
      this.addProblem(
        tokenOf(node.callee) || node.token,
        `function${name} expects ${expected} argument(s) but got ${args.length}`,
        'check the function signature and the number of arguments',
      );
    }

    const actualTypes = callee.actualTypes || args.map((argument) => this.infer(argument));
    const inferred = new Map();
    if (signature && signature.generic) {
      for (let index = 0; index < Math.min(actualTypes.length, parameters.length); index++) {
        inferTypeVariables(parameters[index], actualTypes[index], inferred);
      }
    }
    const checkedCount = Math.min(args.length, parameters.length);
    for (let index = 0; index < checkedCount; index++) {
      const actual = actualTypes[index];
      const expected = substituteType(parameters[index] || any, inferred);
      if (!compatible(actual, expected)) {
        const name = signature && signature.name ? ` to '${signature.name}'` : '';
        this.addProblem(
          tokenOf(args[index]) || node.token,
          `argument ${index + 1}${name} expected ${displayType(expected)} but got ${displayType(actual)}`,
          mismatchTip(actual, expected, 'pass a value with the declared parameter type'),
        );
      }
    }
    const result = signature ? signature.result : functionType.result || any;
    return substituteType(result, inferred);
  }

  resultVariantCall(node, variantName, args) {
    const actualTypes = args.map((argument) => this.infer(argument));
    if (args.length !== 1) {
      this.addProblem(
        tokenOf(node.callee) || node.token,
        `function '${variantName}' expects 1 argument(s) but got ${args.length}`,
        'pass exactly one value to the Result variant',
      );
    }
    const payload = actualTypes[0] || any;
    const enumType = variantName === 'Ok' ? result(payload, any) : result(any, payload);
    return {
      kind: 'enumValue',
      enumType,
      variant: enumType.variants.get(variantName),
      identity: enumType.identity,
    };
  }

  inferResultHelper(node, symbol) {
    const actualTypes = node.arguments.map((argument) => this.infer(argument));
    this.checkCall(node, { ...symbol, actualTypes }, node.arguments);
    const resultType = resultEnumOf(actualTypes[0]);
    if (symbol.builtinName === 'unwrap') return resultType ? resultArguments(resultType)[0] : any;
    if (symbol.builtinName === 'unwrap_or') {
      const valueType = resultType ? resultArguments(resultType)[0] : any;
      const fallback = actualTypes[1] || any;
      if (!isAny(valueType) && !compatible(fallback, valueType)) {
        this.addProblem(
          tokenOf(node.arguments[1]) || node.token,
          `argument 2 to 'unwrap_or' expected ${displayType(valueType)} but got ${displayType(fallback)}`,
          'use a default value with the Result value type',
        );
      }
      return valueType;
    }
    if (symbol.builtinName === 'attempt') {
      const callback = actualTypes[0];
      return result(callback && callback.kind === 'function' ? callback.result : any, string);
    }
    return any;
  }

  checkOperator(operator, left, right, token) {
    if (isAny(left) || isAny(right)) return any;
    if (left.kind === 'task' || right.kind === 'task') {
      this.addProblem(token, 'task value used without await', 'use await to get the task result');
      return any;
    }
    if (operator === '+') {
      if (left.kind === 'number' && right.kind === 'number') return number;
      if (left.kind === 'string' && right.kind === 'string') return string;
      if (left.kind === 'list' && right.kind === 'list') return { kind: 'list', item: unionOf([left.item, right.item]) };
      this.addProblem(
        token,
        `operator '+' needs two numbers, two strings, or two lists; got ${displayType(left)} and ${displayType(right)}`,
        'use interpolation: "{x}" or str(x) to combine text and values',
      );
      return any;
    }
    if (['-', '*', '/', '%'].includes(operator)) {
      if (left.kind === 'number' && right.kind === 'number') return number;
      this.addProblem(
        token,
        `operator '${operator}' needs two numbers; got ${displayType(left)} and ${displayType(right)}`,
        'convert values with num(...) or use numeric operands',
      );
      return any;
    }
    if (['<', '>', '<=', '>='].includes(operator)) {
      if (left.kind === right.kind && ['number', 'string'].includes(left.kind)) return bool;
      this.addProblem(
        token,
        `operator '${operator}' needs two numbers or two strings; got ${displayType(left)} and ${displayType(right)}`,
        'compare values of the same supported type',
      );
      return any;
    }
    return bool;
  }

  inferListComprehension(node) {
    const scope = new Map();
    const narrowing = new Map();
    this.scopes.push(scope);
    try {
      for (const clause of node.clauses) {
        if (clause.kind === 'for') {
          const iterableType = this.infer(clause.iterable);
          const item = clause.iterable.type === 'BinaryExpression' && clause.iterable.operator === '..'
            ? { item: number, valid: true }
            : iterableItem(iterableType);
          if (!item.valid) {
            this.addProblem(
              tokenOf(clause.iterable) || clause.token,
              `list comprehension cannot iterate over ${displayType(iterableType)}`,
              'use a list, text, range, or keys(object) as the iterable',
            );
          }
          scope.set(clause.name, { type: item.item });
        } else {
          this.withNarrowing(narrowing, () => this.infer(clause.condition));
          for (const [name, type] of this.narrowFrom(clause.condition, true)) {
            const previous = narrowing.get(name);
            if (!previous || compatible(type, previous)) narrowing.set(name, type);
            else if (!compatible(previous, type)) narrowing.set(name, any);
          }
        }
      }
      const elementType = this.withNarrowing(narrowing, () => this.infer(node.element));
      return { kind: 'list', item: elementType };
    } finally {
      this.scopes.pop();
    }
  }

  infer(node) {
    if (!node) return any;
    switch (node.type) {
      case 'Literal':
        if (node.value === null) return none;
        if (typeof node.value === 'number') return number;
        if (typeof node.value === 'string') return string;
        if (typeof node.value === 'boolean') return bool;
        return any;
      case 'InterpolatedString':
        for (const part of node.parts) if (part.type === 'Expression') this.infer(part.expression);
        return string;
      case 'Identifier': {
        const symbol = this.lookup(node.name);
        if (!symbol) {
          this.unknown(node.name, node.token);
          return any;
        }
        return this.activeNarrowing(node.name) || symbol.type || any;
      }
      case 'ListExpression':
        return { kind: 'list', item: unionOf(node.elements.map((element) => this.infer(element))) };
      case 'ListComprehension':
        return this.inferListComprehension(node);
      case 'ObjectExpression': {
        const fields = {};
        for (const property of node.properties) {
          const key = property.key.type === 'Literal' ? String(property.key.value) : property.key.name;
          fields[key] = this.infer(property.value);
        }
        return { kind: 'object', fields };
      }
      case 'MemberExpression': {
        const objectType = this.infer(node.object);
        const property = node.computed
          ? node.property.type === 'Literal' ? String(node.property.value) : (this.infer(node.property), null)
          : node.property.name;
        if (node.computed && property !== null) {
          if (objectType.kind === 'list') return objectType.item;
          if (objectType.kind === 'map') return objectType.value;
          if (objectType.kind === 'string') return string;
        }
        return this.resolveMember(objectType, property, node.property.token).type;
      }
      case 'CallExpression': {
        if (node.callee.type === 'Identifier') {
          const symbol = this.lookup(node.callee.name);
          if (!symbol) {
            this.unknown(node.callee.name, node.callee.token);
            for (const argument of node.arguments) this.infer(argument);
            return any;
          }
          if (symbol.resultVariant) return this.resultVariantCall(node, symbol.resultVariant, node.arguments);
          if (symbol.builtin && ['unwrap', 'unwrap_or', 'attempt'].includes(node.callee.name)) {
            return this.inferResultHelper(node, { ...symbol, builtinName: node.callee.name });
          }
          if (symbol.type && symbol.type.kind === 'record') {
            return this.checkRecordConstructor(node, symbol.type);
          }
          if (symbol.type && symbol.type.kind === 'class') {
            this.checkCall(node, { signature: this.constructorSignature(symbol.type) }, node.arguments);
            return { kind: 'instance', classType: symbol.type, identity: symbol.type.identity };
          }
          if (symbol.signature) return this.checkCall(node, symbol, node.arguments);
          if (symbol.type && symbol.type.kind === 'function') return this.checkCall(node, symbol, node.arguments);
          for (const argument of node.arguments) this.infer(argument);
          return any;
        }
        if (node.callee.type === 'MemberExpression') {
          const objectType = this.infer(node.callee.object);
          const property = node.callee.computed
            ? node.callee.property.type === 'Literal' ? String(node.callee.property.value) : null
            : node.callee.property.name;
          if (node.callee.computed && node.callee.property.type !== 'Literal') this.infer(node.callee.property);
          if (resultEnumOf(objectType) && ['Ok', 'Err'].includes(property)) {
            return this.resultVariantCall(node, property, node.arguments);
          }
          const member = this.resolveMember(objectType, property, node.callee.property.token);
          if (member.signature) return this.checkCall(node, member, node.arguments);
          if (member.type && member.type.kind === 'function') {
            return this.checkCall(node, { type: member.type }, node.arguments);
          }
          for (const argument of node.arguments) this.infer(argument);
          return any;
        }
        if (node.callee.type === 'SuperExpression') {
          const classType = this.classContexts[this.classContexts.length - 1];
          const parent = classType && classType.parent;
          if (parent) this.checkCall(node, { signature: this.constructorSignature(parent) }, node.arguments);
          else for (const argument of node.arguments) this.infer(argument);
          return any;
        }
        const calleeType = this.infer(node.callee);
        if (calleeType.kind === 'function') return this.checkCall(node, { type: calleeType }, node.arguments);
        for (const argument of node.arguments) this.infer(argument);
        return any;
      }
      case 'NewExpression':
        if (node.callee.type === 'Identifier') {
          const symbol = this.lookup(node.callee.name);
          if (symbol && symbol.type && symbol.type.kind === 'class') {
            this.checkCall(node, { signature: this.constructorSignature(symbol.type) }, node.arguments);
            return { kind: 'instance', classType: symbol.type, identity: symbol.type.identity };
          }
        }
        this.infer(node.callee);
        for (const argument of node.arguments) this.infer(argument);
        return any;
      case 'AwaitExpression':
        {
          const argument = this.infer(node.argument);
          return argument.kind === 'task' ? argument.value : argument;
        }
      case 'SpawnExpression':
        return task(this.infer(node.argument));
      case 'TryExpression': {
        const actual = this.infer(node.argument);
        const resultType = resultEnumOf(actual);
        if (!resultType) {
          if (!isAny(actual)) {
            this.addProblem(
              node.token,
              `postfix '?' requires a Result value but got ${displayType(actual)}`,
              'use ? only with a Result expression',
            );
          }
          return any;
        }
        const enclosing = this.returnTypes[this.returnTypes.length - 1];
        if (enclosing && !isAny(enclosing)) {
          const enclosingResult = resultEnumOf(enclosing);
          if (!enclosingResult) {
            this.addProblem(
              node.token,
              "postfix '?' requires the enclosing function to return Result",
              'change the function return annotation to Result[value, error] or remove ?',
            );
          } else {
            const errorType = resultArguments(resultType)[1];
            const expectedError = resultArguments(enclosingResult)[1];
            if (!compatible(errorType, expectedError)) {
              this.addProblem(
                node.token,
                `postfix '?' error type expected ${displayType(expectedError)} but got ${displayType(errorType)}`,
                'use a Result with a compatible error type or change the function return annotation',
              );
            }
          }
        }
        return resultArguments(resultType)[0];
      }
      case 'UnaryExpression': {
        const argument = this.infer(node.argument);
        if (node.operator === 'not') return bool;
        if (isAny(argument)) return any;
        if (argument.kind !== 'number') {
          this.addProblem(node.token, `unary '-' needs a number but got ${displayType(argument)}`, 'convert the value with num(...)');
          return any;
        }
        return number;
      }
      case 'BinaryExpression': {
        const left = this.infer(node.left);
        let right;
        if (node.operator === 'and' || node.operator === 'or') {
          right = this.withNarrowing(this.narrowFrom(node.left, node.operator === 'and'), () => this.infer(node.right));
        } else {
          right = this.infer(node.right);
        }
        if (node.operator === '..') return { kind: 'list', item: number };
        if (['+', '-', '*', '/', '%', '<', '>', '<=', '>='].includes(node.operator)) {
          return this.checkOperator(node.operator, left, right, node.token);
        }
        if (node.operator === 'or') return unionOf([withoutNone(left), right]);
        if (node.operator === 'and') return unionOf([left, right]);
        return bool;
      }
      case 'SuperExpression':
        {
          const classType = this.classContexts[this.classContexts.length - 1];
          return classType && classType.parent
            ? { kind: 'instance', classType: classType.parent, identity: classType.parent.identity }
            : any;
        }
      default:
        return any;
    }
  }
}

function checkSource(source, filename = '<input>') {
  const label = filename || '<input>';
  let prepared;
  try {
    prepared = parseImports(source, label);
  } catch (error) {
    return [{
      filename: label,
      formatted: error.message,
      message: error.message,
    }];
  }

  let ast;
  try {
    ast = parse(prepared.source);
  } catch (error) {
    return [{
      filename: label,
      formatted: formatCompileError(error, prepared.source),
      message: error.message,
    }];
  }

  return new Checker(prepared.source, label, prepared.imports).check(ast);
}

function modulePublicNames(ast) {
  const names = [];
  for (const statement of ast.body) {
    if (['FunctionDeclaration', 'ClassDeclaration', 'TypeDeclaration', 'EnumDeclaration'].includes(statement.type)
        && !statement.name.startsWith('_')) {
      names.push(statement.name);
    } else if (statement.type === 'Assignment' && statement.name && !statement.name.startsWith('_')) {
      names.push(statement.name);
    }
  }
  return names;
}

function failedFile(file, message, error = null) {
  const line = error && Number.isInteger(error.line) ? error.line : 1;
  const column = error && Number.isInteger(error.column) ? error.column : 1;
  const tip = error && error.tip;
  const detail = error && error.diagnosticMessage ? error.diagnosticMessage : message;
  return [{
    filename: file,
    file,
    line,
    column,
    message: detail,
    tip,
    formatted: error && error.name === 'NileDiagnostic'
      ? error.message
      : message,
  }];
}

function checkFile(filePath) {
  const absolute = path.resolve(filePath);
  const rootLabel = String(filePath);
  const records = new Map();
  const active = new Set();
  const parseProblems = [];

  function load(file, label, importerLabel) {
    if (records.has(file)) return records.get(file);
    let source;
    try {
      source = fs.readFileSync(file, 'utf8');
    } catch (error) {
      const request = importerLabel ? `Module not found: ${label} (imported by ${importerLabel})` : `Nile file not found: ${label}`;
      parseProblems.push(...failedFile(label, request));
      return null;
    }
    const record = { file, label, source, parsed: null, ast: null, imports: [], exports: null };
    records.set(file, record);
    active.add(file);

    try {
      record.parsed = parseImports(source, label);
      for (const imported of record.parsed.imports) {
        if (imported.kind !== 'nile') {
          record.imports.push({ ...imported });
          continue;
        }
        if (!imported.request.endsWith('.nile')) {
          const text = formatDiagnostic(
            imported.line,
            1,
            'Nile module imports must end in .nile',
            source,
            'use a relative path to a .nile file',
          );
          parseProblems.push({
            filename: label,
            file: label,
            line: imported.line,
            column: 1,
            message: 'Nile module imports must end in .nile',
            tip: 'use a relative path to a .nile file',
            formatted: text,
          });
          continue;
        }
        const target = path.resolve(path.dirname(file), imported.request);
        const childLabel = path.relative(path.dirname(file), target) || path.basename(target);
        const dependency = active.has(target)
          ? records.get(target)
          : load(target, childLabel, label);
        record.imports.push({ ...imported, dependency });
      }

      const importedEnums = [];
      for (const item of record.imports) {
        if (item.kind !== 'nile' || !item.dependency || !item.dependency.ast) continue;
        const names = item.names || modulePublicNames(item.dependency.ast)
          .map((name) => ({ imported: name, local: name }));
        for (const binding of names) {
          const declaration = item.dependency.ast.body.find((statement) => (
            statement.type === 'EnumDeclaration' && statement.name === binding.imported
          ));
          if (!declaration) continue;
          importedEnums.push({
            enumName: declaration.name,
            localName: binding.local,
            owner: `${item.dependency.label}::${declaration.name}`,
            variants: declaration.variants.map((variant) => ({
              name: variant.name,
              fields: variant.fields.map((field) => ({ name: field.name })),
            })),
          });
        }
      }

      record.ast = parse(record.parsed.source, { enums: importedEnums });
    } catch (error) {
      parseProblems.push(...failedFile(label, error.message, error));
    } finally {
      active.delete(file);
    }
    return record;
  }

  const root = load(absolute, rootLabel, null);
  if (!root || !root.ast) return parseProblems;

  const ordered = [];
  const visited = new Set();
  function postorder(record) {
    if (!record || visited.has(record.file)) return;
    visited.add(record.file);
    for (const imported of record.imports) {
      if (imported.kind === 'nile') postorder(imported.dependency);
    }
    if (record.ast) ordered.push(record);
  }
  postorder(root);

  for (const record of ordered) {
    const importedSymbols = new Map();
    const importedTypes = new Map();
    for (const item of record.imports) {
      if (item.kind !== 'nile' || !item.dependency || !item.dependency.exports) continue;
      const names = item.names || modulePublicNames(item.dependency.ast)
        .map((name) => ({ imported: name, local: name }));
      for (const binding of names) {
        const symbol = item.dependency.exports.get(binding.imported);
        if (!symbol) {
          parseProblems.push(...failedFile(
            record.label,
            `module '${item.request}' does not export '${binding.imported}'`,
          ));
          continue;
        }
        importedSymbols.set(binding.local, symbol);
        if (symbol.type && ['record', 'enum', 'class'].includes(symbol.type.kind)) {
          importedTypes.set(binding.local, symbol.type);
          importedTypes.set(symbol.type.name, symbol.type);
          if (symbol.type.kind === 'enum') {
            for (const variant of symbol.type.variants.values()) {
              const variantSymbol = item.dependency.exports.get(variant.name);
              if (variantSymbol) importedSymbols.set(variant.name, variantSymbol);
            }
          }
        }
      }
    }

    const external = record.imports.filter((item) => item.kind === 'external');
    const checker = new Checker(record.parsed.source, record.label, external, importedSymbols, importedTypes);
    parseProblems.push(...checker.check(record.ast));
    record.exports = new Map();
    for (const name of modulePublicNames(record.ast)) {
      const symbol = checker.scopes[0].get(name);
      if (symbol) record.exports.set(name, symbol);
      const type = checker.namedTypes.get(name);
      if (type && type.kind === 'enum') {
        for (const variant of type.variants.values()) {
          record.exports.set(variant.name, checker.variantSymbol(variant));
        }
      }
    }
  }
  return parseProblems.slice(0, 50);
}

module.exports = { checkSource, checkFile, compatible, typeFromSyntax, displayType };
