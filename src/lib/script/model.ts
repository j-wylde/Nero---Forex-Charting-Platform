export type InputValue = number | string | boolean;

/** A saved user script. */
export interface Script {
  id: string;
  name: string;
  source: string;
  updatedAt: number;
  /** Earlier saved sources, newest first. */
  versions: Array<{ source: string; savedAt: number }>;
}

/** A script applied to a chart. */
export interface ScriptInstance {
  uid: string;
  scriptId: string;
  inputs: Record<string, InputValue>;
  hidden: boolean;
}

export const MAX_SCRIPTS = 50;
export const MAX_VERSIONS = 20;
export const MAX_SOURCE = 20_000;

export function isScript(value: unknown): value is Script {
  const s = value as Script;
  return Boolean(s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.source === 'string' && Array.isArray(s.versions));
}

export function isScriptInstance(value: unknown): value is ScriptInstance {
  const s = value as ScriptInstance;
  return Boolean(s && typeof s.uid === 'string' && typeof s.scriptId === 'string' && s.inputs && typeof s.inputs === 'object');
}
