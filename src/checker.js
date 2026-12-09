'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('./parser');
const { formatCompileError } = require('./compiler');
const { formatDiagnostic } = require('./errors');
const { parseImports } = require('./modules');
const { stdlibTypes, stdlibValues, any, number, string, bool, none } = require('./stdlib-types');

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
  return true;
}

function compatible(actual, expected) {
  if (isAny(actual) || isAny(expected)) return true;
  if (actual.kind === 'union') {
    const nonNone = actual.members.filter((member) => member.kind !== 'none');
    if (!nonNone.length) return false;
    return nonNone.every((member) => compatible(member, expected));
  }
  if (expected.kind === 'union') return expected.members.some((member) => compatible(actual, member));
  if (actual.kind === 'none') return expected.kind === 'none';
  if (expected.kind === 'map' && actual.kind === 'object') {
    return Object.values(actual.fields).every((value) => compatible(value, expected.value));
  }
  if (expected.kind === 'map' && actual.kind === 'map') return compatible(actual.value, expected.value);
  if (actual.kind !== expected.kind) return false;
  if (actual.kind === 'list') return compatible(actual.item, expected.item);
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
  if (type.kind === 'map') return `map[string, ${displayType(type.value)}]`;
  if (type.kind === 'union') return type.members.map(displayType).join(' | ');
  if (type.kind === 'object') return 'object';
  if (type.kind === 'function') return `function with ${type.parameters.length} parameter(s)`;
  return type.kind;
}

function nonNullable(type) {
  if (!type || type.kind !== 'union') return type;
  const members = type.members.filter((member) => member.kind !== 'none');
  return members.length === 1 ? members[0] : type;
}

function typeFromSyntax(node, aliases, genericNames = new Set(), resolving = new Set()) {
  if (!node) return any;
  if (node.type === 'GroupType') return typeFromSyntax(node.inner, aliases, genericNames, resolving);
  if (node.type === 'NamedType') {
    if (genericNames.has(node.name)) return any;
    if (node.name === 'any') return any;
    if (node.name === 'number') return number;
    if (node.name === 'string') return string;
    if (node.name === 'bool') return bool;
    if (node.name === 'none') return none;
    if (aliases.has(node.name)) {
      if (resolving.has(node.name)) return any;
      const next = new Set(resolving);
      next.add(node.name);
      return typeFromSyntax(aliases.get(node.name), aliases, genericNames, next);
    }
    return any;
  }
  if (node.type === 'UnionType') {
    return unionOf(node.members.map((member) => typeFromSyntax(member, aliases, genericNames, resolving)));
  }
  if (node.type === 'GenericType') {
    const baseName = node.base.name;
    const args = node.arguments.map((argument) => typeFromSyntax(argument, aliases, genericNames, resolving));
    if (baseName === 'list') return { kind: 'list', item: args[0] || any };
    if (baseName === 'map') return { kind: 'map', key: args[0] || string, value: args[1] || any };
    return any;
  }
  if (node.type === 'ObjectType') {
    const fields = {};
    for (const property of node.properties) fields[property.name] = typeFromSyntax(property.type, aliases, genericNames, resolving);
    return { kind: 'object', fields };
  }
  if (node.type === 'FunctionType') {
    return {
      kind: 'function',
      parameters: node.parameters.map((parameter) => typeFromSyntax(parameter, aliases, genericNames, resolving)),
      result: typeFromSyntax(node.returnType, aliases, genericNames, resolving),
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

function editDistance(left, right) {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (left[i - 1] === right[j - 1] ? 0 : 1));
      previous = old;
    }
  }
  return row[right.length];
}

class Checker {
  constructor(source, filename, imports) {
    this.source = source;
    this.filename = filename;
    this.imports = imports;
    this.problems = [];
    this.scopes = [new Map()];
    this.aliases = new Map();
    this.returnTypes = [];
    this.genericNames = new Set();
    this.declarePrelude();
  }

  declarePrelude() {
    const global = this.scopes[0];
    for (const [name, signature] of Object.entries(stdlibTypes)) {
      const functionType = { kind: 'function', parameters: signature.parameters, result: signature.result };
      global.set(name, { type: functionType, signature, builtin: true });
    }
    for (const [name, type] of Object.entries(stdlibValues)) global.set(name, { type, builtin: true });
    for (const name of javascriptGlobals) global.set(name, { type: any, builtin: true });
    for (const imported of this.imports) {
      for (const binding of imported.names || []) global.set(binding.local, { type: any, imported: true });
    }
  }

  addProblem(token, message, tip) {
    if (this.problems.length >= 50) return;
    const location = token && Number.isInteger(token.line)
      ? token
      : { line: 1, column: 1 };
    this.problems.push({
      filename: this.filename,
      line: location.line,
      column: location.column,
      message,
      tip,
      formatted: formatDiagnostic(location.line, location.column, message, this.source, tip),
    });
  }

  typeFor(node, generics = new Set()) {
    return typeFromSyntax(node, this.aliases, generics);
  }

  signatureFor(node) {
    const generics = new Set((node.typeParameters || []).map((parameter) => parameter.name));
    const params = node.paramTypes.map((type) => type ? this.typeFor(type, generics) : any);
    const result = node.returnType ? this.typeFor(node.returnType, generics) : any;
    return {
      parameters: params,
      result,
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
        scope.set(statement.name, { type: any });
      } else if (statement.type === 'EnumDeclaration') {
        scope.set(statement.name, { type: any });
        for (const variant of statement.variants) scope.set(variant.name, { type: any });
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

  suggest(name) {
    if (name.length < 3) return null;
    const candidates = new Set();
    for (const scope of this.scopes) {
      for (const key of scope.keys()) candidates.add(key);
    }
    let best = null;
    let score = Infinity;
    for (const candidate of candidates) {
      const distance = editDistance(name.toLowerCase(), candidate.toLowerCase());
      if (distance < score) {
        best = candidate;
        score = distance;
      }
    }
    const limit = name.length > 8 ? 2 : 1;
    return score <= limit ? best : null;
  }

  unknown(name, token) {
    const suggestion = this.suggest(name);
    const message = suggestion
      ? `unknown name '${name}'; did you mean '${suggestion}'?`
      : `unknown name '${name}'`;
    this.addProblem(token, message, 'define the name or check its spelling');
  }

  check(ast) {
    this.collectAliases(ast.body);
    this.registerDeclarations(ast.body, this.scopes[0]);
    for (const statement of ast.body) this.checkStatement(statement);
    return this.problems;
  }

  checkStatement(node) {
    switch (node.type) {
      case 'Assignment': {
        const valueType = this.infer(node.value);
        if (node.target) {
          const targetType = this.infer(node.target);
          if (node.operator !== '=') this.checkOperator(node.operator[0], targetType, valueType, node.token);
          return;
        }
        const scope = this.currentScope();
        const symbol = scope.get(node.name) || { type: any, declaredType: null };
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
              'change the value or change the annotation',
            );
          }
          symbol.type = symbol.declaredType || resultType;
        } else if (symbol.declaredType && !compatible(valueType, symbol.declaredType)) {
          this.addProblem(
            tokenOf(node.value) || node.token,
            `expected ${displayType(symbol.declaredType)} but got ${displayType(valueType)}`,
            'change the value or change the annotation',
          );
        } else {
          symbol.type = valueType;
        }
        scope.set(node.name, symbol);
        return;
      }
      case 'FunctionDeclaration':
        this.checkFunction(node);
        return;
      case 'IfStatement':
        this.infer(node.test);
        for (const statement of node.consequent) this.checkStatement(statement);
        for (const branch of node.elifs) {
          this.infer(branch.test);
          for (const statement of branch.consequent) this.checkStatement(statement);
        }
        if (node.alternate) for (const statement of node.alternate) this.checkStatement(statement);
        return;
      case 'WhileStatement':
        this.infer(node.test);
        for (const statement of node.body) this.checkStatement(statement);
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
        for (const statement of node.body) this.checkStatement(statement);
        return;
      }
      case 'ReturnStatement': {
        const actual = node.argument ? this.infer(node.argument) : none;
        const expected = this.returnTypes[this.returnTypes.length - 1];
        if (expected && !isAny(expected) && !compatible(actual, expected)) {
          this.addProblem(
            tokenOf(node.argument) || node.token,
            `return expected ${displayType(expected)} but got ${displayType(actual)}`,
            'change the returned value or the function return annotation',
          );
        }
        return;
      }
      case 'MatchStatement':
        this.infer(node.discriminant);
        for (const item of node.cases) {
          const scope = new Map();
          if (item.pattern.type === 'BindingPattern') scope.set(item.pattern.name, { type: any });
          if (item.pattern.type === 'VariantPattern') {
            for (const name of item.pattern.bindings) scope.set(name, { type: any });
          }
          this.registerDeclarations(item.body, scope);
          this.scopes.push(scope);
          for (const statement of item.body) this.checkStatement(statement);
          this.scopes.pop();
        }
        return;
      case 'ExpressionStatement':
        this.infer(node.expression);
        return;
      case 'TypeDeclaration':
      case 'TypeAliasDeclaration':
      case 'EnumDeclaration':
      case 'ClassDeclaration':
      case 'BreakStatement':
      case 'ContinueStatement':
        return;
      default:
        return;
    }
  }

  checkFunction(node) {
    const signature = this.signatureFor(node);
    const scope = new Map();
    this.registerDeclarations(node.body, scope);
    node.params.forEach((name, index) => {
      scope.set(name, { type: signature.parameters[index] || any });
    });
    this.scopes.push(scope);
    this.returnTypes.push(signature.result);
    for (const statement of node.body) this.checkStatement(statement);
    this.returnTypes.pop();
    this.scopes.pop();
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

    const checkedCount = Math.min(args.length, parameters.length);
    for (let index = 0; index < checkedCount; index++) {
      const actual = this.infer(args[index]);
      const expected = parameters[index] || any;
      if (!compatible(actual, expected)) {
        const name = signature && signature.name ? ` to '${signature.name}'` : '';
        this.addProblem(
          tokenOf(args[index]) || node.token,
          `argument ${index + 1}${name} expected ${displayType(expected)} but got ${displayType(actual)}`,
          'pass a value with the declared parameter type',
        );
      }
    }
    for (let index = checkedCount; index < args.length; index++) this.infer(args[index]);

    return signature ? signature.result : functionType.result || any;
  }

  checkOperator(operator, left, right, token) {
    left = nonNullable(left);
    right = nonNullable(right);
    if (isAny(left) || isAny(right)) return any;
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
        return symbol.type || any;
      }
      case 'ListExpression':
        return { kind: 'list', item: unionOf(node.elements.map((element) => this.infer(element))) };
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
        if (node.computed) this.infer(node.property);
        const property = node.computed
          ? node.property.type === 'Literal' ? String(node.property.value) : null
          : node.property.name;
        if (objectType.kind === 'object' && property !== null
            && Object.prototype.hasOwnProperty.call(objectType.fields, property)) return objectType.fields[property];
        if (objectType.kind === 'map') return objectType.value;
        if ((objectType.kind === 'list' || objectType.kind === 'string') && property === 'length') return number;
        return any;
      }
      case 'CallExpression': {
        if (node.callee.type === 'Identifier') {
          const symbol = this.lookup(node.callee.name);
          if (!symbol) {
            this.unknown(node.callee.name, node.callee.token);
            for (const argument of node.arguments) this.infer(argument);
            return any;
          }
          if (symbol.signature) return this.checkCall(node, symbol, node.arguments);
          if (symbol.type && symbol.type.kind === 'function') return this.checkCall(node, symbol, node.arguments);
          for (const argument of node.arguments) this.infer(argument);
          return any;
        }
        const calleeType = this.infer(node.callee);
        if (calleeType.kind === 'function') return this.checkCall(node, { type: calleeType }, node.arguments);
        for (const argument of node.arguments) this.infer(argument);
        return any;
      }
      case 'NewExpression':
        this.infer(node.callee);
        for (const argument of node.arguments) this.infer(argument);
        return any;
      case 'AwaitExpression':
        return this.infer(node.argument);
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
        const right = this.infer(node.right);
        if (node.operator === '..') return { kind: 'list', item: number };
        if (['+', '-', '*', '/', '%', '<', '>', '<=', '>='].includes(node.operator)) {
          return this.checkOperator(node.operator, left, right, node.token);
        }
        if (node.operator === 'and' || node.operator === 'or') return unionOf([left, right]);
        return bool;
      }
      case 'SuperExpression':
        return any;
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

function checkFile(filePath) {
  const absolute = path.resolve(filePath);
  const label = path.relative(process.cwd(), absolute) || path.basename(absolute);
  let source;
  try {
    source = fs.readFileSync(absolute, 'utf8');
  } catch (error) {
    return [{
      filename: label,
      formatted: `Nile file not found: ${label}`,
      message: `Nile file not found: ${label}`,
    }];
  }
  return checkSource(source, label);
}

module.exports = { checkSource, checkFile, compatible, typeFromSyntax, displayType };
