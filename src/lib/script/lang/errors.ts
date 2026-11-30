/** A problem in a user's script, located for the editor. */
export class ScriptError extends Error {
  constructor(message: string, public line: number, public column = 1) {
    super(message);
    this.name = 'ScriptError';
  }
}
