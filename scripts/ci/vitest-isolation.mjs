/**
 * Which test files Vitest runs alone, read from the files themselves. `unit-node` and `contract-node`
 * run their files in one module graph per worker thread, so a module, a global, the environment or
 * the clock one file replaces is what the next file reads; a `jsdom` file has a page and a graph of its
 * own, in a thread, which cannot move the time zone and whose page keeps its address and document.
 * A file whose text does one of these runs in a fresh graph in a child process, with no list to join.
 *
 * The text decides, so it is conservative: any `vi.spyOn` counts, though a spy on a local object is
 * harmless, because telling the two apart needs types. A file that needs to run alone for what its
 * text does not show, such as state a module it imports keeps, says `// @runs-alone: <why>`.
 */
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

/* Node keeps one copy of its own modules for every file in a worker, whatever else is new for each. */
const WRITES_TO_NODE = [
  'writes to a module of Node',
  /import\s+(?:\*\s+as\s+)?(\w+)(?:\s*,\s*\{[^}]*\})?\s+from\s*["']node:[^"']+["'][\s\S]*?\b\1\b(?:\s+as\s+[^)]+\))?(?:\.\w+)+\s*=(?![=>])/,
];
const SAYS_WHY = ['says why it runs alone', /^\/\/ @runs-alone: \S/m];

export const SHARED_CONTEXT_RISKS = [
  ['replaces a module', /\bvi\.(?:mock|doMock|unmock|doUnmock|resetModules)\s*\(/],
  ['stubs a global or the environment', /\bvi\.(?:stubGlobal|unstubAllGlobals|stubEnv|unstubAllEnvs)\s*\(/],
  ['spies on an object', /\bvi\.spyOn\s*\(/],
  [
    'writes `process.env`',
    /process\.env(?:\.\w+|\[[^\]]+\])\s*(?:=(?!=)|\?\?=|\|\|=)|delete\s+process\.env|Object\.assign\(\s*process\.env|process\.env\s*=(?!=)/,
  ],
  [
    'writes a global',
    /\b(?:globalThis|global)\b(?:\s+as\s+[^)]+\))?(?:\.\w+|\[[^\]]+\])\s*(?:=(?!=)|\?\?=)|delete\s+\(?\s*(?:globalThis|global)\b|Object\.(?:defineProperty|assign)\(\s*(?:globalThis|global)\b/,
  ],
  ['holds the global object in a name', /(?:=|\(|,)\s*\(?\s*(?:globalThis|global)\b(?!\s*\.\w+\s*\()(?:\s+as\b|\s*[;,)])/],
  ['replaces a built-in', /\b(?:Date|Math|console|performance|crypto)\.\w+\s*=(?!=)/],
  ['fakes the clock', /\bvi\.(?:useFakeTimers|setSystemTime)\s*\(/],
  ['changes the working folder', /process\.chdir\s*\(/],
  WRITES_TO_NODE,
  SAYS_WHY,
];
/*
 * What a `jsdom` file cannot do in its page: `process.env.TZ` set in a worker thread does not reach the
 * time zone the thread formats in, and a page, as a browser's, refuses to replace these properties.
 */
export const PAGE_RISKS = [
  ['changes the time zone', /vi\.stubEnv\(\s*["'`]TZ["'`]|process\.env(?:\.TZ|\[["'`]TZ["'`]\])\s*(?:=(?!=)|\?\?=)|delete\s+process\.env(?:\.TZ|\[)/],
  ['changes the working folder', /process\.chdir\s*\(/],
  [
    'replaces what a page keeps',
    /(?:\bdefineProperty\(\s*(?:window|globalThis|global)\s*,|\bstubGlobal\()\s*["'`](?:document|location|top|window)["'`]/,
  ],
  WRITES_TO_NODE,
  SAYS_WHY,
];

export const risksIn = (text, risks) => risks.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);

/** The files `patterns` name under `root` whose text holds one of `risks`, from the root. */
export const filesWith = (root, risks, patterns) =>
  globSync(patterns, { cwd: root })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => risksIn(readFileSync(path.join(root, file), 'utf8'), risks).length > 0)
    .sort();
