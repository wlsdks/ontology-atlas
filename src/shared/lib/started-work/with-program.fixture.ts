/** Sentences as they read for a task of `program`. */
export function withProgram<T>(words: T, program = 'Claude Code'): T {
  return JSON.parse(JSON.stringify(words).replaceAll('{program}', program)) as T;
}
