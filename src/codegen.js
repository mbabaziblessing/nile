'use strict';

const { diagnostic } = require('./errors');

function identifierNames(ast, initialNames) {
  const names = new Set(initialNames || []);
  const collect = (value) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(collect);
      return;
    }
    if (typeof value.name === 'string') names.add(value.name);
    if (Array.isArray(value.params)) value.params.forEach((name) => names.add(name));
    if (Array.isArray(value.bindings)) value.bindings.forEach((name) => names.add(name));
    Object.values(value).forEach(collect);
  };
  collect(ast);
  return names;
}

function keywordIdentifierMap(ast, initialNames) {
  const names = identifierNames(ast, initialNames);
  const mapped = new Map();
  if (names.has('for')) {
    let name = '__nile_for';
    let index = 0;
    while (names.has(name)) name = '__nile_for_' + (++index);
    mapped.set('for', name);
  }
  return mapped;
}

function javascriptIdentifier(name, ast, initialNames) {
  return keywordIdentifierMap(ast, initialNames).get(name) || name;
}

const PRELUDE = `function len(x) { return typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.keys(x).length : x.length; }
function range(a, b) { if (b === undefined) { b = a; a = 0; } var r = []; for (var i = a; i < b; i++) r.push(i); return r; }
function str(x) { return String(x); }
function num(x) { return Number(x); }
function keys(o) { return Object.keys(o); }
function values(o) { return Object.values(o); }
function to_object(pairs) {
  var object = {};
  pairs.forEach(function (pair) {
    Object.defineProperty(object, String(pair[0]), {
      value: pair[1], writable: true, enumerable: true, configurable: true
    });
  });
  return object;
}
function to_json(x) { return JSON.stringify(x, null, 2); }
function from_json(text) {
  try { return JSON.parse(text); }
  catch (e) { throw new Error('invalid JSON: ' + e.message); }
}
function upper(s) { return String(s).toUpperCase(); }
function lower(s) { return String(s).toLowerCase(); }
function trim(s) { return String(s).trim(); }
function split(s, sep) { return String(s).split(String(sep)); }
function join(list, sep) { return list.join(sep); }
function replace(s, a, b) { return String(s).replaceAll(String(a), String(b)); }
function starts_with(s, prefix) { return String(s).startsWith(String(prefix)); }
function ends_with(s, suffix) { return String(s).endsWith(String(suffix)); }
function sorted(list) {
  var copy = list.slice();
  var numeric = copy.every(function (item) { return typeof item === 'number'; });
  return copy.sort(numeric
    ? function (a, b) { return a - b; }
    : function (a, b) { return String(a).localeCompare(String(b)); });
}
function reverse(list) { return list.slice().reverse(); }
function sum(list) { return list.reduce(function (total, item) { return total + item; }, 0); }
function min(list) { return list.length ? list.reduce(function (a, b) { return a < b ? a : b; }) : null; }
function max(list) { return list.length ? list.reduce(function (a, b) { return a > b ? a : b; }) : null; }
function first(list) { return list.length ? list[0] : null; }
function last(list) { return list.length ? list[list.length - 1] : null; }
function unique(list) { return Array.from(new Set(list)); }
function map(list, fn) { return list.map(function (item) { return fn(item); }); }
function filter(list, fn) { return list.filter(function (item) { return fn(item); }); }
function find(list, fn) {
  for (var i = 0; i < list.length; i++) if (fn(list[i])) return list[i];
  return null;
}
function abs(x) { return Math.abs(x); }
function round(x) { return Math.round(x); }
function floor(x) { return Math.floor(x); }
function ceil(x) { return Math.ceil(x); }
function sqrt(x) { return Math.sqrt(x); }
function pow(a, b) { return Math.pow(a, b); }
function random() { return Math.random(); }
function random_int(a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; }
var PI = Math.PI;
function now() { return Date.now(); }
function today() { return new Date().toISOString().slice(0, 10); }
function sleep(ms) { return __nile_task(function () { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }, null); }
var __nile_fs = typeof require === 'function' ? require('fs') : null;
function __nile_file_failure(action, filePath, error) {
  var reason = error && error.code === 'ENOENT' ? 'file or folder does not exist' : (error && error.message ? error.message : String(error));
  throw new Error('Nile file error: ' + action + ' "' + filePath + '": ' + reason);
}
function read_file(filePath) {
  var p = String(filePath);
  if (!__nile_fs) return __nile_file_failure('read', p, 'Node.js file access is unavailable');
  try { return __nile_fs.readFileSync(p, 'utf8'); } catch (e) { return __nile_file_failure('read', p, e); }
}
function write_file(filePath, text) {
  var p = String(filePath);
  if (!__nile_fs) return __nile_file_failure('write', p, 'Node.js file access is unavailable');
  try { __nile_fs.writeFileSync(p, String(text), 'utf8'); } catch (e) { return __nile_file_failure('write', p, e); }
}
function append_file(filePath, text) {
  var p = String(filePath);
  if (!__nile_fs) return __nile_file_failure('append', p, 'Node.js file access is unavailable');
  try { __nile_fs.appendFileSync(p, String(text), 'utf8'); } catch (e) { return __nile_file_failure('append', p, e); }
}
function file_exists(filePath) {
  if (!__nile_fs) return __nile_file_failure('check', String(filePath), 'Node.js file access is unavailable');
  return __nile_fs.existsSync(String(filePath));
}
function list_files(folder) {
  var p = String(folder);
  if (!__nile_fs) return __nile_file_failure('list', p, 'Node.js file access is unavailable');
  try { return __nile_fs.readdirSync(p); } catch (e) { return __nile_file_failure('list', p, e); }
}
function make_folder(folder) {
  var p = String(folder);
  if (!__nile_fs) return __nile_file_failure('create folder', p, 'Node.js file access is unavailable');
  try { __nile_fs.mkdirSync(p, { recursive: true }); } catch (e) { return __nile_file_failure('create folder', p, e); }
}
function delete_file(filePath) {
  var p = String(filePath);
  if (!__nile_fs) return __nile_file_failure('delete', p, 'Node.js file access is unavailable');
  try { __nile_fs.unlinkSync(p); } catch (e) { return __nile_file_failure('delete', p, e); }
}
function __nile_contains(container, value) {
  if (typeof container === 'string') return container.includes(String(value));
  if (Array.isArray(container)) return container.includes(value);
  if (container !== null && typeof container === 'object') {
    return Object.prototype.hasOwnProperty.call(container, value);
  }
  return false;
}
var __nile_meta = Symbol('nile value');
function __nile_render(value) {
  var meta = value[__nile_meta];
  if (!meta) return String(value);
  if (!meta.fields.length) return meta.kind === 'enum' ? meta.variant : meta.name + '()';
  var parts = meta.fields.map(function (field) {
    return field + '=' + String(value[field]);
  });
  var label = meta.kind === 'enum' ? meta.variant : meta.name;
  return label + '(' + parts.join(', ') + ')';
}
function __nile_tag(value, meta) {
  Object.defineProperty(value, __nile_meta, { value: meta });
  Object.defineProperty(value, Symbol.toPrimitive, {
    value: function () { return __nile_render(value); }
  });
  return value;
}
function __nile_make_record(name, fields, values) {
  var value = {};
  fields.forEach(function (field, index) {
    Object.defineProperty(value, field, { value: values[index], writable: true, enumerable: true, configurable: true });
  });
  return __nile_tag(value, { kind: 'record', name: name, fields: fields });
}
function __nile_make_enum(enumName, variant, fields, values) {
  var value = {};
  fields.forEach(function (field, index) {
    Object.defineProperty(value, field, { value: values[index], writable: true, enumerable: true, configurable: true });
  });
  return __nile_tag(value, {
    kind: 'enum',
    name: enumName,
    variant: variant,
    fields: fields
  });
}
function __nile_is_variant(value, enumName, variant) {
  if (value === null || typeof value !== 'object') return false;
  var meta = value[__nile_meta];
  return !!meta && meta.kind === 'enum' && meta.name === enumName && meta.variant === variant;
}
function __nile_enum_constructor(enumName, variant, fields) {
  return function () {
    if (arguments.length !== fields.length) {
      throw new Error('Nile enum error: ' + variant + ' expects ' + fields.length
        + ' value(s) but got ' + arguments.length);
    }
    return __nile_make_enum(enumName, variant, fields, Array.prototype.slice.call(arguments));
  };
}
var Result = Object.create(null);
var __nile_try_return = Symbol('nile Result propagation');
var __nile_tasks = [];
var __nile_main_finished = false;
Result.Ok = __nile_enum_constructor('Result', 'Ok', ['value']);
Result.Err = __nile_enum_constructor('Result', 'Err', ['error']);
var Ok = Result.Ok;
var Err = Result.Err;
function __nile_is_ok(value) { return __nile_is_variant(value, 'Result', 'Ok'); }
function __nile_is_err(value) { return __nile_is_variant(value, 'Result', 'Err'); }
function is_ok(value) { return __nile_is_ok(value); }
function is_err(value) { return __nile_is_err(value); }
function unwrap(value) {
  if (__nile_is_ok(value)) return value.value;
  if (__nile_is_err(value)) throw new Error('Nile Result error: cannot unwrap ' + String(value));
  throw new Error('Nile Result error: unwrap expected a Result value but got ' + String(value));
}
function unwrap_or(value, fallback) { return __nile_is_ok(value) ? value.value : fallback; }
function __nile_error_text(error) { return error && error.message ? error.message : String(error); }
function __nile_task(work, sourceLine) {
  var state = { observed: false, settled: false, error: null, reported: false, sourceLine: sourceLine };
  __nile_tasks.push(state);
  var promise;
  try { promise = Promise.resolve(work()); }
  catch (error) { promise = Promise.reject(error); }
  state.promise = promise.then(function (value) {
    state.settled = true;
    return value;
  }, function (error) {
    state.settled = true;
    state.error = error;
    if (__nile_main_finished) __nile_report_task_failure(state);
    throw error;
  });
  state.promise.catch(function () {});
  return {
    then: function (resolve, reject) {
      state.observed = true;
      return state.promise.then(resolve, reject);
    }
  };
}
function __nile_report_task_failure(state) {
  if (state.reported || state.observed || !state.settled || !state.error) return;
  state.reported = true;
  console.error('Nile error: task failed: ' + __nile_error_text(state.error)
    + (state.sourceLine ? ' (spawned at line ' + state.sourceLine + ')' : ''));
  if (typeof process !== 'undefined') process.exitCode = 1;
}
function __nile_report_unobserved_tasks() {
  __nile_main_finished = true;
  __nile_tasks.forEach(__nile_report_task_failure);
}
function all(tasks) {
  return __nile_task(function () {
    return Promise.all(tasks.map(function (task) { return Promise.resolve(task); }));
  }, null);
}
function all_results(tasks) {
  return __nile_task(function () {
    return Promise.all(tasks.map(function (task) {
      return Promise.resolve(task).then(Ok, function (error) { return Err(__nile_error_text(error)); });
    }));
  }, null);
}
function race(tasks) {
  return __nile_task(function () {
    return Promise.race(tasks.map(function (task) { return Promise.resolve(task); }));
  }, null);
}
function attempt(fn) {
  var args = Array.prototype.slice.call(arguments, 1);
  try {
    var value = fn.apply(null, args);
    if (value && typeof value.then === 'function') {
      return value.then(Ok, function (error) { return Err(__nile_error_text(error)); });
    }
    return Ok(value);
  } catch (error) {
    return Err(__nile_error_text(error));
  }
}
function __nile_try(value) {
  if (__nile_is_ok(value)) return value.value;
  if (__nile_is_err(value)) throw { [__nile_try_return]: value };
  throw new Error('Nile ? error: expected a Result value but got ' + String(value));
}
function __nile_print() {
  var values = Array.prototype.slice.call(arguments).map(function (value) {
    return value !== null && typeof value === 'object' && value[__nile_meta] ? String(value) : value;
  });
  console.log.apply(console, values);
}
function __nile_equal(a, b, pairs) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  var leftMeta = a[__nile_meta];
  var rightMeta = b[__nile_meta];
  if (!!leftMeta !== !!rightMeta) return false;
  if (leftMeta && (leftMeta.kind !== rightMeta.kind || leftMeta.name !== rightMeta.name
      || leftMeta.variant !== rightMeta.variant)) return false;
  for (var i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === a && pairs[i][1] === b) return true;
  }
  pairs.push([a, b]);
  var leftKeys = Object.keys(a);
  var rightKeys = Object.keys(b);
  if (leftKeys.length !== rightKeys.length) return false;
  for (var j = 0; j < leftKeys.length; j++) {
    var key = leftKeys[j];
    if (!Object.prototype.hasOwnProperty.call(b, key)
        || !__nile_equal(a[key], b[key], pairs)) return false;
  }
  return true;
}
function equals(a, b) { return __nile_equal(a, b, []); }
async function __send(url, options) {
  var res = await fetch(url, options);
  var text = await res.text();
  var data = text;
  try { data = JSON.parse(text); } catch (e) {}
  return { status: res.status, ok: res.ok, data: data };
}
async function get(url, headers) { return __send(url, { headers: headers || {} }); }
async function post(url, body, headers) {
  var h = Object.assign({ 'Content-Type': 'application/json' }, headers || {});
  return __send(url, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) });
}
`;

class Generator {
  constructor(source, initialNames, initialClasses) {
    this.source = source;
    this.scopes = [new Set(initialNames || [])];
    this.asyncStack = ['top'];
    this.classNames = new Set(initialClasses || []);
    this.classContexts = [];
  }

  lineOf(text) {
    const lines = this.source.replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(text)) return i + 1;
    }
    return 1;
  }

  isDeclared(name) {
    return this.scopes[this.scopes.length - 1].has(name);
  }

  identifierName(name) {
    return this.keywordIdentifiers.get(name) || name;
  }

  generate(ast) {
    this.usedNames = identifierNames(ast, this.scopes[0]);
    this.keywordIdentifiers = keywordIdentifierMap(ast, this.scopes[0]);
    for (const statement of ast.body) {
      if (statement.type === 'ClassDeclaration') this.classNames.add(statement.name);
    }
    const body = this.generateStatements(ast.body, 0);
    return body.map((line) => '  ' + line).join('\n');
  }

  generateStatements(statements, indent) {
    const pad = '  '.repeat(indent);
    const out = [];
    for (const statement of statements) {
      out.push(...this.generateStatement(statement, pad, indent));
    }
    return out;
  }

  generateStatement(node, pad, indent) {
    switch (node.type) {
      case 'Assignment': {
        const value = this.expression(node.value);
        if (node.target) {
          return [pad + this.expression(node.target) + ' ' + node.operator + ' ' + value + ';'];
        }
        if (node.operator === '=' && !this.isDeclared(node.name)) {
          this.scopes[this.scopes.length - 1].add(node.name);
          return [pad + 'var ' + this.identifierName(node.name) + ' = ' + value + ';'];
        }
        return [pad + this.identifierName(node.name) + ' ' + node.operator + ' ' + value + ';'];
      }
      case 'FunctionDeclaration': {
        this.scopes[this.scopes.length - 1].add(node.name);
        this.scopes.push(new Set(node.params));
        this.asyncStack.push(node.async ? 'asyncfn' : 'fn');
        const body = this.generateStatements(node.body, indent + 1);
        const protectedBody = this.wrapTryBody(body, pad, this.containsTryExpression(node.body));
        this.asyncStack.pop();
        this.scopes.pop();
        return [
          pad + (node.async ? 'async ' : '') + 'function ' + node.name + '(' + node.params.join(', ') + ') {',
          ...protectedBody,
          pad + '}',
        ];
      }
      case 'ClassDeclaration':
        return this.generateClass(node, pad, indent);
      case 'TypeDeclaration':
        return this.generateType(node, pad);
      case 'TypeAliasDeclaration':
        return [];
      case 'EnumDeclaration':
        return this.generateEnum(node, pad);
      case 'MatchStatement':
        return this.generateMatch(node, pad, indent);
      case 'IfStatement': {
        const out = [pad + 'if (' + this.expression(node.test) + ') {'];
        out.push(...this.generateStatements(node.consequent, indent + 1));
        for (const elif of node.elifs) {
          out.push(pad + '} else if (' + this.expression(elif.test) + ') {');
          out.push(...this.generateStatements(elif.consequent, indent + 1));
        }
        if (node.alternate) {
          out.push(pad + '} else {');
          out.push(...this.generateStatements(node.alternate, indent + 1));
        }
        out.push(pad + '}');
        return out;
      }
      case 'WhileStatement': {
        const out = [pad + 'while (' + this.expression(node.test) + ') {'];
        out.push(...this.generateStatements(node.body, indent + 1));
        out.push(pad + '}');
        return out;
      }
      case 'ForStatement': {
        let out;
        if (node.inclusive) {
          const start = this.expression(node.iterable.left);
          const end = this.expression(node.iterable.right);
          this.scopes[this.scopes.length - 1].add(node.name);
          out = [pad + 'for (var ' + node.name + ' = ' + start + '; ' + node.name + ' <= ' + end + '; ' + node.name + '++) {'];
        } else {
          this.scopes[this.scopes.length - 1].add(node.name);
          out = [pad + 'for (var ' + node.name + ' of ' + this.expression(node.iterable) + ') {'];
        }
        out.push(...this.generateStatements(node.body, indent + 1));
        out.push(pad + '}');
        return out;
      }
      case 'ReturnStatement':
        return [pad + 'return' + (node.argument ? ' ' + this.expression(node.argument) : '') + ';'];
      case 'BreakStatement':
        return [pad + 'break;'];
      case 'ContinueStatement':
        return [pad + 'continue;'];
      case 'ExpressionStatement':
        return [pad + this.expression(node.expression) + ';'];
      default:
        throw new Error('unknown AST statement: ' + node.type);
    }
  }

  generateType(node, pad) {
    this.scopes[this.scopes.length - 1].add(node.name);
    const fields = node.fields.map((field) => field.name);
    const minimum = node.fields.reduce(
      (lastRequired, field, index) => field.hasDefault ? lastRequired : index + 1,
      0,
    );
    const names = fields.join(', ');
    const expectation = minimum === fields.length
      ? `${fields.length} value${fields.length === 1 ? '' : 's'} (${names})`
      : `${minimum} to ${fields.length} values (${names})`;
    const values = node.fields.map((field, index) => field.hasDefault
      ? `(arguments.length > ${index} ? arguments[${index}] : ${this.expression(field.defaultValue)})`
      : `arguments[${index}]`);
    return [
      pad + 'var ' + node.name + ' = function () {',
      pad + '  if (arguments.length < ' + minimum + ' || arguments.length > ' + fields.length + ') {',
      pad + '    throw new Error(' + JSON.stringify(`Nile type error: ${node.name} expects ${expectation} but got `) + ' + arguments.length);',
      pad + '  }',
      pad + '  return __nile_make_record(' + JSON.stringify(node.name) + ', '
        + JSON.stringify(fields) + ', [' + values.join(', ') + ']);',
      pad + '};',
    ];
  }

  generateEnum(node, pad) {
    this.scopes[this.scopes.length - 1].add(node.name);
    const out = [pad + 'var ' + node.name + ' = Object.create(null);'];
    for (const variant of node.variants) {
      const fields = variant.fields.map((field) => field.name);
      this.scopes[this.scopes.length - 1].add(variant.name);
      const value = fields.length
        ? `__nile_enum_constructor(${JSON.stringify(node.name)}, ${JSON.stringify(variant.name)}, ${JSON.stringify(fields)})`
        : `__nile_make_enum(${JSON.stringify(node.name)}, ${JSON.stringify(variant.name)}, [], [])`;
      out.push(pad + node.name + '[' + JSON.stringify(variant.name) + '] = ' + value + ';');
      out.push(pad + 'var ' + variant.name + ' = ' + node.name + '[' + JSON.stringify(variant.name) + '];');
    }
    return out;
  }

  generateMatch(node, pad, indent) {
    let temp;
    do {
      temp = `__nile_match_${this.matchCounter || 0}`;
      this.matchCounter = (this.matchCounter || 0) + 1;
    } while (this.usedNames.has(temp));
    this.usedNames.add(temp);
    this.scopes[this.scopes.length - 1].add(temp);
    const out = [pad + 'var ' + temp + ' = ' + this.expression(node.discriminant) + ';'];
    for (let index = 0; index < node.cases.length; index++) {
      const item = node.cases[index];
      const pattern = item.pattern;
      const condition = pattern.type === 'WildcardPattern' || pattern.type === 'BindingPattern'
        ? 'true'
        : pattern.type === 'LiteralPattern'
          ? temp + ' === ' + this.expression({ type: 'Literal', value: pattern.value })
          : `__nile_is_variant(${temp}, ${JSON.stringify(pattern.enumName)}, ${JSON.stringify(pattern.variantName)})`;
      out.push(pad + (index === 0 ? 'if (' : '} else if (') + condition + ') {');
      const bindings = pattern.type === 'BindingPattern'
        ? [[pattern.name, temp]]
        : pattern.type === 'VariantPattern'
          ? pattern.bindings.map((name, bindingIndex) => [name, `${temp}[${JSON.stringify(pattern.fields[bindingIndex])}]`])
          : [];
      this.scopes.push(new Set(bindings.map(([name]) => name)));
      for (const [name, value] of bindings) out.push('  '.repeat(indent + 1) + 'let ' + name + ' = ' + value + ';');
      out.push(...this.generateStatements(item.body, indent + 1));
      this.scopes.pop();
    }
    out.push(pad + '} else {');
    out.push('  '.repeat(indent + 1) + 'throw new Error("Nile match error: no case matched value " + String(' + temp + '));');
    out.push(pad + '}');
    return out;
  }

  containsTryExpression(value) {
    if (!value || typeof value !== 'object') return false;
    if (Array.isArray(value)) return value.some((item) => this.containsTryExpression(item));
    if (value.type === 'TryExpression') return true;
    if (value.type === 'FunctionDeclaration' || value.type === 'ClassDeclaration') return false;
    return Object.values(value).some((item) => this.containsTryExpression(item));
  }

  wrapTryBody(body, pad, shouldWrap) {
    if (!shouldWrap) return body;
    const errorName = this.uniqueName('__nile_try_error');
    return [
      pad + '  try {',
      ...body.map((line) => '  ' + line),
      pad + '  } catch (' + errorName + ') {',
      pad + '    if (' + errorName + ' && Object.prototype.hasOwnProperty.call(' + errorName
        + ', __nile_try_return)) return ' + errorName + '[__nile_try_return];',
      pad + '    throw ' + errorName + ';',
      pad + '  }',
    ];
  }

  uniqueName(prefix) {
    let index = 0;
    let name = prefix;
    while (this.usedNames.has(name)) name = prefix + '_' + (++index);
    this.usedNames.add(name);
    return name;
  }

  findExpressionNode(node, type) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = this.findExpressionNode(item, type);
        if (found) return found;
      }
      return null;
    }
    if (node.type === type) return node;
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') return null;
    for (const value of Object.values(node)) {
      const found = this.findExpressionNode(value, type);
      if (found) return found;
    }
    return null;
  }

  listComprehension(node) {
    const awaited = this.findExpressionNode(node, 'AwaitExpression');
    const outerContext = this.asyncStack[this.asyncStack.length - 1];
    if (awaited && outerContext === 'fn') {
      const token = awaited.token;
      throw diagnostic(
        token.line,
        token.column,
        "'await' can only be used inside an 'async fn' or at the top level of the file",
        this.source,
        "move 'await' into an 'async fn' or remove it",
      );
    }

    const items = this.uniqueName('__nile_comprehension');
    const names = new Set();
    for (const clause of node.clauses) {
      if (clause.kind === 'for') names.add(clause.name);
    }
    this.scopes.push(names);
    this.asyncStack.push(awaited ? 'asyncfn' : 'fn');

    const emitClauses = (index) => {
      if (index >= node.clauses.length) {
        return items + '.push(' + this.expression(node.element) + ');';
      }
      const clause = node.clauses[index];
      if (clause.kind === 'if') {
        return 'if (' + this.expression(clause.condition) + ') {'
          + emitClauses(index + 1) + '}';
      }
      if (clause.iterable.type === 'BinaryExpression' && clause.iterable.operator === '..') {
        const start = this.expression(clause.iterable.left);
        const end = this.expression(clause.iterable.right);
        return 'for (var ' + clause.name + ' = ' + start + '; ' + clause.name + ' <= ' + end
          + '; ' + clause.name + '++) {' + emitClauses(index + 1) + '}';
      }
      return 'for (var ' + clause.name + ' of ' + this.expression(clause.iterable) + ') {'
        + emitClauses(index + 1) + '}';
    };

    const clauses = emitClauses(0);
    this.asyncStack.pop();
    this.scopes.pop();
    const body = 'var ' + items + ' = []; ' + clauses + ' return ' + items + ';';
    const functionExpression = (awaited ? 'async ' : '') + '() => {' + body + '}';
    return (awaited ? '(await ' : '') + '(' + functionExpression + ')()' + (awaited ? ')' : '');
  }

  generateClass(node, pad, indent) {
    this.classNames.add(node.name);
    this.scopes[this.scopes.length - 1].add(node.name);
    const parent = node.parent ? ' extends ' + node.parent : '';
    const out = [pad + 'class ' + node.name + parent + ' {'];
    for (const method of node.methods) {
      const params = method.params.slice(1);
      this.scopes.push(new Set(params));
      this.asyncStack.push(method.async ? 'asyncfn' : 'fn');
      this.classContexts.push({ name: node.name, parent: node.parent, method: method.name });
      const body = this.generateStatements(method.body, indent + 2);
      const protectedBody = this.wrapTryBody(body, '  '.repeat(indent + 1), this.containsTryExpression(method.body));
      this.classContexts.pop();
      this.asyncStack.pop();
      this.scopes.pop();
      const methodName = method.name === 'init' ? 'constructor' : method.name;
      out.push('  '.repeat(indent + 1) + (method.async ? 'async ' : '') + methodName + '(' + params.join(', ') + ') {');
      out.push(...protectedBody);
      out.push('  '.repeat(indent + 1) + '}');
    }
    out.push(pad + '}');
    return out;
  }

  codegenError(node, message, tip) {
    const token = node && node.token;
    throw diagnostic(
      token && token.line || 1,
      token && token.column || 1,
      message,
      this.source,
      tip,
    );
  }

  expression(node) {
    if (!node) return '';
    switch (node.type) {
      case 'Literal':
        if (node.value === null) return 'null';
        if (typeof node.value === 'string') return JSON.stringify(node.value);
        return String(node.value);
      case 'Identifier':
        if (node.name === 'print') return '__nile_print';
        if (node.name === 'true') return 'true';
        if (node.name === 'false') return 'false';
        if (node.name === 'none') return 'null';
        if (node.name === 'self' && this.classContexts.length) return 'this';
        return this.identifierName(node.name);
      case 'SuperExpression':
        if (!this.classContexts.length || !this.classContexts[this.classContexts.length - 1].parent) {
          this.codegenError(node, 'super can only be used inside a subclass method', 'use super only inside a method of a subclass');
        }
        return 'super';
      case 'UnaryExpression':
        if (node.operator === 'not') return '!(' + this.expression(node.argument) + ')';
        return '-(' + this.expression(node.argument) + ')';
      case 'BinaryExpression': {
        let operator = node.operator;
        if (operator === 'and') operator = '&&';
        else if (operator === 'or') operator = '||';
        else if (operator === '==') operator = '===';
        else if (operator === '!=') operator = '!==';
        if (operator === 'in') {
          return '__nile_contains(' + this.expression(node.right) + ', ' + this.expression(node.left) + ')';
        }
        if (operator === 'not in') {
          return '!__nile_contains(' + this.expression(node.right) + ', ' + this.expression(node.left) + ')';
        }
        if (operator === '..') return this.expression(node.left) + '..' + this.expression(node.right);
        return '(' + this.expression(node.left) + ' ' + operator + ' ' + this.expression(node.right) + ')';
      }
      case 'AwaitExpression': {
        if (this.asyncStack[this.asyncStack.length - 1] === 'fn') {
          const line = this.lineOf('await');
          const column = (this.source.split('\n')[line - 1] || '').indexOf('await') + 1 || 1;
          throw diagnostic(
            line,
            column,
            "'await' can only be used inside an 'async fn' or at the top level of the file",
            this.source,
            "move 'await' into an 'async fn' or remove it",
          );
        }
        return '(await ' + this.expression(node.argument) + ')';
      }
      case 'TryExpression':
        return '__nile_try(' + this.expression(node.argument) + ')';
      case 'SpawnExpression':
        return '__nile_task(function () { return ' + this.expression(node.argument) + '; }, '
          + node.token.line + ')';
      case 'CallExpression': {
        const args = node.arguments.map((arg) => this.expression(arg)).join(', ');
        if (node.callee.type === 'SuperExpression') {
          const context = this.classContexts[this.classContexts.length - 1];
          if (!context || !context.parent || context.method !== 'init') {
            this.codegenError(node.callee, 'super(...) can only be used in a subclass init method', 'call super(...) only from the subclass init method');
          }
          return 'super(' + args + ')';
        }
        const callee = this.expression(node.callee);
        if (node.callee.type === 'Identifier' && this.classNames.has(node.callee.name)) {
          return 'new ' + callee + '(' + args + ')';
        }
        return callee + '(' + args + ')';
      }
      case 'NewExpression':
        return 'new ' + this.expression(node.callee) + '('
          + node.arguments.map((arg) => this.expression(arg)).join(', ') + ')';
      case 'MemberExpression': {
        const object = this.expression(node.object);
        if (node.computed) return object + '[' + this.expression(node.property) + ']';
        return object + '.' + node.property.name;
      }
      case 'ListExpression':
        return '[' + node.elements.map((element) => this.expression(element)).join(', ') + ']';
      case 'ListComprehension':
        return this.listComprehension(node);
      case 'ObjectExpression':
        return '{' + node.properties.map((property) => {
          const key = property.key.type === 'Identifier'
            ? property.key.name
            : JSON.stringify(property.key.value);
          return key + ': ' + this.expression(property.value);
        }).join(', ') + '}';
      case 'InterpolatedString': {
        let output = '`';
        for (const part of node.parts) {
          if (part.type === 'Text') {
            output += templateText(part.value);
          } else {
            output += '${' + this.expression(part.expression) + '}';
          }
        }
        return output + '`';
      }
      default:
        throw new Error('unknown AST expression: ' + node.type);
    }
  }
}

function templateText(text) {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\${/g, '\\${');
}

function generate(ast, source = '', initialNames = [], initialClasses = []) {
  return new Generator(source, initialNames, initialClasses).generate(ast);
}

module.exports = { generate, PRELUDE, javascriptIdentifier };
