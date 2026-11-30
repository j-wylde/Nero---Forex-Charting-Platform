import type { Expr, Program, Statement } from './ast';
import { ScriptError } from './errors';
import { tokenize, type Token } from './lexer';

const TYPE_WORDS = new Set(['int', 'float', 'bool', 'string', 'color']);
const RESERVED = new Set(['if', 'else', 'for', 'to', 'by', 'in', 'while', 'break', 'continue', 'var', 'and', 'or', 'not', 'true', 'false']);
const MAX_DEPTH = 60;

const PRECEDENCE: string[][] = [['or'], ['and'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];

export function parse(source: string): Program {
  const tokens = tokenize(source);
  let position = 0;
  let nextId = 1;
  let depth = 0;

  const peek = (ahead = 0): Token => tokens[Math.min(position + ahead, tokens.length - 1)];
  const next = (): Token => tokens[position++] ?? tokens[tokens.length - 1];
  const fail = (message: string, token = peek()): never => {
    throw new ScriptError(message, token.line, token.column);
  };
  const is = (value: string, ahead = 0) => {
    const t = peek(ahead);
    return (t.type === 'op' || t.type === 'name') && t.value === value;
  };
  const eat = (value: string) => (is(value) ? (next(), true) : false);
  const expect = (value: string) => (is(value) ? next() : fail(`Expected “${value}”`));
  const identifier = (): string => {
    const t = peek();
    if (t.type !== 'name' || RESERVED.has(t.value)) fail('Expected a name');
    return next().value;
  };
  const endOfLine = () => {
    if (peek().type === 'newline') next();
    else if (peek().type !== 'eof' && peek().type !== 'dedent') fail('Unexpected text at the end of this line');
  };
  const node = (token: Token) => ({ id: nextId++, line: token.line });
  /** Guards against inputs nested deeply enough to overflow the stack. */
  const nested = <T>(work: () => T): T => {
    if ((depth += 1) > MAX_DEPTH) fail('This is nested too deeply');
    try {
      return work();
    } finally {
      depth -= 1;
    }
  };

  const block = (): Statement[] =>
    nested(() => {
      if (peek().type !== 'newline') fail('Start an indented block on the next line');
      next();
      if (peek().type !== 'indent') fail('Expected an indented block');
      next();
      const body: Statement[] = [];
      while (peek().type !== 'dedent' && peek().type !== 'eof') body.push(statement());
      next();
      return body;
    });

  /** True when the tokens from here form `name(params) =>`. */
  const isFunction = () => {
    if (peek().type !== 'name' || !is('(', 1)) return false;
    let i = 2;
    let open = 1;
    while (open && peek(i).type !== 'eof' && peek(i).type !== 'newline') {
      if (is('(', i)) open += 1;
      if (is(')', i)) open -= 1;
      i += 1;
    }
    return is('=>', i);
  };

  const skipGeneric = () => {
    if (is('<') && peek(1).type === 'name' && is('>', 2)) position += 3;
  };

  function statement(): Statement {
    const start = peek();
    if (eat('if')) {
      const branches = [{ test: expression(), body: block() }];
      let other: Statement[] | null = null;
      while (is('else')) {
        next();
        if (eat('if')) branches.push({ test: expression(), body: block() });
        else {
          other = block();
          break;
        }
      }
      return { ...node(start), kind: 'if', branches, other };
    }
    if (eat('for')) {
      const name = identifier();
      if (eat('in')) return { ...node(start), kind: 'forin', name, list: expression(), body: block() };
      expect('=');
      const from = expression();
      expect('to');
      const to = expression();
      const by = eat('by') ? expression() : null;
      return { ...node(start), kind: 'for', name, from, to, by, body: block() };
    }
    if (eat('while')) return { ...node(start), kind: 'while', test: expression(), body: block() };
    if (is('break') || is('continue')) {
      const kind = next().value as 'break' | 'continue';
      endOfLine();
      return { ...node(start), kind };
    }
    if (isFunction()) {
      const name = identifier();
      expect('(');
      const params: string[] = [];
      while (!is(')')) {
        if (peek().type === 'name' && TYPE_WORDS.has(peek().value) && peek(1).type === 'name') next();
        params.push(identifier());
        if (!eat(',')) break;
      }
      expect(')');
      expect('=>');
      if (peek().type === 'newline') return { ...node(start), kind: 'function', name, params, body: block() };
      const value = expression();
      endOfLine();
      return { ...node(start), kind: 'function', name, params, body: [{ id: nextId++, line: value.line, kind: 'expression', value }] };
    }
    if (eat('[')) {
      // Either `[a, b] = f()` or a bare list used as a function's result.
      let i = 0;
      while (peek(i).type === 'name' && is(',', i + 1)) i += 2;
      if (peek(i).type === 'name' && is(']', i + 1) && is('=', i + 2)) {
        const names = [identifier()];
        while (eat(',')) names.push(identifier());
        expect(']');
        expect('=');
        const value = expression();
        endOfLine();
        return { ...node(start), kind: 'destructure', names, value };
      }
      position -= 1;
    }
    const persistent = eat('var');
    // An optional type annotation such as `float x` or `array<float> x`.
    if (peek().type === 'name' && TYPE_WORDS.has(peek().value) && peek(1).type === 'name') next();
    else if (is('array') && is('<', 1) && is('>', 3)) position += 4;
    if (peek().type === 'name' && !RESERVED.has(peek().value) && is('=', 1)) {
      const name = next().value;
      next();
      const value = expression();
      endOfLine();
      return { ...node(start), kind: 'declare', name, persistent, value };
    }
    if (persistent) fail('“var” is followed by a name and “=”');
    const op = peek(1);
    if (peek().type === 'name' && op.type === 'op' && [':=', '+=', '-=', '*=', '/='].includes(op.value)) {
      const name = identifier();
      next();
      const value = expression();
      endOfLine();
      return { ...node(start), kind: 'assign', name, op: op.value as ':=', value };
    }
    const value = expression();
    endOfLine();
    return { ...node(start), kind: 'expression', value };
  }

  function expression(): Expr {
    return nested(() => {
      const test = binary(0);
      if (!is('?')) return test;
      const token = next();
      const then = expression();
      expect(':');
      return { ...node(token), kind: 'ternary', test, then, other: expression() };
    });
  }

  function binary(level: number): Expr {
    if (level === PRECEDENCE.length) return unary();
    let left = binary(level + 1);
    let chain = 0;
    while (PRECEDENCE[level].some((op) => is(op))) {
      if ((chain += 1) > 200) fail('This expression is too long; split it over several variables');
      const token = next();
      left = { ...node(token), kind: 'binary', op: token.value, left, right: binary(level + 1) };
    }
    return left;
  }

  function unary(): Expr {
    if (is('-') || is('+') || is('not')) {
      const token = next();
      return nested(() => ({ ...node(token), kind: 'unary', op: token.value as '-', operand: unary() }));
    }
    return postfix();
  }

  function postfix(): Expr {
    let target = primary();
    let chain = 0;
    while (is('[')) {
      if ((chain += 1) > 4) fail('Too many history references in a row');
      const token = next();
      const offset = expression();
      expect(']');
      target = { ...node(token), kind: 'history', target, offset };
    }
    return target;
  }

  function primary(): Expr {
    const token = next();
    if (token.type === 'number') return { ...node(token), kind: 'literal', value: Number(token.value) };
    if (token.type === 'string' || token.type === 'color') return { ...node(token), kind: 'literal', value: token.value };
    if (token.type === 'op' && token.value === '(') {
      const inner = expression();
      expect(')');
      return inner;
    }
    if (token.type === 'op' && token.value === '[') {
      const items: Expr[] = [];
      while (!is(']')) {
        items.push(expression());
        if (!eat(',')) break;
      }
      expect(']');
      return { ...node(token), kind: 'list', items };
    }
    if (token.type !== 'name') fail('Expected a value', token);
    if (token.value === 'true' || token.value === 'false') return { ...node(token), kind: 'literal', value: token.value === 'true' };
    if (RESERVED.has(token.value)) fail(`“${token.value}” cannot be used here`, token);
    let name = token.value;
    while (is('.')) {
      next();
      if (peek().type !== 'name') fail('Expected a name after “.”');
      name += `.${next().value}`;
    }
    if (name === 'array.new') skipGeneric();
    if (!is('(')) return { ...node(token), kind: 'name', name };
    next();
    const args: Expr[] = [];
    const named: Array<[string, Expr]> = [];
    while (!is(')')) {
      if (peek().type === 'name' && is('=', 1)) {
        const key = next().value;
        next();
        named.push([key, expression()]);
      } else {
        if (named.length) fail('Unnamed arguments must come before named ones');
        args.push(expression());
      }
      if (!eat(',')) break;
    }
    expect(')');
    return { ...node(token), kind: 'call', callee: name, args, named };
  }

  const body: Statement[] = [];
  while (peek().type !== 'eof') {
    if (peek().type === 'indent') fail('Unexpected indented block');
    body.push(statement());
  }
  return { body };
}
