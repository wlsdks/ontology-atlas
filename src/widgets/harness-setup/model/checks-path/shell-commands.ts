import type { CheckToolId, CommandFact } from './checks-path-types';

/**
 * The commands a Git hook or a workflow `run:` block writes, read as text and never evaluated.
 * One left-to-right scan per nesting level with no backtracking regex: O(length × nesting), and
 * nesting is capped at `MAX_NESTING`.
 */

export interface ShellCommand {
  /** As written: continuations joined, spacing collapsed, redirections and wrappers left out. */
  written: string;
  /** Words with quotes removed. */
  words: readonly string[];
}

interface Word {
  raw: string;
  value: string;
  /** One quoted string and nothing else (`'pnpm exec tsc -b'`), so it may hold a command. */
  wholeQuoted: boolean;
}

/** Quoted lane commands and `$(…)` substitutions are read this many levels deep. */
const MAX_NESTING = 4;

const RUNNERS = new Set([
  'pnpm', 'npm', 'npx', 'yarn', 'bun', 'bunx', 'node', 'deno', 'cargo', 'make', 'go', 'python', 'python3', 'uv',
  'tsc', 'eslint', 'vitest', 'jest', 'playwright', 'tauri', 'bash', 'sh', 'tsx',
]);
const SETUP_WORDS = new Set(['install', 'corepack', 'rustup', 'apt-get', 'mkdir', 'chmod', 'touch', 'rm', 'cd', 'echo', 'printf', 'git']);
const SETUP_SUBCOMMANDS = new Set(['install', 'i', 'ci', 'add', 'remove', 'store', 'config', 'setup', 'env', 'fetch', 'sync', 'venv', 'pip', 'cache', '--version', '-v', '-V', '--help']);
const PREFIX_KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', 'time', 'exec', '{', 'sudo', 'nohup']);
const XARGS_FLAGS_WITH_VALUE = new Set(['-n', '-I', '-P', '-L', '-d', '-E', '-s']);
const SCRIPT_FILE = /\.(?:sh|bash|mjs|cjs|js|ts|mts|py)$/;
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const REDIRECT = /^(?:\d*|&)(?:>>?|<)/;
const REDIRECT_OPERATOR_ONLY = /^(?:\d*|&)(?:>>?|<)(?:&\d*)?\|?$/;

function isScriptPath(word: string): boolean {
  return (word.startsWith('./') || word.includes('/')) && !word.startsWith('-') && SCRIPT_FILE.test(word);
}

/** Reads `text` into commands appended to `out`; `depth` counts quoted and substituted levels. */
function scan(text: string, depth: number, out: ShellCommand[]): void {
  let index = 0;
  let words: Word[] = [];
  let raw = '';
  let value = '';
  let parts = 0;
  let quotedParts = 0;
  let substitutions: string[] = [];
  const heredocs: string[] = [];

  const append = (wordRaw: string, wordValue: string, quoted: boolean, advance: number) => {
    raw += wordRaw;
    value += wordValue;
    parts += 1;
    if (quoted) quotedParts += 1;
    index += advance;
  };

  const endWord = () => {
    if (raw === '') return;
    words.push({ raw, value, wholeQuoted: parts === 1 && quotedParts === 1 });
    raw = '';
    value = '';
    parts = 0;
    quotedParts = 0;
  };

  const endSegment = () => {
    endWord();
    const segment = words;
    const inner = substitutions;
    words = [];
    substitutions = [];
    if (segment.length > 0) readSegment(segment, depth, out);
    if (depth < MAX_NESTING) for (const substitution of inner) scan(substitution, depth + 1, out);
  };

  /** The index of the `closer` matching the opener at `open`; quoted text inside `$(…)` is skipped. */
  const closeGroup = (open: number, opener: string, closer: string): number => {
    let nesting = 0;
    let cursor = open;
    while (cursor < text.length) {
      const char = text[cursor];
      if (char === '\\') cursor += 2;
      else if (char === "'" && opener === '(') {
        const end = text.indexOf("'", cursor + 1);
        cursor = end === -1 ? text.length : end + 1;
      } else if (char === '"' && opener === '(') {
        cursor = skipDoubleQuoted(cursor);
      } else {
        if (char === opener) nesting += 1;
        else if (char === closer) {
          nesting -= 1;
          if (nesting === 0) return cursor;
        }
        cursor += 1;
      }
    }
    return text.length - 1;
  };

  const skipDoubleQuoted = (open: number): number => {
    let cursor = open + 1;
    while (cursor < text.length && text[cursor] !== '"') {
      if (text[cursor] === '\\') cursor += 2;
      else if (text[cursor] === '$' && text[cursor + 1] === '(') cursor = closeGroup(cursor + 1, '(', ')') + 1;
      else cursor += 1;
    }
    return cursor + 1;
  };

  const closeExpansion = (open: number): number => (text[open] === '(' ? closeGroup(open, '(', ')') : closeGroup(open, '{', '}'));

  /** A double-quoted string: `\"`, `$(…)`, `${…}` and backticks stay inside it. */
  const readDoubleQuoted = () => {
    let quoted = '';
    let cursor = index + 1;
    while (cursor < text.length && text[cursor] !== '"') {
      const char = text[cursor];
      if (char === '\\') {
        const escaped = text[cursor + 1] ?? '';
        quoted += escaped !== '' && '$`"\\\n'.includes(escaped) ? escaped : `\\${escaped}`;
        cursor += 2;
      } else if (char === '$' && (text[cursor + 1] === '(' || text[cursor + 1] === '{')) {
        const end = closeExpansion(cursor + 1);
        if (text[cursor + 1] === '(') substitutions.push(text.slice(cursor + 2, end));
        quoted += text.slice(cursor, end + 1);
        cursor = end + 1;
      } else if (char === '`') {
        const end = text.indexOf('`', cursor + 1);
        const stop = end === -1 ? text.length : end;
        substitutions.push(text.slice(cursor + 1, stop));
        quoted += text.slice(cursor, stop + 1);
        cursor = stop + 1;
      } else {
        quoted += char;
        cursor += 1;
      }
    }
    const stop = Math.min(cursor, text.length);
    append(text.slice(index, stop + 1), quoted, true, stop + 1 - index);
  };

  /** `<<EOF`, `<<-'EOF'`: the body that follows the line is text, never commands. */
  const readHeredocStart = () => {
    let cursor = index + 2;
    if (text[cursor] === '-') cursor += 1;
    while (text[cursor] === ' ' || text[cursor] === '\t') cursor += 1;
    let delimiter = '';
    while (cursor < text.length && !' \t\n;|&<>()'.includes(text[cursor])) {
      if (text[cursor] !== "'" && text[cursor] !== '"' && text[cursor] !== '\\') delimiter += text[cursor];
      cursor += 1;
    }
    if (delimiter !== '') heredocs.push(delimiter);
    endWord();
    index = cursor;
  };

  const skipHeredocBodies = () => {
    while (heredocs.length > 0) {
      const delimiter = heredocs.shift()!;
      while (index < text.length) {
        const newline = text.indexOf('\n', index);
        const end = newline === -1 ? text.length : newline;
        const line = text.slice(index, end).trim();
        index = end + 1;
        if (line === delimiter) break;
      }
    }
  };

  while (index < text.length) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '\\') {
      if (next === '\n') index += 2;
      else append(`\\${next ?? ''}`, next ?? '', false, 2);
    } else if (char === '\n') {
      endSegment();
      index += 1;
      skipHeredocBodies();
    } else if (char === ' ' || char === '\t' || char === '\r') {
      endWord();
      index += 1;
    } else if (char === '#' && raw === '') {
      const newline = text.indexOf('\n', index);
      index = newline === -1 ? text.length : newline;
    } else if (char === ';' || char === '|' || char === '(' || char === ')') {
      endSegment();
      index += 1;
    } else if (char === '&') {
      if (raw.endsWith('>') || raw.endsWith('<') || next === '>') append('&', '&', false, 1);
      else {
        endSegment();
        index += 1;
      }
    } else if (char === '<' && next === '<' && text[index + 2] !== '<') {
      readHeredocStart();
    } else if (char === "'") {
      const end = text.indexOf("'", index + 1);
      const stop = end === -1 ? text.length : end;
      append(text.slice(index, stop + 1), text.slice(index + 1, stop), true, stop + 1 - index);
    } else if (char === '"') {
      readDoubleQuoted();
    } else if (char === '`') {
      const end = text.indexOf('`', index + 1);
      const stop = end === -1 ? text.length : end;
      substitutions.push(text.slice(index + 1, stop));
      const expansion = text.slice(index, stop + 1);
      append(expansion, expansion, false, expansion.length);
    } else if (char === '$' && (next === '(' || next === '{')) {
      const end = closeExpansion(index + 1);
      if (next === '(') substitutions.push(text.slice(index + 2, end));
      const expansion = text.slice(index, end + 1);
      append(expansion, expansion, false, expansion.length);
    } else {
      append(char, char, false, 1);
    }
  }
  endSegment();
}

function withoutPrefixes(words: readonly Word[]): Word[] {
  let start = 0;
  while (start < words.length) {
    const word = words[start];
    if (!word.wholeQuoted && ASSIGNMENT.test(word.raw)) start += 1;
    else if (PREFIX_KEYWORDS.has(word.raw)) start += 1;
    else if (word.raw === 'xargs') {
      start += 1;
      while (start < words.length && words[start].value.startsWith('-')) {
        start += XARGS_FLAGS_WITH_VALUE.has(words[start].value) ? 2 : 1;
      }
    } else break;
  }
  const kept: Word[] = [];
  for (let index = start; index < words.length; index += 1) {
    const word = words[index];
    if (!word.wholeQuoted && REDIRECT.test(word.raw)) {
      if (REDIRECT_OPERATOR_ONLY.test(word.raw)) index += 1;
      continue;
    }
    kept.push(word);
  }
  return kept;
}

function firstArgument(words: readonly string[]): string | undefined {
  return words.slice(1).find((word) => !word.startsWith('-'));
}

function isSetup(words: readonly string[]): boolean {
  if (SETUP_WORDS.has(words[0])) return true;
  if (words[0] === 'yarn' && words.length === 1) return true;
  const argument = firstArgument(words);
  return SETUP_SUBCOMMANDS.has(words[1]) || (argument !== undefined && SETUP_SUBCOMMANDS.has(argument) && words[0] !== 'node');
}

function readSegment(segment: readonly Word[], depth: number, out: ShellCommand[]): void {
  const words = withoutPrefixes(segment);
  if (words.length === 0) return;
  const values = words.map((word) => word.value);
  if (SETUP_WORDS.has(values[0])) return;
  if (RUNNERS.has(values[0]) || isScriptPath(values[0])) {
    if (!isSetup(normalizeCommandWords(values))) out.push({ written: words.map((word) => word.raw).join(' '), words: values });
    return;
  }
  /* A wrapper such as `lane typecheck 'pnpm exec tsc -b'` carries its command as a quoted word. */
  if (depth >= MAX_NESTING) return;
  for (const word of words) if (word.wholeQuoted) scan(word.value, depth + 1, out);
}

/** Every command in a hook or `run:` text, in order; comments and heredoc bodies are skipped. */
export function shellCommands(text: string): ShellCommand[] {
  const out: ShellCommand[] = [];
  scan(String(text ?? ''), 0, out);
  return out;
}

/** `pnpm exec tsc -b` and `npx tsc -b` both read `tsc -b`. */
export function normalizeCommandWords(words: readonly string[]): string[] {
  if (words[0] === 'pnpm' && words[1] === 'exec') return words.slice(2);
  if (words[0] === 'npx') {
    let start = 1;
    while (start < words.length && words[start].startsWith('-')) start += 1;
    return words.slice(start);
  }
  return [...words];
}

interface ToolMatch {
  id: CheckToolId;
  command: string;
}

const TOOL_BINARIES = new Set(['tsc', 'eslint', 'vitest', 'jest', 'playwright', 'tauri']);
const PACKAGE_MANAGERS = new Set(['pnpm', 'npm', 'yarn']);

function cargoSubcommand(words: readonly string[]): string | undefined {
  return words.slice(1).find((word) => !word.startsWith('+') && !word.startsWith('-'));
}

function nodeFlags(words: readonly string[]): string[] {
  const flags: string[] = [];
  for (const word of words.slice(1)) {
    if (!word.startsWith('-')) break;
    flags.push(word);
  }
  return flags;
}

/** The fixed tool table. */
function toolOf(tokens: readonly string[]): ToolMatch | null {
  const words = (tokens[0] === 'pnpm' || tokens[0] === 'yarn') && TOOL_BINARIES.has(tokens[1]) ? tokens.slice(1) : tokens[0] === 'bunx' ? tokens.slice(1) : tokens;
  switch (words[0]) {
    case 'tsc':
      return { id: 'typeCheck', command: 'tsc' };
    case 'eslint':
      return { id: 'lint', command: 'eslint' };
    case 'vitest':
    case 'jest':
      return { id: 'unitTests', command: words[0] };
    case 'playwright':
      return words[1] === 'test' ? { id: 'browserTests', command: 'playwright test' } : null;
    case 'tauri':
      return words[1] === 'build' ? { id: 'appBuild', command: 'tauri build' } : null;
    case 'node':
      return nodeFlags(words).includes('--test') ? { id: 'nodeTests', command: 'node --test' } : null;
    case 'cargo': {
      const sub = cargoSubcommand(words);
      if (sub === 'test' || sub === 'nextest') return { id: 'rustTests', command: `cargo ${sub}` };
      if (sub === 'clippy') return { id: 'rustLint', command: 'cargo clippy' };
      if (sub === 'fmt') return { id: 'rustFormat', command: 'cargo fmt' };
      if (sub === 'audit') return { id: 'dependencyAudit', command: 'cargo audit' };
      if (sub === 'tauri' && words[words.indexOf('tauri') + 1] === 'build') return { id: 'appBuild', command: 'tauri build' };
      return null;
    }
    default:
      if (PACKAGE_MANAGERS.has(words[0]) && words[1] === 'audit') return { id: 'dependencyAudit', command: `${words[0]} audit` };
      return null;
  }
}

const PNPM_BUILTINS = new Set([
  'exec', 'dlx', 'install', 'i', 'add', 'remove', 'update', 'audit', 'store', 'config', 'why', 'list', 'ls', 'outdated',
  'publish', 'pack', 'link', 'rebuild', 'prune', 'env', 'setup', 'create', 'init', 'import', 'deploy', 'patch', 'fetch',
]);
const YARN_BUILTINS = new Set([...PNPM_BUILTINS, 'workspace', 'workspaces', 'up', 'set', 'cache', 'info', 'node']);
const PNPM_FLAGS_WITH_VALUE = new Set(['--filter', '-F', '-C', '--dir']);

/** The `package.json` script a package manager runs, or null when it runs something else. */
function packageScriptName(tokens: readonly string[]): string | null {
  const [runner] = tokens;
  if (runner === 'npm') {
    if (tokens[1] === 'run' || tokens[1] === 'run-script') return tokens[2] ?? null;
    if (tokens[1] === 'test' || tokens[1] === 't') return 'test';
    if (tokens[1] === 'start') return 'start';
    return null;
  }
  if (runner === 'bun') return tokens[1] === 'run' && tokens[2] && !isScriptPath(tokens[2]) ? tokens[2] : null;
  if (runner !== 'pnpm' && runner !== 'yarn') return null;
  let index = 1;
  while (index < tokens.length && tokens[index].startsWith('-')) index += PNPM_FLAGS_WITH_VALUE.has(tokens[index]) ? 2 : 1;
  const name = tokens[index];
  if (name === undefined) return null;
  if (name === 'run' || name === 'run-script') return tokens[index + 1] ?? null;
  return (runner === 'pnpm' ? PNPM_BUILTINS : YARN_BUILTINS).has(name) ? null : name;
}

const INLINE_FLAGS = new Set(['-e', '--eval', '-p', '--print', '-c', '-m']);
const FLAGS_WITH_VALUE = new Set(['-r', '--require', '--import', '--loader']);
const FILE_RUNNERS = new Set(['node', 'deno', 'bun', 'tsx', 'python', 'python3', 'bash', 'sh', 'uv']);

function stripDotSlash(path: string): string {
  return path.replace(/^(?:\.\/)+/, '');
}

/** The repository file a runner executes; null for inline code or a bare program. */
function scriptFile(tokens: readonly string[]): string | null {
  if (isScriptPath(tokens[0])) return stripDotSlash(tokens[0]);
  if (!FILE_RUNNERS.has(tokens[0])) return null;
  let index = 1;
  if ((tokens[0] === 'deno' || tokens[0] === 'uv' || tokens[0] === 'bun') && tokens[1] === 'run') index = 2;
  while (index < tokens.length && tokens[index].startsWith('-')) {
    if (INLINE_FLAGS.has(tokens[index])) return null;
    index += FLAGS_WITH_VALUE.has(tokens[index]) ? 2 : 1;
  }
  const file = tokens[index];
  return file !== undefined && (file.includes('/') || SCRIPT_FILE.test(file)) ? stripDotSlash(file) : null;
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export interface CommandContext {
  checkScripts: ReadonlySet<string>;
  /** The programs file's check ids for these normalized words, or null when it is silent. */
  declare: (words: readonly string[]) => readonly string[] | null;
}

/** What a command is by its shape, and what the programs file declares it checks. */
export function classifyCommand(command: ShellCommand, context: CommandContext): CommandFact {
  const tokens = normalizeCommandWords(command.words);
  const base = { written: command.written, tokens, declared: context.declare(tokens) };
  const tool = toolOf(tokens);
  if (tool) {
    return { ...base, kind: 'check', tool: tool.id, toolCommand: tool.command, checkScript: null, script: null, name: tool.command };
  }
  const packageScript = packageScriptName(tokens);
  if (packageScript !== null && context.checkScripts.has(packageScript)) {
    return { ...base, kind: 'check', tool: null, toolCommand: null, checkScript: packageScript, script: null, name: packageScript };
  }
  const file = scriptFile(tokens);
  const script =
    file ?? (tokens[0] === 'make' ? ['make', firstArgument(tokens)].filter(Boolean).join(' ') : null) ?? packageScript;
  if (script !== null) {
    return { ...base, kind: 'script', tool: null, toolCommand: null, checkScript: null, script, name: file ? baseName(file) : script };
  }
  return { ...base, kind: 'other', tool: null, toolCommand: null, checkScript: null, script: null, name: tokens.slice(0, 2).join(' ') };
}

/** A local action or a reusable workflow: shown as "uses …" and counted as a script. */
export function usesCommand(target: string): CommandFact {
  const script = `uses ${target}`;
  return {
    written: `uses: ${target}`,
    tokens: ['uses', target],
    kind: 'script',
    tool: null,
    toolCommand: null,
    checkScript: null,
    script,
    declared: null,
    name: `uses ${baseName(target.replace(/@.*$/, ''))}`,
  };
}
