import { ScriptError } from './errors';

export type TokenType = 'number' | 'string' | 'color' | 'name' | 'op' | 'newline' | 'indent' | 'dedent' | 'eof';

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

const OPERATORS = [
  '=>', ':=', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=',
  '+', '-', '*', '/', '%', '<', '>', '=', '?', ':', '(', ')', '[', ']', ',', '.',
];
/** A line ending in one of these carries on to the next. */
const CONTINUES = new Set(['+', '-', '*', '/', '%', '<', '>', '<=', '>=', '==', '!=', '=', ':=', '+=', '-=', '*=', '/=', '?', ':', ',', '.', 'and', 'or', 'not']);
const INDENT = 4;

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const levels = [0];
  let depth = 0;
  let open = false;

  const push = (type: TokenType, value: string, line: number, column: number) => tokens.push({ type, value, line, column });

  lines.forEach((text, index) => {
    const line = index + 1;
    const leading = /^[ \t]*/.exec(text)![0];
    const rest = text.slice(leading.length);
    if (!rest || rest.startsWith('//')) return;
    const width = leading.replace(/\t/g, ' '.repeat(INDENT)).length;
    const last = tokens[tokens.length - 1];
    // Indentation that is not a whole level also marks a wrapped line, as in Pine.
    const wrapped = open && (depth > 0 || (last && CONTINUES.has(last.value) && last.type !== 'string') || width % INDENT !== 0);

    if (!wrapped) {
      if (open) push('newline', '', line - 1, 1);
      if (width % INDENT !== 0) throw new ScriptError(`Indent blocks by ${INDENT} spaces or one tab`, line);
      const current = levels[levels.length - 1];
      if (width > current) {
        if (width - current !== INDENT) throw new ScriptError('Block is indented too far', line);
        levels.push(width);
        push('indent', '', line, 1);
      } else {
        while (width < levels[levels.length - 1]) {
          levels.pop();
          push('dedent', '', line, 1);
        }
      }
    }
    open = true;

    let i = leading.length;
    while (i < text.length) {
      const ch = text[i];
      const column = i + 1;
      if (ch === ' ' || ch === '\t') { i += 1; continue; }
      if (text.startsWith('//', i)) break;
      const tail = text.slice(i);
      const number = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(tail);
      if (number) {
        push('number', number[0], line, column);
        i += number[0].length;
        continue;
      }
      const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(tail);
      if (name) {
        push('name', name[0], line, column);
        i += name[0].length;
        continue;
      }
      if (ch === '"' || ch === "'") {
        let value = '';
        let j = i + 1;
        for (; j < text.length && text[j] !== ch; j += 1) {
          if (text[j] === '\\' && j + 1 < text.length) {
            j += 1;
            value += text[j] === 'n' ? '\n' : text[j] === 't' ? '\t' : text[j];
          } else value += text[j];
        }
        if (j >= text.length) throw new ScriptError('This text is missing its closing quote', line, column);
        push('string', value, line, column);
        i = j + 1;
        continue;
      }
      if (ch === '#') {
        const color = /^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6})/.exec(tail);
        if (!color) throw new ScriptError('Colours are written #RRGGBB', line, column);
        push('color', color[0].toLowerCase(), line, column);
        i += color[0].length;
        continue;
      }
      const op = OPERATORS.find((o) => tail.startsWith(o));
      if (!op) throw new ScriptError(`Unexpected character “${ch}”`, line, column);
      if (op === '(' || op === '[') depth += 1;
      if (op === ')' || op === ']') depth = Math.max(0, depth - 1);
      push('op', op, line, column);
      i += op.length;
    }
  });

  const end = lines.length;
  if (open) push('newline', '', end, 1);
  while (levels.length > 1) {
    levels.pop();
    push('dedent', '', end, 1);
  }
  push('eof', '', end, 1);
  return tokens;
}
