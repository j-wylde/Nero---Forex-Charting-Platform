export type Expr = { id: number; line: number } & (
  | { kind: 'literal'; value: number | string | boolean }
  | { kind: 'name'; name: string }
  | { kind: 'unary'; op: '-' | '+' | 'not'; operand: Expr }
  | { kind: 'binary'; op: string; left: Expr; right: Expr }
  | { kind: 'ternary'; test: Expr; then: Expr; other: Expr }
  | { kind: 'call'; callee: string; args: Expr[]; named: Array<[string, Expr]> }
  | { kind: 'history'; target: Expr; offset: Expr }
  | { kind: 'list'; items: Expr[] }
);

export type Statement = { id: number; line: number } & (
  | { kind: 'declare'; name: string; persistent: boolean; value: Expr }
  | { kind: 'destructure'; names: string[]; value: Expr }
  | { kind: 'assign'; name: string; op: ':=' | '+=' | '-=' | '*=' | '/='; value: Expr }
  | { kind: 'expression'; value: Expr }
  | { kind: 'if'; branches: Array<{ test: Expr; body: Statement[] }>; other: Statement[] | null }
  | { kind: 'for'; name: string; from: Expr; to: Expr; by: Expr | null; body: Statement[] }
  | { kind: 'forin'; name: string; list: Expr; body: Statement[] }
  | { kind: 'while'; test: Expr; body: Statement[] }
  | { kind: 'break' }
  | { kind: 'continue' }
  | { kind: 'function'; name: string; params: string[]; body: Statement[] }
);

export interface Program {
  body: Statement[];
}
