import { timeframeSeconds, type Timeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { newYorkOffset } from '@/lib/indicators/priceAction';
import type { InputValue } from '../model';
import type { LevelOutput, PlotOutput, ShapeOutput } from '../output';
import type { Expr, Program, Statement } from './ast';
import type { Broker } from './broker';
import { BUILTINS, CONSTANTS, VARIABLES } from './builtins';
import { ScriptError } from './errors';

export class ScriptArray {
  constructor(public items: Value[]) {}
}
export class Tuple {
  constructor(public items: Value[]) {}
}
/** `NaN` stands for `na`. */
export type Value = number | boolean | string | ScriptArray | Tuple;

export interface Limits {
  /** Total nodes evaluated. */
  steps: number;
  /** Stored history values across all variables. */
  memory: number;
  milliseconds: number;
  loopsPerBar: number;
  arraySize: number;
  stringLength: number;
}

export const DEFAULT_LIMITS: Limits = {
  steps: 40_000_000, memory: 8_000_000, milliseconds: 8000, loopsPerBar: 100_000, arraySize: 10_000, stringLength: 4000,
};

const MAX_CALL_DEPTH = 32;
const MAX_CELLS = 5000;
export const MAX_OFFSET = 5000;
export const MAX_PLOTS = 32;
export const MAX_SHAPES = 5000;
export const MAX_LOGS = 200;

interface Cell {
  history: Value[];
  value: Value;
  persistent: boolean;
  ready: boolean;
  /** Bar of the latest write, so stale values read as `na`. */
  bar: number;
}

interface Scope {
  vars: Map<string, Cell>;
  parent: Scope | null;
  /** Names declared in a function or the script body cannot be changed from inside a function. */
  boundary: boolean;
}

export interface ScriptInput {
  title: string;
  type: 'int' | 'float' | 'bool' | 'string' | 'source' | 'color';
  defaultValue: InputValue;
  min?: number;
  max?: number;
  options?: string[];
}

export interface ScriptAlert {
  title: string;
  message: string;
  triggered: boolean[];
}

export interface Declaration {
  title: string;
  overlay: boolean;
  isStrategy: boolean;
  /** Strategy settings the script asks for. */
  initialCapital?: number;
  pyramiding?: number;
  defaultQtyType?: string;
  defaultQtyValue?: number;
  commissionType?: string;
  commissionValue?: number;
}

export interface Environment {
  symbol: string;
  timeframe: Timeframe;
  mintick: number;
  forexDay: boolean;
  inputs: Record<string, InputValue>;
  broker: Broker;
  limits?: Partial<Limits>;
  /** Called once when the script declares itself, before orders can be placed. */
  onDeclare?(declaration: Declaration): void;
}

type Signal = 'break' | 'continue' | null;

export class Interpreter {
  /** Current bar. */
  i = 0;
  readonly limits: Limits;
  declaration: Declaration = { title: 'Script', overlay: false, isStrategy: false };
  readonly inputs = new Map<number, ScriptInput>();
  readonly plots = new Map<string, PlotOutput & { baseColor: string }>();
  readonly levels = new Map<string, LevelOutput>();
  readonly shapes: ShapeOutput[] = [];
  readonly backgrounds: Array<{ index: number; color: string }> = [];
  readonly alerts = new Map<string, ScriptAlert>();
  readonly logs: string[] = [];

  private cells = new Map<string, Cell>();
  private persistent: Cell[] = [];
  private states = new Map<string, unknown>();
  private expressionHistory = new Map<string, Value[]>();
  private functions = new Map<string, Extract<Statement, { kind: 'function' }>>();
  private scope: Scope = { vars: new Map(), parent: null, boundary: true };
  private context = '';
  private calls: string[] = [];
  private signal: Signal = null;
  private steps = 0;
  private memory = 0;
  private loops = 0;
  private deadline = 0;
  private line = 1;

  constructor(private program: Program, readonly candles: Candle[], readonly env: Environment) {
    this.limits = { ...DEFAULT_LIMITS, ...env.limits };
  }

  run(): void {
    this.deadline = Date.now() + this.limits.milliseconds;
    try {
      for (this.i = 0; this.i < this.candles.length; this.i += 1) {
        this.env.broker.beginBar(this.i, this.candles);
        this.loops = 0;
        this.signal = null;
        this.context = '';
        this.calls = [];
        this.scope = { vars: new Map(), parent: null, boundary: true };
        for (const statement of this.program.body) {
          this.execute(statement);
          if (this.signal) this.fail('“break” and “continue” only work inside a loop');
        }
        // Persistent variables keep a value on bars where they were not touched.
        for (const cell of this.persistent) {
          if (cell.bar !== this.i) this.write(cell, cell.value);
        }
        this.env.broker.endBar(this.i, this.candles);
      }
    } catch (error) {
      if (error instanceof ScriptError) throw error;
      if (error instanceof RangeError) this.fail('The script ran out of stack or memory');
      throw error;
    }
  }

  fail(message: string): never {
    throw new ScriptError(message, this.line);
  }

  /** Counts work so runaway scripts stop. */
  tick(amount = 1) {
    const before = this.steps;
    this.steps += amount;
    if (this.steps > this.limits.steps) this.fail('The script does too much work. Reduce loops, lengths or the number of bars.');
    if ((before >> 12) !== (this.steps >> 12) && Date.now() > this.deadline) this.fail('The script ran for too long and was stopped');
  }

  allocate(amount: number) {
    this.memory += amount;
    if (this.memory > this.limits.memory) this.fail('The script uses too much memory');
  }

  /** State kept between bars for one call site, e.g. a moving average window. */
  state<T>(key: string, create: () => T): T {
    const id = `${this.context}:${key}`;
    let found = this.states.get(id) as T | undefined;
    if (found === undefined) {
      if (this.states.size >= MAX_CELLS) this.fail('Too many separate series calculations');
      this.states.set(id, (found = create()));
    }
    return found;
  }

  siteKey(node: number): string {
    return `${this.context}:${node}`;
  }

  private write(cell: Cell, value: Value) {
    if (cell.history[this.i] === undefined) this.allocate(1);
    cell.history[this.i] = value;
    cell.value = value;
    cell.bar = this.i;
    cell.ready = true;
  }

  private cell(key: string, persistent: boolean): Cell {
    let cell = this.cells.get(key);
    if (!cell) {
      if (this.cells.size >= MAX_CELLS) this.fail('Too many variables');
      cell = { history: [], value: NaN, persistent, ready: false, bar: -1 };
      this.cells.set(key, cell);
      if (persistent) this.persistent.push(cell);
    }
    return cell;
  }

  private find(name: string): { cell: Cell; local: boolean } | null {
    let local = true;
    for (let scope: Scope | null = this.scope; scope; scope = scope.parent) {
      const cell = scope.vars.get(name);
      if (cell) return { cell, local };
      if (scope.boundary) local = false;
    }
    return null;
  }

  private declare(name: string, node: string, persistent: boolean, value: () => Value): Value {
    if (this.scope.vars.has(name)) this.fail(`“${name}” is already declared here. Use “:=” to change it.`);
    const cell = this.cell(`${this.context}:${node}`, persistent);
    // A `var` is set once; later bars keep what it holds.
    if (!persistent || !cell.ready) this.write(cell, value());
    this.scope.vars.set(name, cell);
    return cell.value;
  }

  private block(body: Statement[], boundary = false): Value {
    const outer = this.scope;
    if (!boundary) this.scope = { vars: new Map(), parent: outer, boundary: false };
    let result: Value = NaN;
    try {
      for (const statement of body) {
        result = this.execute(statement);
        if (this.signal) break;
      }
    } finally {
      this.scope = outer;
    }
    return result;
  }

  private loopBody(body: Statement[], bind: () => void): 'stop' | 'go' {
    this.loops += 1;
    if (this.loops > this.limits.loopsPerBar) this.fail('A loop ran too many times on one bar');
    this.tick();
    const outer = this.scope;
    this.scope = { vars: new Map(), parent: outer, boundary: false };
    try {
      bind();
      this.block(body);
    } finally {
      this.scope = outer;
    }
    const signal = this.signal;
    this.signal = null;
    return signal === 'break' ? 'stop' : 'go';
  }

  private execute(statement: Statement): Value {
    this.line = statement.line;
    this.tick();
    switch (statement.kind) {
      case 'declare':
        return this.declare(statement.name, String(statement.id), statement.persistent, () => this.evaluate(statement.value));
      case 'destructure': {
        const value = this.evaluate(statement.value);
        if (!(value instanceof Tuple) || value.items.length < statement.names.length) {
          this.fail('The right side does not return that many values');
        }
        statement.names.forEach((name, k) => this.declare(name, `${statement.id}.${k}`, false, () => value.items[k]));
        return value;
      }
      case 'assign': {
        const found = this.find(statement.name);
        if (!found) this.fail(`“${statement.name}” is not declared. Use “=” first.`);
        if (!found.local) this.fail(`A function cannot change the outside variable “${statement.name}”`);
        const value = this.evaluate(statement.value);
        const next = statement.op === ':=' ? value : this.arithmetic(statement.op[0], found.cell.value, value);
        this.write(found.cell, next);
        return next;
      }
      case 'expression':
        return this.evaluate(statement.value);
      case 'if': {
        for (const branch of statement.branches) {
          if (this.truthy(this.evaluate(branch.test))) return this.block(branch.body);
        }
        return statement.other ? this.block(statement.other) : NaN;
      }
      case 'for': {
        const from = this.number(this.evaluate(statement.from));
        const to = this.number(this.evaluate(statement.to));
        const raw = statement.by ? Math.abs(this.number(this.evaluate(statement.by))) : 1;
        if (!Number.isFinite(from) || !Number.isFinite(to) || !(raw > 0)) return NaN;
        const step = from <= to ? raw : -raw;
        for (let v = from; step > 0 ? v <= to : v >= to; v += step) {
          const done = this.loopBody(statement.body, () => this.declare(statement.name, `${statement.id}`, false, () => v));
          if (done === 'stop') break;
        }
        return NaN;
      }
      case 'forin': {
        const list = this.evaluate(statement.list);
        if (!(list instanceof ScriptArray)) this.fail('“for … in” needs an array');
        for (const item of [...list.items]) {
          if (this.loopBody(statement.body, () => this.declare(statement.name, `${statement.id}`, false, () => item)) === 'stop') break;
        }
        return NaN;
      }
      case 'while':
        while (this.truthy(this.evaluate(statement.test))) {
          if (this.loopBody(statement.body, () => undefined) === 'stop') break;
        }
        return NaN;
      case 'break':
      case 'continue':
        this.signal = statement.kind;
        return NaN;
      case 'function':
        if (BUILTINS.has(statement.name)) this.fail(`“${statement.name}” is a built-in name`);
        this.functions.set(statement.name, statement);
        return NaN;
    }
  }

  truthy(value: Value): boolean {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return !Number.isNaN(value) && value !== 0;
    return this.fail('A condition must be true or false');
  }

  number(value: Value): number {
    if (typeof value === 'number') return value;
    if (typeof value === 'boolean') return Number(value);
    return this.fail('A number was expected');
  }

  private arithmetic(op: string, a: Value, b: Value): Value {
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')) {
      if (typeof a !== 'string' || typeof b !== 'string') this.fail('Convert numbers with str.tostring() before joining them to text');
      if (a.length + b.length > this.limits.stringLength) this.fail('This text is too long');
      this.allocate((a.length + b.length) >> 4);
      return a + b;
    }
    const x = this.number(a);
    const y = this.number(b);
    switch (op) {
      case '+': return x + y;
      case '-': return x - y;
      case '*': return x * y;
      case '/': return y === 0 ? NaN : x / y;
      case '%': return y === 0 ? NaN : x % y;
      default: return this.fail(`Unknown operator ${op}`);
    }
  }

  evaluate(expr: Expr): Value {
    this.line = expr.line;
    this.tick();
    switch (expr.kind) {
      case 'literal':
        return expr.value;
      case 'name':
        return this.name(expr.name);
      case 'unary': {
        const value = this.evaluate(expr.operand);
        if (expr.op === 'not') return !this.truthy(value);
        return expr.op === '-' ? -this.number(value) : this.number(value);
      }
      case 'binary': {
        const left = this.evaluate(expr.left);
        // Both sides always run, so series calculations inside stay continuous.
        const right = this.evaluate(expr.right);
        switch (expr.op) {
          case 'and': return this.truthy(left) && this.truthy(right);
          case 'or': return this.truthy(left) || this.truthy(right);
          case '==': return left === right;
          case '!=': return left !== right && !Number.isNaN(left as number) && !Number.isNaN(right as number);
          case '<': return this.number(left) < this.number(right);
          case '>': return this.number(left) > this.number(right);
          case '<=': return this.number(left) <= this.number(right);
          case '>=': return this.number(left) >= this.number(right);
          default: return this.arithmetic(expr.op, left, right);
        }
      }
      case 'ternary':
        return this.truthy(this.evaluate(expr.test)) ? this.evaluate(expr.then) : this.evaluate(expr.other);
      case 'list':
        return new Tuple(expr.items.map((item) => this.evaluate(item)));
      case 'history':
        return this.history(expr);
      case 'call':
        return this.call(expr);
    }
  }

  private history(expr: Extract<Expr, { kind: 'history' }>): Value {
    const offset = this.number(this.evaluate(expr.offset));
    if (offset < 0) this.fail('A negative history reference would look into the future');
    if (offset > MAX_OFFSET) this.fail(`History references are limited to ${MAX_OFFSET} bars`);
    if (Number.isNaN(offset)) return NaN;
    const back = this.i - Math.floor(offset);
    if (expr.target.kind === 'name') {
      const found = this.find(expr.target.name);
      if (found) return back === this.i ? found.cell.value : (found.cell.history[back] ?? NaN);
      const series = VARIABLES.get(expr.target.name);
      if (series) return back < 0 ? NaN : series(this, back);
    }
    // Any other expression keeps its own record of past results.
    const key = this.siteKey(expr.id);
    let record = this.expressionHistory.get(key);
    if (!record) this.expressionHistory.set(key, (record = []));
    const value = this.evaluate(expr.target);
    if (record[this.i] === undefined) this.allocate(1);
    record[this.i] = value;
    return back < 0 ? NaN : (record[back] ?? NaN);
  }

  private name(name: string): Value {
    const found = this.find(name);
    if (found) return found.cell.value;
    const series = VARIABLES.get(name);
    if (series) return series(this, this.i);
    const constant = CONSTANTS.get(name);
    if (constant !== undefined) return constant;
    return this.fail(`Unknown name “${name}”`);
  }

  private call(expr: Extract<Expr, { kind: 'call' }>): Value {
    const fn = this.functions.get(expr.callee);
    if (fn) {
      if (expr.named.length || expr.args.length !== fn.params.length) {
        this.fail(`${fn.name}() takes ${fn.params.length} argument(s)`);
      }
      if (this.calls.includes(fn.name)) this.fail('Functions cannot call themselves');
      if (this.calls.length >= MAX_CALL_DEPTH) this.fail('Functions are nested too deeply');
      const values = expr.args.map((a) => this.evaluate(a));
      const outer = { scope: this.scope, context: this.context };
      let root = this.scope;
      while (root.parent) root = root.parent;
      this.context = `${this.context}/${expr.id}`;
      this.scope = { vars: new Map(), parent: root, boundary: true };
      this.calls.push(fn.name);
      try {
        fn.params.forEach((param, k) => this.declare(param, `${fn.id}.${param}`, false, () => values[k]));
        return this.block(fn.body, true);
      } finally {
        this.calls.pop();
        this.scope = outer.scope;
        this.context = outer.context;
      }
    }

    let builtin = BUILTINS.get(expr.callee);
    const positional: Expr[] = [...expr.args];
    let receiver: Value | undefined;
    if (!builtin) {
      // `values.push(x)` is shorthand for `array.push(values, x)`.
      const dot = expr.callee.indexOf('.');
      const target = dot > 0 ? this.find(expr.callee.slice(0, dot)) : null;
      if (target && target.cell.value instanceof ScriptArray) {
        builtin = BUILTINS.get(`array.${expr.callee.slice(dot + 1)}`);
        receiver = target.cell.value;
      }
      if (!builtin) this.fail(`Unknown function “${expr.callee}”`);
    }
    const values: Array<Value | undefined> = receiver === undefined ? [] : [receiver];
    for (const argument of positional) values.push(this.evaluate(argument));
    if (!builtin.variadic && values.length > builtin.params.length) this.fail(`Too many arguments for ${expr.callee}()`);
    for (const [key, argument] of expr.named) {
      const at = builtin.params.indexOf(key);
      // Cosmetic settings this language does not use are accepted and ignored.
      if (at < 0) {
        if (builtin.ignored?.includes(key)) continue;
        this.fail(`${expr.callee}() has no argument “${key}”`);
      }
      values[at] = this.evaluate(argument);
    }
    this.line = expr.line;
    return builtin.run(this, values, expr);
  }

  /** The bar's open time shifted so one trading day shares one date. */
  tradingTime(index: number): number {
    const time = this.candles[index].time;
    return this.env.forexDay ? time + newYorkOffset(time) + 7 * 3600 : time;
  }

  get barSeconds() {
    return timeframeSeconds(this.env.timeframe);
  }
}
