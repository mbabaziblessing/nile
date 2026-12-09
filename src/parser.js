'use strict';

const { diagnostic } = require('./errors');

/*
AST node shapes:
  Program: { type: 'Program', body: Statement[] }
  Assignment: { type: 'Assignment', name: string, operator: string, value: Expression, annotation?: TypeExpression, token? }
  FunctionDeclaration: { type: 'FunctionDeclaration', name, params, paramTypes, paramTokens, returnType, typeParameters, async, body, token }
  ClassDeclaration: { type: 'ClassDeclaration', name, parent: string|null, methods: FunctionDeclaration[] }
  TypeDeclaration: { type: 'TypeDeclaration', name, fields: [{name, annotation: TypeExpression|null, defaultValue, hasDefault, token}], token }
  TypeAliasDeclaration: { type: 'TypeAliasDeclaration', name, value: TypeExpression, token }
  EnumDeclaration: { type: 'EnumDeclaration', name, variants: [{name, fields: [{name, annotation: TypeExpression|null, hasDefault, token}], token}], token }
  MatchStatement: { type: 'MatchStatement', discriminant, cases: [{pattern, body, token}], token }
  WildcardPattern: { type: 'WildcardPattern', token }
  BindingPattern: { type: 'BindingPattern', name, token }
  LiteralPattern: { type: 'LiteralPattern', value, token }
  VariantPattern: { type: 'VariantPattern', enumName, variantName, fields, bindings, token }
  TypeExpression nodes:
    NamedType: { type: 'NamedType', name, token }
    GenericType: { type: 'GenericType', base: NamedType, arguments: TypeExpression[], token }
    UnionType: { type: 'UnionType', members: TypeExpression[], token }
    ObjectType: { type: 'ObjectType', properties: [{name, type, token}], token }
    FunctionType: { type: 'FunctionType', parameters: TypeExpression[], returnType, token }
    GroupType: { type: 'GroupType', inner, token }
  IfStatement: { type: 'IfStatement', test, consequent, elifs: [{test, consequent}], alternate }
  WhileStatement: { type: 'WhileStatement', test, body }
  ForStatement: { type: 'ForStatement', name, iterable, inclusive, body }
  ReturnStatement: { type: 'ReturnStatement', argument: Expression|null, token }
  BreakStatement/ContinueStatement: { type }
  ExpressionStatement: { type: 'ExpressionStatement', expression }
  BinaryExpression: { type: 'BinaryExpression', operator, left, right }
  UnaryExpression: { type: 'UnaryExpression', operator, argument }
  TryExpression: { type: 'TryExpression', argument, token }
  SpawnExpression: { type: 'SpawnExpression', argument: CallExpression, token }
  ListComprehension: { type: 'ListComprehension', element, clauses: [{ kind: 'for', name, iterable, token }|{ kind: 'if', condition, token }], token }
  AwaitExpression: { type: 'AwaitExpression', argument }
  NewExpression: { type: 'NewExpression', callee, arguments }
  SuperExpression: { type: 'SuperExpression', token }
  Literal: { type: 'Literal', value }
  Identifier: { type: 'Identifier', name }
  CallExpression: { type: 'CallExpression', callee, arguments }
  MemberExpression: { type: 'MemberExpression', object, property, computed }
  ListExpression: { type: 'ListExpression', elements }
  ObjectExpression: { type: 'ObjectExpression', properties: [{key, value}] }
  InterpolatedString: { type:'InterpolatedString', parts:[{type:'Text',value}|{type:'Expression',expression}] }
  Expression nodes retain source tokens where needed for diagnostics.
*/

const { lex } = require('./lexer');

function parse(source, options = {}) {
  return new Parser(lex(source), source, options).parse();
}

class Parser {
  constructor(tokens, source = '', options = {}) {
    this.tokens = tokens;
    this.index = 0;
    this.source = source.replace(/\r\n?/g, '\n');
    this.classStack = [];
    this.enums = new Map();
    this.variantOwners = new Map();
    this.dataNames = new Set();
    this.functionDepth = 0;
    this.listDepth = 0;
    const resultVariants = [
      { name: 'Ok', fields: [{ name: 'value' }] },
      { name: 'Err', fields: [{ name: 'error' }] },
    ];
    this.enums.set('Result', { name: 'Result', variants: resultVariants });
    for (const variant of resultVariants) {
      this.variantOwners.set(variant.name, {
        enumName: 'Result',
        ownerId: 'builtin:Result',
        variant,
      });
    }
    for (const info of options.enums || []) {
      const imported = { name: info.enumName, variants: info.variants };
      this.enums.set(info.localName, imported);
      for (const variant of info.variants) {
        this.variantOwners.set(variant.name, {
          enumName: info.enumName,
          ownerId: info.owner || info.enumName,
          variant,
        });
      }
    }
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
    if (/class body/i.test(message)) tip = 'add at least one 4-space-indented fn method';
    if (/first parameter/i.test(message)) tip = "add 'self' as the first method parameter";
    if (/super.*before|before.*super/i.test(message)) tip = 'call super(...) before using self in the constructor';
    if (/super can only|super requires/i.test(message)) tip = 'use super only inside a method of a subclass';
    if (/super\(\).*only/i.test(message)) tip = 'call super(...) only from the subclass init method';
    if (/init cannot be async/i.test(message)) tip = 'move async setup into a separate async method';
    if (/unknown variant/i.test(message)) tip = 'use a variant declared in an enum';
    if (/variant .* fields but the pattern gives/i.test(message)) tip = 'bind exactly one name for each variant field';
    if (/duplicate variant|duplicate type or enum name/i.test(message)) tip = 'use a unique name for each declaration';
    if (/duplicate field/i.test(message)) tip = 'give each field a unique name';
    if (/expected a type|type expression/i.test(message)) tip = 'add a type name such as number, string or a declared type';
    if (/expected '\]'|close generic/i.test(message)) tip = "add a closing ']' to finish the type";
    if (/can only be used inside a function/i.test(message)) tip = 'return the Result from a function or move ? inside one';
    if (/postfix.*followed by an expression/i.test(message)) tip = 'put ? directly after the Result expression';
    if (/spawn.*followed by a call expression/i.test(message)) tip = 'write spawn function_name(arguments)';
    if (/object comprehensions are not implemented/i.test(message)) tip = 'use a list comprehension with to_object(pairs); object comprehensions are planned';
    if (/not supported inside a list comprehension/i.test(message)) tip = 'handle the Result outside the comprehension because ? returns from the enclosing function';
    if (/annotated variable/i.test(message)) tip = "add '= value' after the variable type";
    if (/self parameter must not have/i.test(message)) tip = "leave 'self' unannotated";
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
    if (token.type === 'KEYWORD' && token.value === 'class') return this.parseClass();
    if (token.type === 'KEYWORD' && token.value === 'fn') return this.parseFunction(false);
    if (token.type === 'KEYWORD' && token.value === 'if') return this.parseIf();
    if (token.type === 'KEYWORD' && token.value === 'while') return this.parseWhile();
    if (token.type === 'KEYWORD' && token.value === 'for') {
      if (this.peek() && this.peek().type === 'OPERATOR'
          && ['=', '+=', '-=', '*=', '/='].includes(this.peek().value)) {
        const nameToken = this.advance();
        const operator = this.advance().value;
        return {
          type: 'Assignment',
          name: nameToken.value,
          operator,
          value: this.parseExpression(),
          token: nameToken,
        };
      }
      return this.parseFor();
    }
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
      if (token.value === 'type' && this.peek() && this.peek().type === 'IDENTIFIER'
          && this.peek(2) && this.peek(2).type === 'OPERATOR' && this.peek(2).value === '=') {
        return this.parseTypeAlias();
      }
      if (token.value === 'type' && this.peek() && this.peek().type === 'IDENTIFIER'
          && this.peek(2) && this.peek(2).type === 'COLON') {
        return this.parseTypeDeclaration();
      }
      if (token.value === 'enum' && this.peek() && this.peek().type === 'IDENTIFIER'
          && this.peek(2) && this.peek(2).type === 'COLON') {
        return this.parseEnumDeclaration();
      }
      if (token.value === 'match' && this.isMatchHeader()) return this.parseMatch();
      const nameToken = token;
      const next = this.peek();
      if (next && next.type === 'COLON') {
        this.advance();
        this.advance();
        const annotation = this.parseTypeExpression();
        if (!this.isOperator('=')) this.error(this.current(), "expected '=' and a value after the annotated variable type");
        this.advance();
        return {
          type: 'Assignment',
          name: nameToken.value,
          operator: '=',
          value: this.parseExpression(),
          annotation,
          token: nameToken,
        };
      }
      if (next && next.type === 'OPERATOR' && ['=', '+=', '-=', '*=', '/='].includes(next.value)) {
        this.advance();
        const operator = this.advance().value;
        const value = this.parseExpression();
        return { type: 'Assignment', name: nameToken.value, operator, value, token: nameToken };
      }
      if (next && (next.type === 'DOT' || next.type === 'LBRACKET')) {
        const target = this.parsePostfix();
        if (target.type === 'MemberExpression' && this.current() && this.current().type === 'OPERATOR' &&
            ['=', '+=', '-=', '*=', '/='].includes(this.current().value)) {
          const operator = this.advance().value;
          const value = this.parseExpression();
          return { type: 'Assignment', target, operator, value, token: target.token };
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

  isMatchHeader() {
    let depth = 0;
    for (let i = this.index + 1; i < this.tokens.length; i++) {
      const type = this.tokens[i].type;
      if (type === 'NEWLINE' || type === 'DEDENT' || type === 'EOF') return false;
      if (['LPAREN', 'LBRACKET', 'LBRACE'].includes(type)) depth++;
      else if (['RPAREN', 'RBRACKET', 'RBRACE'].includes(type)) depth--;
      else if (type === 'COLON' && depth === 0) return true;
    }
    return false;
  }

  parseTypeAlias() {
    const declarationToken = this.advance();
    const nameToken = this.advance();
    if (this.dataNames.has(nameToken.value) || this.enums.has(nameToken.value)) {
      this.error(nameToken, `duplicate type or enum name '${nameToken.value}'`);
    }
    this.advance();
    const value = this.parseTypeExpression();
    if (!['NEWLINE', 'DEDENT', 'EOF'].includes(this.current().type)) {
      this.error(this.current(), 'unexpected token after the type alias');
    }
    this.dataNames.add(nameToken.value);
    return { type: 'TypeAliasDeclaration', name: nameToken.value, value, token: declarationToken };
  }

  parseTypeExpression() {
    const first = this.parsePostfixType();
    const members = first.type === 'UnionType' ? first.members.slice() : [first];
    let unionToken = first.token;
    while (this.isOperator('|')) {
      unionToken = this.advance();
      const member = this.parsePostfixType();
      if (member.type === 'UnionType') members.push(...member.members);
      else members.push(member);
    }
    return members.length === 1 ? members[0] : { type: 'UnionType', members, token: unionToken };
  }

  parsePostfixType() {
    let type = this.parsePrimaryType();
    while (this.isOperator('?')) {
      const token = this.advance();
      const members = type.type === 'UnionType' ? type.members.slice() : [type];
      members.push({ type: 'NamedType', name: 'none', token });
      type = { type: 'UnionType', members, token };
    }
    return type;
  }

  parsePrimaryType() {
    const token = this.current();
    if (!token) this.error(token, 'expected a type expression');
    if (token.type === 'IDENTIFIER' || (token.type === 'KEYWORD' && token.value === 'none')) {
      this.advance();
      const base = { type: 'NamedType', name: token.value, token };
      if (!this.match('LBRACKET')) return base;
      const argumentsList = [];
      if (this.current() && this.current().type === 'RBRACKET') {
        this.error(this.current(), 'a generic type needs at least one type argument');
      }
      while (true) {
        argumentsList.push(this.parseTypeExpression());
        if (this.match('COMMA')) continue;
        if (!this.match('RBRACKET')) this.error(this.current(), "expected ']' to close generic type arguments");
        break;
      }
      return { type: 'GenericType', base, arguments: argumentsList, token };
    }
    if (token.type === 'KEYWORD' && token.value === 'fn') {
      this.advance();
      if (!this.match('LPAREN')) this.error(this.current(), "expected '(' after 'fn' in a function type");
      const parameters = [];
      if (!this.match('RPAREN')) {
        while (true) {
          parameters.push(this.parseTypeExpression());
          if (this.match('COMMA')) continue;
          if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after function type parameters");
          break;
        }
      }
      if (!this.match('OPERATOR', '->')) this.error(this.current(), "expected '->' and a return type in a function type");
      const returnType = this.parseTypeExpression();
      return { type: 'FunctionType', parameters, returnType, token };
    }
    if (this.match('LBRACE')) {
      const properties = [];
      if (!this.match('RBRACE')) {
        while (true) {
          const property = this.current();
          if (!property || property.type !== 'IDENTIFIER') this.error(property, 'expected an object type field name');
          this.advance();
          if (!this.match('COLON')) this.error(this.current(), "expected ':' after an object type field name");
          properties.push({ name: property.value, type: this.parseTypeExpression(), token: property });
          if (this.match('COMMA')) {
            if (this.match('RBRACE')) break;
            continue;
          }
          if (!this.match('RBRACE')) this.error(this.current(), "expected '}' after object type fields");
          break;
        }
      }
      return { type: 'ObjectType', properties, token };
    }
    if (this.match('LPAREN')) {
      const inner = this.parseTypeExpression();
      if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after the grouped type");
      return { type: 'GroupType', inner, token };
    }
    this.error(token, 'expected a type expression');
  }

  parseTypeField(allowDefault) {
    const fieldToken = this.current();
    if (!fieldToken || fieldToken.type !== 'IDENTIFIER') this.error(fieldToken, 'expected a field name');
    this.advance();
    let annotation = null;
    let defaultValue = null;
    let hasDefault = false;
    if (this.match('COLON')) annotation = this.parseTypeExpression();
    if (allowDefault && this.isOperator('=')) {
      this.advance();
      defaultValue = this.parseExpression();
      hasDefault = true;
    }
    const afterField = this.current();
    if (!afterField || !['NEWLINE', 'DEDENT', 'EOF', 'COMMA', 'RPAREN'].includes(afterField.type)) {
      this.error(afterField, 'unexpected token after the field declaration');
    }
    return { name: fieldToken.value, annotation, defaultValue, hasDefault, token: fieldToken };
  }

  parseTypeDeclaration() {
    const declarationToken = this.advance();
    const nameToken = this.advance();
    if (this.dataNames.has(nameToken.value) || this.enums.has(nameToken.value)) {
      this.error(nameToken, `duplicate type or enum name '${nameToken.value}'`);
    }
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the type name");
    this.skipNewlines();
    if (!this.match('INDENT')) this.error(declarationToken, 'expected an indented type body');
    const fields = [];
    while (this.current() && !['EOF', 'DEDENT'].includes(this.current().type)) {
      const field = this.parseTypeField(true);
      if (fields.some((existing) => existing.name === field.name)) {
        this.error(field.token, `duplicate field '${field.name}' in type '${nameToken.value}'`);
      }
      fields.push(field);
      this.skipNewlines();
    }
    if (this.current() && this.current().type === 'DEDENT') this.advance();
    if (!fields.length) this.error(declarationToken, `type '${nameToken.value}' must declare at least one field`);
    this.dataNames.add(nameToken.value);
    return { type: 'TypeDeclaration', name: nameToken.value, fields, token: declarationToken };
  }

  parseEnumDeclaration() {
    const declarationToken = this.advance();
    const nameToken = this.advance();
    if (this.dataNames.has(nameToken.value) || this.enums.has(nameToken.value)) {
      this.error(nameToken, `duplicate type or enum name '${nameToken.value}'`);
    }
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the enum name");
    this.skipNewlines();
    if (!this.match('INDENT')) this.error(declarationToken, 'expected an indented enum body');
    const variants = [];
    const enumInfo = { name: nameToken.value, variants };
    this.enums.set(nameToken.value, enumInfo);
    const ownerId = `local:${nameToken.value}`;
    while (this.current() && !['EOF', 'DEDENT'].includes(this.current().type)) {
      const variantToken = this.current();
      if (!variantToken || variantToken.type !== 'IDENTIFIER') this.error(variantToken, 'expected an enum variant name');
      if (!/^[A-Z]/.test(variantToken.value)) this.error(variantToken, 'enum variant names must start with a capital letter');
      this.advance();
      const fields = [];
      if (this.match('LPAREN')) {
        if (!this.match('RPAREN')) {
          while (true) {
            const field = this.parseTypeField(false);
            if (fields.some((existing) => existing.name === field.name)) {
              this.error(field.token, `duplicate field '${field.name}' in variant '${variantToken.value}'`);
            }
            fields.push(field);
            if (this.match('COMMA')) continue;
            if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after variant fields");
            break;
          }
        }
      }
      const owner = this.variantOwners.get(variantToken.value);
      if (owner && owner.ownerId !== ownerId) {
        this.error(
          variantToken,
          `variant '${variantToken.value}' is defined by both enums '${owner.enumName}' and '${nameToken.value}'`,
        );
      }
      if (owner) this.error(variantToken, `duplicate variant '${variantToken.value}' in enum '${nameToken.value}'`);
      const variant = { name: variantToken.value, fields, token: variantToken };
      variants.push(variant);
      this.variantOwners.set(variant.name, { enumName: nameToken.value, ownerId, variant });
      this.skipNewlines();
    }
    if (this.current() && this.current().type === 'DEDENT') this.advance();
    if (!variants.length) this.error(declarationToken, `enum '${nameToken.value}' must declare at least one variant`);
    this.dataNames.add(nameToken.value);
    return { type: 'EnumDeclaration', name: nameToken.value, variants, token: declarationToken };
  }

  parseMatch() {
    const matchToken = this.advance();
    const discriminant = this.parseExpression();
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the match value");
    this.skipNewlines();
    if (!this.match('INDENT')) this.error(matchToken, 'expected an indented match body');
    const cases = [];
    while (this.current() && !['EOF', 'DEDENT'].includes(this.current().type)) {
      const token = this.current();
      const pattern = this.parseMatchPattern();
      if (!this.match('COLON')) this.error(this.current(), "expected ':' after the match pattern");
      const body = this.parseBlock();
      if (!body.length) this.error(token, 'a match case needs an indented block');
      cases.push({ pattern, body, token });
      this.skipNewlines();
    }
    if (this.current() && this.current().type === 'DEDENT') this.advance();
    if (!cases.length) this.error(matchToken, 'match must contain at least one case');
    return { type: 'MatchStatement', discriminant, cases, token: matchToken };
  }

  parseMatchPattern() {
    const token = this.current();
    if (!token) this.error(token, 'expected a match pattern');
    if (token.type === 'NUMBER') {
      this.advance();
      return { type: 'LiteralPattern', value: Number(token.value), token };
    }
    if (token.type === 'STRING') {
      this.advance();
      return { type: 'LiteralPattern', value: token.value, token };
    }
    if (token.type === 'KEYWORD' && ['true', 'false', 'none'].includes(token.value)) {
      this.advance();
      return {
        type: 'LiteralPattern',
        value: token.value === 'true' ? true : token.value === 'false' ? false : null,
        token,
      };
    }
    if (token.type !== 'IDENTIFIER') this.error(token, 'expected a match pattern');
    this.advance();
    if (token.value === '_') return { type: 'WildcardPattern', token };
    if (/^[a-z]/.test(token.value)) return { type: 'BindingPattern', name: token.value, token };

    let enumName = null;
    let variantName = token.value;
    let enumInfo;
    let patternToken = token;
    if (this.match('DOT')) {
      const variantToken = this.current();
      if (!variantToken || variantToken.type !== 'IDENTIFIER') this.error(variantToken, 'expected an enum variant after .');
      this.advance();
      enumInfo = this.enums.get(token.value);
      if (!enumInfo) this.error(variantToken, `unknown variant '${variantToken.value}' in enum '${token.value}'`);
      enumName = enumInfo.name;
      variantName = variantToken.value;
      patternToken = variantToken;
    } else {
      const owner = this.variantOwners.get(variantName);
      if (!owner) this.error(token, `unknown variant '${variantName}'`);
      enumName = owner.enumName;
      enumInfo = { variants: [owner.variant] };
    }
    const variant = enumInfo.variants.find((candidate) => candidate.name === variantName);
    if (!variant) this.error(patternToken, `unknown variant '${variantName}' in enum '${enumName}'`);
    const bindings = [];
    if (this.match('LPAREN')) {
      if (!this.match('RPAREN')) {
        while (true) {
          const binding = this.current();
          if (!binding || binding.type !== 'IDENTIFIER') this.error(binding, 'expected a name for each variant field');
          bindings.push(binding.value);
          this.advance();
          if (this.match('COMMA')) continue;
          if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after variant pattern");
          break;
        }
      }
    }
    if (bindings.length !== variant.fields.length) {
      this.error(
        patternToken,
        `variant '${variantName}' has ${variant.fields.length} fields but the pattern gives ${bindings.length} names`,
      );
    }
    return {
      type: 'VariantPattern',
      enumName,
      variantName,
      fields: variant.fields.map((field) => field.name),
      bindings,
      token: patternToken,
    };
  }

  parseClass() {
    const classToken = this.advance();
    const name = this.current();
    if (!name || name.type !== 'IDENTIFIER') this.error(name, 'expected a class name');
    this.advance();

    let parent = null;
    if (this.match('LPAREN')) {
      const parentToken = this.current();
      if (!parentToken || parentToken.type !== 'IDENTIFIER') this.error(parentToken, 'expected a parent class name');
      parent = parentToken.value;
      this.advance();
      if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after the parent class name");
    }
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the class header");

    this.skipNewlines();
    if (!this.match('INDENT')) {
      this.error(classToken, 'class body must contain at least one method');
    }

    const methods = [];
    const context = { name: name.value, parent, method: null };
    this.classStack.push(context);
    try {
      this.skipNewlines();
      while (this.current() && this.current().type !== 'EOF' && this.current().type !== 'DEDENT') {
        const methodStart = this.current();
        let isAsync = false;
        if (this.matchKeyword('async')) {
          isAsync = true;
          if (!this.current() || this.current().type !== 'KEYWORD' || this.current().value !== 'fn') {
            this.error(this.current(), "expected 'fn' after 'async' in a class");
          }
          context.method = this.peek(1) && this.peek(1).value;
        } else if (this.current().type === 'KEYWORD' && this.current().value === 'fn') {
          context.method = this.peek(1) && this.peek(1).value;
        } else {
          this.error(methodStart, 'class bodies may contain only fn methods');
        }

        const method = this.parseFunction(isAsync);
        context.method = null;
        if (method.params[0] !== 'self') {
          this.error(methodStart, `method '${method.name}' must have 'self' as its first parameter`);
        }
        if (method.paramTypes[0] !== null) {
          this.error(method.paramTokens[0], "a class method's self parameter must not have a type annotation");
        }
        if (method.name === 'init' && methods.some((existing) => existing.name === 'init')) {
          this.error(methodStart, 'a class can only have one init method');
        }
        if (isAsync && method.name === 'init') {
          this.error(methodStart, 'init cannot be async because JavaScript constructors must be synchronous');
        }
        if (parent && method.name === 'init') this.validateSubclassInit(method, methodStart);
        methods.push(method);
        this.skipNewlines();
      }
      if (this.current() && this.current().type === 'DEDENT') this.advance();
    } finally {
      this.classStack.pop();
    }

    if (methods.length === 0) this.error(classToken, 'class body must contain at least one method');
    return { type: 'ClassDeclaration', name: name.value, parent, methods };
  }

  validateSubclassInit(method, methodToken) {
    const isSuperCall = (node) => node
      && node.type === 'ExpressionStatement'
      && node.expression.type === 'CallExpression'
      && node.expression.callee.type === 'SuperExpression';
    const superIndex = method.body.findIndex(isSuperCall);
    if (superIndex < 0) {
      this.error(methodToken, "a subclass init method must call super(...) before using self");
    }

    const findSelf = (node) => {
      if (!node || typeof node !== 'object') return null;
      if (node.type === 'Identifier' && node.name === 'self') return node.token;
      for (const value of Object.values(node)) {
        const found = Array.isArray(value)
          ? value.map(findSelf).find(Boolean)
          : findSelf(value);
        if (found) return found;
      }
      return null;
    };
    const selfBeforeSuper = method.body.slice(0, superIndex).map(findSelf).find(Boolean);
    const selfInSuperArguments = method.body[superIndex].expression.arguments.map(findSelf).find(Boolean);
    if (selfBeforeSuper || selfInSuperArguments) {
      this.error(selfBeforeSuper || selfInSuperArguments, "super(...) must be called before any use of self");
    }
  }

  parseFunction(isAsync) {
    if (!this.matchKeyword('fn')) this.error(this.current(), "expected 'fn' after 'async'");
    const name = this.current();
    if (!name || name.type !== 'IDENTIFIER') this.error(name, 'expected a function name');
    this.advance();
    const typeParameters = [];
    if (this.match('LBRACKET')) {
      if (this.match('RBRACKET')) this.error(name, 'a generic function needs at least one type parameter');
      while (true) {
        const parameter = this.current();
        if (!parameter || parameter.type !== 'IDENTIFIER') this.error(parameter, 'expected a generic type parameter name');
        if (typeParameters.some((existing) => existing.name === parameter.value)) {
          this.error(parameter, `duplicate generic type parameter '${parameter.value}'`);
        }
        typeParameters.push({ name: parameter.value, token: parameter });
        this.advance();
        if (this.match('COMMA')) continue;
        if (!this.match('RBRACKET')) this.error(this.current(), "expected ']' after generic type parameters");
        break;
      }
    }
    if (!this.match('LPAREN')) this.error(this.current(), "expected '(' after the function name");
    const params = [];
    const paramTypes = [];
    const paramTokens = [];
    if (!this.match('RPAREN')) {
      while (true) {
        const param = this.current();
        if (!param || param.type !== 'IDENTIFIER') this.error(param, 'expected a parameter name');
        params.push(param.value);
        paramTokens.push(param);
        this.advance();
        paramTypes.push(this.match('COLON') ? this.parseTypeExpression() : null);
        if (this.match('COMMA')) continue;
        if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after function parameters");
        break;
      }
    }
    const returnType = this.match('OPERATOR', '->') ? this.parseTypeExpression() : null;
    if (!this.match('COLON')) this.error(this.current(), "expected ':' after the function header");
    this.functionDepth++;
    let body;
    try {
      body = this.parseBlock();
    } finally {
      this.functionDepth--;
    }
    return {
      type: 'FunctionDeclaration',
      name: name.value,
      params,
      paramTypes,
      paramTokens,
      returnType,
      typeParameters,
      async: isAsync,
      body,
      token: name,
    };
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
    const token = this.advance();
    if (this.current() && !['NEWLINE', 'EOF', 'DEDENT'].includes(this.current().type)) {
      return { type: 'ReturnStatement', argument: this.parseExpression(), token };
    }
    return { type: 'ReturnStatement', argument: null, token };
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
      let operatorToken;
      if (
        this.isOperator('==') || this.isOperator('!=') || this.isOperator('<') ||
        this.isOperator('>') || this.isOperator('<=') || this.isOperator('>=')
      ) {
        operatorToken = this.advance();
        operator = operatorToken.value;
      } else if (this.matchKeyword('in')) {
        operator = 'in';
        operatorToken = this.tokens[this.index - 1];
      } else if (
        this.current().type === 'KEYWORD' && this.current().value === 'not' &&
        this.peek() && this.peek().type === 'KEYWORD' && this.peek().value === 'in'
      ) {
        operatorToken = this.advance();
        this.advance();
        operator = 'not in';
      } else {
        break;
      }
      left = { type: 'BinaryExpression', operator, left, right: this.parseAdditive(), token: operatorToken };
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.isOperator('+') || this.isOperator('-')) {
      const token = this.advance();
      const operator = token.value;
      left = { type: 'BinaryExpression', operator, left, right: this.parseMultiplicative(), token };
    }
    if (this.isOperator('..')) {
      const token = this.advance();
      const operator = token.value;
      left = { type: 'BinaryExpression', operator, left, right: this.parseMultiplicative(), token };
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    while (this.isOperator('*') || this.isOperator('/') || this.isOperator('%')) {
      const token = this.advance();
      const operator = token.value;
      left = { type: 'BinaryExpression', operator, left, right: this.parseUnary(), token };
    }
    return left;
  }

  parseUnary() {
    if (this.match('KEYWORD', 'new')) return this.parsePostfixTail(this.parseNew());
    if (this.isOperator('-')) {
      const token = this.advance();
      return { type: 'UnaryExpression', operator: token.value, argument: this.parseUnary(), token };
    }
    if (this.current().type === 'IDENTIFIER' && this.current().value === 'spawn'
        && this.peek() && this.peek().column > this.current().column + 'spawn'.length
        && this.peek().type !== 'LPAREN'
        && this.isExpressionStart(this.peek())) {
      const token = this.advance();
      const argument = this.parsePostfix();
      if (argument.type !== 'CallExpression') this.error(token, "'spawn' must be followed by a call expression");
      return { type: 'SpawnExpression', argument, token };
    }
    if (this.current().type === 'IDENTIFIER' && this.current().value === 'await') {
      const token = this.advance();
      let argument = this.parseUnary();
      const postfixTokens = [];
      while (argument.type === 'TryExpression') {
        postfixTokens.push(argument.token);
        argument = argument.argument;
      }
      let expression = { type: 'AwaitExpression', argument, token };
      for (const postfixToken of postfixTokens.reverse()) {
        expression = { type: 'TryExpression', argument: expression, token: postfixToken };
      }
      return expression;
    }
    return this.parsePostfix();
  }

  parseNew() {
    const calleeToken = this.current();
    let callee = this.parsePrimary();
    while (true) {
      if (this.match('DOT')) {
        const property = this.current();
        if (!property || property.type !== 'IDENTIFIER') this.error(property, 'expected a property name after .');
        this.advance();
        callee = {
          type: 'MemberExpression',
          object: callee,
          property: { type: 'Identifier', name: property.value, token: property },
          computed: false,
          token: property,
        };
      } else if (this.match('LBRACKET')) {
        const property = this.parseExpression();
        if (!this.match('RBRACKET')) this.error(this.current(), "expected ']' after index expression");
        callee = { type: 'MemberExpression', object: callee, property, computed: true, token: property.token || property };
      } else {
        break;
      }
    }
    if (!this.match('LPAREN')) this.error(calleeToken, "expected '(' and constructor arguments after new");
    const args = [];
    if (!this.match('RPAREN')) {
      while (true) {
        args.push(this.parseExpression());
        if (this.match('COMMA')) continue;
        if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after constructor arguments");
        break;
      }
    }
    return { type: 'NewExpression', callee, arguments: args, token: calleeToken };
  }

  parsePostfix() {
    return this.parsePostfixTail(this.parsePrimary());
  }

  parsePostfixTail(expression) {
    while (true) {
      const callToken = this.current();
      if (this.match('LPAREN')) {
        if (expression.type === 'SuperExpression') {
          const context = this.classStack[this.classStack.length - 1];
          if (!context || context.method !== 'init') {
            this.error(expression.token, 'super(...) can only be used in a subclass init method');
          }
        }
        const args = [];
        if (!this.match('RPAREN')) {
          while (true) {
            args.push(this.parseExpression());
            if (this.match('COMMA')) continue;
            if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after function arguments");
            break;
          }
        }
        expression = { type: 'CallExpression', callee: expression, arguments: args, token: callToken };
      } else if (this.match('LBRACKET')) {
        const property = this.parseExpression();
        if (!this.match('RBRACKET')) this.error(this.current(), "expected ']' after index expression");
        expression = { type: 'MemberExpression', object: expression, property, computed: true, token: property.token || property };
      } else if (this.match('DOT')) {
        const property = this.current();
        if (!property || property.type !== 'IDENTIFIER') this.error(property, 'expected a property name after .');
        this.advance();
        expression = {
          type: 'MemberExpression',
          object: expression,
          property: { type: 'Identifier', name: property.value, token: property },
          computed: false,
          token: property,
        };
      } else if (this.match('OPERATOR', '?')) {
        const token = this.tokens[this.index - 1];
        if (this.functionDepth === 0 && this.listDepth === 0) this.error(token, "'?' can only be used inside a function");
        const next = this.current();
        if (next && next.line === token.line && this.isExpressionStart(next)) {
          this.error(token, "postfix '?' cannot be followed by an expression");
        }
        expression = { type: 'TryExpression', argument: expression, token };
      } else {
        break;
      }
    }

    return expression;
  }

  isExpressionStart(token) {
    return token.type === 'IDENTIFIER'
      || token.type === 'NUMBER'
      || token.type === 'STRING'
      || token.type === 'INTERPOLATION_START'
      || ['LPAREN', 'LBRACKET', 'LBRACE'].includes(token.type)
      || token.type === 'KEYWORD' && ['true', 'false', 'none', 'new'].includes(token.value);
  }

  parsePrimary() {
    const token = this.current();
    if (!token) this.error(token, 'expected an expression');

    if (token.type === 'NUMBER') {
      this.advance();
      return { type: 'Literal', value: Number(token.value), token };
    }
    if (token.type === 'STRING') {
      this.advance();
      if (this.isSingleQuotedString(token)) {
        return { type: 'Literal', value: token.value, token };
      }
      return this.parseInterpolatedString([{ type: 'Text', value: token.value }], token);
    }
    if (token.type === 'INTERPOLATION_START') {
      return this.parseInterpolatedString([], token);
    }
    if (token.type === 'IDENTIFIER') {
      if (token.value === 'super') {
        const context = this.classStack[this.classStack.length - 1];
        if (!context) this.error(token, 'super can only be used inside a class method');
        if (!context.parent) this.error(token, 'super requires a parent class');
        this.advance();
        return { type: 'SuperExpression', token };
      }
      this.advance();
      return { type: 'Identifier', name: token.value, token };
    }
    if (token.type === 'KEYWORD') {
      if (token.value === 'for') {
        this.advance();
        return { type: 'Identifier', name: token.value, token };
      }
      if (['true', 'false', 'none'].includes(token.value)) {
        this.advance();
        const value = token.value === 'true' ? true : token.value === 'false' ? false : null;
        return { type: 'Literal', value, token };
      }
    }
    if (this.match('LPAREN')) {
      const expression = this.parseExpression();
      if (!this.match('RPAREN')) this.error(this.current(), "expected ')' after expression");
      return expression;
    }
    if (this.match('LBRACKET')) return this.parseListExpression(this.tokens[this.index - 1]);
    if (this.match('LBRACE')) {
      const openingToken = this.tokens[this.index - 1];
      const properties = [];
      if (!this.match('RBRACE')) {
        while (true) {
          const key = this.current();
          if (!key || (key.type !== 'IDENTIFIER' && key.type !== 'STRING')) this.error(key, 'expected an object key');
          this.advance();
          const keyNode = key.type === 'STRING'
            ? { type: 'Literal', value: key.value, token: key }
            : { type: 'Identifier', name: key.value, token: key };
          if (!this.match('COLON')) this.error(this.current(), "expected ':' after object key");
          const value = this.parseExpression();
          if (this.current() && this.current().type === 'KEYWORD' && this.current().value === 'for') {
            this.error(this.current(), 'object comprehensions are not implemented');
          }
          properties.push({ key: keyNode, value });
          if (this.match('COMMA')) continue;
          if (!this.match('RBRACE')) this.error(this.current(), "expected '}' after object properties");
          break;
        }
      }
      return { type: 'ObjectExpression', properties, token: openingToken };
    }

    this.error(token, `unexpected token '${token.value}'`);
  }

  parseListExpression(openingToken) {
    this.listDepth++;
    try {
      if (this.match('RBRACKET')) return { type: 'ListExpression', elements: [], token: openingToken };

      const first = this.parseExpression();
      if (this.matchKeyword('for')) {
        const clauses = [this.parseComprehensionFor(this.tokens[this.index - 1])];
        while (this.current() && this.current().type === 'KEYWORD'
            && ['for', 'if'].includes(this.current().value)) {
          if (this.matchKeyword('for')) {
            clauses.push(this.parseComprehensionFor(this.tokens[this.index - 1]));
          } else {
            const token = this.advance();
            clauses.push({ kind: 'if', condition: this.parseExpression(), token });
          }
        }
        if (!this.match('RBRACKET')) this.error(this.current(), "expected ']' after list comprehension clauses");
        const comprehension = { type: 'ListComprehension', element: first, clauses, token: openingToken };
        const tryExpression = this.findExpressionNode(comprehension, 'TryExpression');
        if (tryExpression) this.error(tryExpression.token, "postfix '?' is not supported inside a list comprehension");
        return comprehension;
      }

      const elements = [first];
      while (this.match('COMMA')) {
        if (this.current() && this.current().type === 'RBRACKET') break;
        elements.push(this.parseExpression());
      }
      if (!this.match('RBRACKET')) this.error(this.current(), "expected ']' after list items");
      const list = { type: 'ListExpression', elements, token: openingToken };
      if (this.listDepth === 1 && this.functionDepth === 0) {
        const tryExpression = this.findExpressionNode(list, 'TryExpression');
        if (tryExpression) this.error(tryExpression.token, "'?' can only be used inside a function");
      }
      return list;
    } finally {
      this.listDepth--;
    }
  }

  parseComprehensionFor(token) {
    const name = this.current();
    if (!name || name.type !== 'IDENTIFIER') this.error(name, "expected a variable name after 'for'");
    this.advance();
    if (!this.matchKeyword('in')) this.error(this.current(), "expected 'in' after the comprehension variable");
    const iterable = this.parseExpression();
    return { kind: 'for', name: name.value, iterable, token };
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
    for (const value of Object.values(node)) {
      const found = this.findExpressionNode(value, type);
      if (found) return found;
    }
    return null;
  }

  parseInterpolatedString(parts, token) {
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
    return { type: 'InterpolatedString', parts, token };
  }
}

module.exports = { parse, Parser };
