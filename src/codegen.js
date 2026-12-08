'use strict';

const { diagnostic } = require('./errors');

const PRELUDE = `function len(x) { return typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.keys(x).length : x.length; }
function range(a, b) { if (b === undefined) { b = a; a = 0; } var r = []; for (var i = a; i < b; i++) r.push(i); return r; }
function str(x) { return String(x); }
function num(x) { return Number(x); }
function keys(o) { return Object.keys(o); }
function values(o) { return Object.values(o); }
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
async function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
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

  generate(ast) {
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
          return [pad + 'var ' + node.name + ' = ' + value + ';'];
        }
        return [pad + node.name + ' ' + node.operator + ' ' + value + ';'];
      }
      case 'FunctionDeclaration': {
        this.scopes[this.scopes.length - 1].add(node.name);
        this.scopes.push(new Set(node.params));
        this.asyncStack.push(node.async ? 'asyncfn' : 'fn');
        const body = this.generateStatements(node.body, indent + 1);
        this.asyncStack.pop();
        this.scopes.pop();
        return [
          pad + (node.async ? 'async ' : '') + 'function ' + node.name + '(' + node.params.join(', ') + ') {',
          ...body,
          pad + '}',
        ];
      }
      case 'ClassDeclaration':
        return this.generateClass(node, pad, indent);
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
      this.classContexts.pop();
      this.asyncStack.pop();
      this.scopes.pop();
      const methodName = method.name === 'init' ? 'constructor' : method.name;
      out.push('  '.repeat(indent + 1) + (method.async ? 'async ' : '') + methodName + '(' + params.join(', ') + ') {');
      out.push(...body);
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
        if (node.name === 'print') return 'console.log';
        if (node.name === 'true') return 'true';
        if (node.name === 'false') return 'false';
        if (node.name === 'none') return 'null';
        if (node.name === 'self' && this.classContexts.length) return 'this';
        return node.name;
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

module.exports = { generate, PRELUDE };
