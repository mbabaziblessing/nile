'use strict';

const { diagnostic } = require('./errors');

/*
AST node shapes:
  Program: { type: 'Program', body: Statement[] }
  Assignment: { type: 'Assignment', name: string, operator: string, value: Expression }
  FunctionDeclaration: { type: 'FunctionDeclaration', name, params, async, body }
  IfStatement: { type: 'IfStatement', test, consequent, elifs: [{test, consequent}], alternate }
  WhileStatement: { type: 'WhileStatement', test, body }
  ForStatement: { type: 'ForStatement', name, iterable, inclusive, body }
  ReturnStatement: { type: 'ReturnStatement', argument: Expression|null }
  BreakStatement/ContinueStatement: { type }
  ExpressionStatement: { type: 'ExpressionStatement', expression }
  BinaryExpression: { type: 'BinaryExpression', operator, left, right }
  UnaryExpression: { type: 'UnaryExpression', operator, argument }
  AwaitExpression: { type: 'AwaitExpression', argument }
  Literal: { type: 'Literal', value }
  Identifier: { type: 'Identifier', name }
  CallExpression: { type: 'CallExpression', callee, arguments }
  MemberExpression: { type: 'MemberExpression', object, property, computed }
  ListExpression: { type: 'ListExpression', elements }
  ObjectExpression: { type: 'ObjectExpression', properties: [{key, value}] }
  InterpolatedString: { type:'InterpolatedString', parts:[{type:'Text',value}|{type:'Expression',expression}] }
*/

const { lex } = require('./lexer');

function parse(source) {
  return new Parser(lex(source), source).parse();
}

class Parser {
  constructor(tokens, source = '') {
    this.tokens = tokens;
    this.index = 0;
    this.source = source.replace(/\r\n?/g, '\n');
  }

  current() {
    return this.tokens[this.index];
  }

  peek(offset = 1) {
    return this.tokens[this.index + offset];
  }

  advance() {
    const token = this.current();
    this.index++;
    return token;
  }

  error(token, message) {
    const at = token || this.current();
    let tip = 'check the syntax near this token';
    if (/expected\s+['"]?:['"]?|: after/i.test(message) && /(if|while|for|elif|else|fn)/i.test(message)) tip = "add ':' at the end of the line";
    if (/indented block/i.test(message)) tip = 'add a 4-space-indented block below this line';
    if (/unclosed|missing/i.test(message)) tip = 'add the missing closing character';
    throw diagnostic(at.line, at.column, message, this.source, tip);
  }

  match(type, value) {
    const token = this.current();
    if (!token || token.type !== type || (value !== undefined && token.value !== value)) return false;
    this.advance();
    return true;
  }

  matchKeyword(value) {
    return this.match('KEYWORD', value);
  }

  isOperator(value) {
    return this.current() && this.current().type === 'OPERATOR' && this.current().value === value;
  }

  isSingleQuotedString(token) {
    const line = this.source.split('\n')[token.line - 1] || '';
    let index = line.indexOf("'");
    while (index >= 0) {
      let end = index + 1;
      while (end < line.length && line[end] !== "'") {
        if (line[end] === '\\') end += 2;
        else end++;
      }
      if (end < line.length) {
        const raw = line.slice(index + 1, end);
        if (raw === token.value) return true;
      }
      index = line.indexOf("'", end + 1);
    }
    return false;
  }

  skipNewlines() {
    while (this.current() && this.current().type === 'NEWLINE') this.advance();
  }

  parse() {
    const body = [];
    this.skipNewlines();
    while (this.current() && this.current().type !== 'EOF') {
      if (this.current().type === 'DEDENT') {
        this.advance();
        continue;
      }
      body.push(this.parseStatement());
      this.skipNewlines();
    }
    return { type: 'Program', body };
  }

  parseBlock() {
    this.skipNewlines();
    if (!this.match('INDENT')) this.error(this.current(), 'expected an indented block');
    const body = [];
    this.skipNewlines();
    while (this.current() && this.current().type !== 'EOF' && this.current().type !== 'DEDENT') {
      body.push(this.parseStatement());
      this.skipNewlines();
    }
    if (this.current() && this.current().type === 'DEDENT') this.advance();
    return body;
  }

  parseStatement() {
    const token = this.current();
    if (!token) this.error(token, 'expected a statement');

    if (token.type === 'KEYWORD' && (token.value === 'else' || token.value === 'elif')) {
      this.error(token, `${token.value} without a matching if`);
    }

    if (token.type === 'KEYWORD' && token.value === 'async') {
      this.advance();
      return this.parseFunction(true);
    }
    if (token.type === 'KEYWORD' && token.value === 'fn') return this.parseFunction(false);
    if (token.type === 'KEYWORD' && token.value === 'if') return this.parseIf();
    if (token.type === 'KEYWORD' && token.value === 'while') return this.parseWhile();
    if (token.type === 'KEYWORD' && token.value === 'for') return this.parseFor();
    if (token.type === 'KEYWORD' && token.value === 'return') return this.parseReturn();
    if (token.type === 'KEYWORD' && token.value === 'break') {
      this.advance();
      return { type: 'BreakStatement' };
    }
    if (token.type === 'KEYWORD' && token.value === 'continue') {
      this.advance();
      return { type: 'ContinueStatement' };
    }

    if (token.type === 'IDENTIFIER') {
      const nameToken = token;
      const next = this.peek();
      if (next && next.type === 'OPERATOR' && ['=', '+=', '-=', '*=', '/='].includes(next.value)) {
        this.advance();
        const operator = this.advance().value;
        const value = this.parseExpression();
        return { type: 'Assignment', name: nameToken.value, operator, value };
      }
      if (next && (next.type === 'DOT' || next.type === 'LBRACKET')) {
        const target = this.parsePostfix();
        if (target.type === 'MemberExpression' && this.current() && this.current().type === 'OPERATOR' &&
            ['=', '+=', '-=', '*=', '/='].includes(this.current().value)) {
          const operator = this.advance().value;
          const value = this.parseExpression();
          return { type: 'Assignment', target, operator, value };
        }
        return { type: 'ExpressionStatement', expression: target };
      }
    }

    const sourceLine = (this.source.split('\n')[token.line - 1] || '').trim();
    if (sourceLine.endsWith(':') && token.type === 'IDENTIFIER') {
      this.error(token, `unknown block '${token.value}'`);
    }

    return { type: 'ExpressionStatement', expression: this.parseExpression() };
  }

  parseFunction(isAsync) {
    if (!this.matchKeyword('fn')) this.error(this.current(), "expected 'fn' after 'async'");
    const name = this.current();
    if (!name || name.type !== 'IDENTIFIER') this.error(name, 'expected a function name');
    this.advance();
    if (!this.match('LPAREN')) this.error(this.current(), "expected '(' after the function name");
    const params = [];
    if (!this.match('RPAREN')) {
      while (true) {
        const param = this.current();
        if (!param || param.type !== 'IDENTIFIER') this.error(param, 'expected a parameter name');
        params.push(param.value);
        this.advance();
        if (this.match('COMMA')) continue;
        if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after function parameters");
        break;
      }
    }
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the function header");
    return { type: 'FunctionDeclaration', name: name.value, params, async: isAsync, body: this.parseBlock() };
  }

  parseIf() {
    this.advance();
    const test = this.parseExpression();
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the if condition");
    const consequent = this.parseBlock();
    const elifs = [];
    let alternate = null;
    while (this.matchKeyword('elif')) {
      const elifTest = this.parseExpression();
      if (!this.match('COLON')) this.error(this.current(), "expected ':' after the elif condition");
      elifs.push({ test: elifTest, consequent: this.parseBlock() });
    }
    if (this.matchKeyword('else')) {
      if (!this.match('COLON')) this.error(this.current(), "expected ':' after else");
      alternate = this.parseBlock();
    }
    return { type: 'IfStatement', test, consequent, elifs, alternate };
  }

  parseWhile() {
    this.advance();
    const test = this.parseExpression();
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the while condition");
    return { type: 'WhileStatement', test, body: this.parseBlock() };
  }

  parseFor() {
    this.advance();
    const name = this.current();
    if (!name || name.type !== 'IDENTIFIER') this.error(name, 'expected a variable name after for');
    this.advance();
    if (!this.matchKeyword('in')) this.error(this.current(), "expected 'in' after the for variable");
    const iterable = this.parseExpression();
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the for expression");
    return {
      type: 'ForStatement',
      name: name.value,
      iterable,
      inclusive: iterable.type === 'BinaryExpression' && iterable.operator === '..',
      body: this.parseBlock(),
    };
  }

  parseReturn() {
    this.advance();
    if (this.current() && !['NEWLINE', 'EOF', 'DEDENT'].includes(this.current().type)) {
      return { type: 'ReturnStatement', argument: this.parseExpression() };
    }
    return { type: 'ReturnStatement', argument: null };
  }

  parseExpression() {
    return this.parseOr();
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.matchKeyword('or')) left = { type: 'BinaryExpression', operator: 'or', left, right: this.parseAnd() };
    return left;
  }

  parseAnd() {
    let left = this.parseNot();
    while (this.matchKeyword('and')) left = { type: 'BinaryExpression', operator: 'and', left, right: this.parseNot() };
    return left;
  }

  parseNot() {
    if (this.matchKeyword('not')) {
      return { type: 'UnaryExpression', operator: 'not', argument: this.parseNot() };
    }
    return this.parseComparison();
  }

  parseComparison() {
    let left = this.parseAdditive();
    while (this.current()) {
      let operator;
      if (
        this.isOperator('==') || this.isOperator('!=') || this.isOperator('<') ||
        this.isOperator('>') || this.isOperator('<=') || this.isOperator('>=')
      ) {
        operator = this.advance().value;
      } else if (this.matchKeyword('in')) {
        operator = 'in';
      } else if (
        this.current().type === 'KEYWORD' && this.current().value === 'not' &&
        this.peek() && this.peek().type === 'KEYWORD' && this.peek().value === 'in'
      ) {
        this.advance();
        this.advance();
        operator = 'not in';
      } else {
        break;
      }
      left = { type: 'BinaryExpression', operator, left, right: this.parseAdditive() };
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.isOperator('+') || this.isOperator('-')) {
      const operator = this.advance().value;
      left = { type: 'BinaryExpression', operator, left, right: this.parseMultiplicative() };
    }
    if (this.isOperator('..')) {
      const operator = this.advance().value;
      left = { type: 'BinaryExpression', operator, left, right: this.parseMultiplicative() };
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    while (this.isOperator('*') || this.isOperator('/') || this.isOperator('%')) {
      const operator = this.advance().value;
      left = { type: 'BinaryExpression', operator, left, right: this.parseUnary() };
    }
    return left;
  }

  parseUnary() {
    if (this.isOperator('-')) {
      const operator = this.advance().value;
      return { type: 'UnaryExpression', operator, argument: this.parseUnary() };
    }
    if (this.match('IDENTIFIER', 'await')) {
      return { type: 'AwaitExpression', argument: this.parseUnary() };
    }
    return this.parsePostfix();
  }

  parsePostfix() {
    let expression = this.parsePrimary();
    while (true) {
      if (this.match('LPAREN')) {
        const args = [];
        if (!this.match('RPAREN')) {
          while (true) {
            args.push(this.parseExpression());
            if (this.match('COMMA')) continue;
            if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after function arguments");
            break;
          }
        }
        expression = { type: 'CallExpression', callee: expression, arguments: args };
      } else if (this.match('LBRACKET')) {
        const property = this.parseExpression();
        if (!this.match('RBRACKET')) this.error(this.current(), "expected ']' after index expression");
        expression = { type: 'MemberExpression', object: expression, property, computed: true };
      } else if (this.match('DOT')) {
        const property = this.current();
        if (!property || property.type !== 'IDENTIFIER') this.error(property, 'expected a property name after .');
        this.advance();
        expression = { type: 'MemberExpression', object: expression, property: { type: 'Identifier', name: property.value }, computed: false };
      } else {
        break;
      }
    }
    return expression;
  }

  parsePrimary() {
    const token = this.current();
    if (!token) this.error(token, 'expected an expression');

    if (token.type === 'NUMBER') {
      this.advance();
      return { type: 'Literal', value: Number(token.value) };
    }
    if (token.type === 'STRING') {
      this.advance();
      if (this.isSingleQuotedString(token)) {
        return { type: 'Literal', value: token.value };
      }
      return this.parseInterpolatedString([{ type: 'Text', value: token.value }], token);
    }
    if (token.type === 'INTERPOLATION_START') {
      return this.parseInterpolatedString([], token);
    }
    if (token.type === 'IDENTIFIER') {
      this.advance();
      return { type: 'Identifier', name: token.value };
    }
    if (token.type === 'KEYWORD') {
      if (['true', 'false', 'none'].includes(token.value)) {
        this.advance();
        const value = token.value === 'true' ? true : token.value === 'false' ? false : null;
        return { type: 'Literal', value };
      }
    }
    if (this.match('LPAREN')) {
      const expression = this.parseExpression();
      if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after expression");
      return expression;
    }
    if (this.match('LBRACKET')) {
      const elements = [];
      if (!this.match('RBRACKET')) {
        while (true) {
          elements.push(this.parseExpression());
          if (this.match('COMMA')) continue;
          if (!this.match('RBRACKET')) this.error(this.current(), "expected ']' after list items");
          break;
        }
      }
      return { type: 'ListExpression', elements };
    }
    if (this.match('LBRACE')) {
      const properties = [];
      if (!this.match('RBRACE')) {
        while (true) {
          const key = this.current();
          if (!key || (key.type !== 'IDENTIFIER' && key.type !== 'STRING')) this.error(key, 'expected an object key');
          this.advance();
          const keyNode = key.type === 'STRING'
            ? { type: 'Literal', value: key.value }
            : { type: 'Identifier', name: key.value };
          if (!this.match('COLON')) this.error(this.current(), "expected ':' after object key");
          properties.push({ key: keyNode, value: this.parseExpression() });
          if (this.match('COMMA')) continue;
          if (!this.match('RBRACE')) this.error(this.current(), "expected '}' after object properties");
          break;
        }
      }
      return { type: 'ObjectExpression', properties };
    }

    this.error(token, `unexpected token '${token.value}'`);
  }

  parseInterpolatedString(parts) {
    while (this.current() && this.current().type === 'INTERPOLATION_START') {
      this.advance();
      const expression = this.parseExpression();
      if (!this.match('INTERPOLATION_END')) this.error(this.current(), "expected '}' to end string interpolation");
      parts.push({ type: 'Expression', expression });
      if (this.current() && this.current().type === 'STRING') {
        parts.push({ type: 'Text', value: this.advance().value });
      } else if (this.current() && this.current().type === 'INTERPOLATION_START') {
        continue;
      } else {
        break;
      }
    }
    return { type: 'InterpolatedString', parts };
  }
}

module.exports = { parse, Parser };
