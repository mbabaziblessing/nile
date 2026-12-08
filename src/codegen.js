'use strict';

const { diagnostic } = require('./errors');

const PRELUDE = `function len(x) { return typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.keys(x).length : x.length; }
function range(a, b) { if (b === undefined) { b = a; a = 0; } var r = []; for (var i = a; i < b; i++) r.push(i); return r; }
function str(x) { return String(x); }
function num(x) { return Number(x); }
function keys(o) { return Object.keys(o); }
function to_json(x) { return JSON.stringify(x, null, 2); }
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
  constructor(source, initialNames) {
    this.source = source;
    this.scopes = [new Set(initialNames || [])];
    this.asyncStack = ['top'];
  }

  lineOf(text) {
    const lines = this.source.replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(text)) return i + 1;
    }
    return 1;
  }

  isDeclared(name) {
    return this.scopes.some((scope) => scope.has(name));
  }

  generate(ast) {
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
        return node.name;
      case 'UnaryExpression':
        if (node.operator === 'not') return '!(' + this.expression(node.argument) + ')';
        return '-(' + this.expression(node.argument) + ')';
      case 'BinaryExpression': {
        let operator = node.operator;
        if (operator === 'and') operator = '&&';
        else if (operator === 'or') operator = '||';
        else if (operator === '==') operator = '===';
        else if (operator === '!=') operator = '!==';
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
      case 'CallExpression':
        return this.expression(node.callee) + '(' + node.arguments.map((arg) => this.expression(arg)).join(', ') + ')';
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

function generate(ast, source = '', initialNames = []) {
  return new Generator(source, initialNames).generate(ast);
}

module.exports = { generate, PRELUDE };
