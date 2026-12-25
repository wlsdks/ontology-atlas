#!/usr/bin/env node
/**
 * Records what the app's TypeScript harness scan answers, so the Rust that takes it over is
 * compared with it: this repository's own agent files (long texts cut), a folder of edges, and the
 * texts its small readers meet.
 *
 *   node src-tauri/crates/agent-file-scan/tests/corpus/record-scan.mjs
 *
 * It ran before the TypeScript scan was deleted (`git log` of the fixture names that commit); it
 * runs again only from a checkout of that commit's parent.
 *
 * A case's files hold what `read_harness_source_text` gives the page: a config file is already cut
 * down to the part Atlas reads, and `refused` names the paths the app's read fails, by code.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const OUT = join(ROOT, 'src-tauri/crates/agent-file-scan/tests/fixtures/recorded-scans.json');

register(`data:text/javascript,${encodeURIComponent(`
  import { existsSync, readFileSync, statSync } from 'node:fs';
  import { createRequire } from 'node:module';
  import { fileURLToPath, pathToFileURL } from 'node:url';
  const ts = createRequire(${JSON.stringify(join(ROOT, 'package.json'))})('typescript');
  const SRC = ${JSON.stringify(`${join(ROOT, 'src')}/`)};
  const isFile = (path) => existsSync(path) && statSync(path).isFile();
  export async function resolve(specifier, context, next) {
    if (specifier.endsWith('/tauri-harness-source')) return { url: 'fake:harness-source', shortCircuit: true };
    let target = null;
    if (specifier.startsWith('@/')) target = SRC + specifier.slice(2);
    else if (/^\\.\\.?\\//.test(specifier) && /\\.tsx?$/.test(context.parentURL ?? '')) target = fileURLToPath(new URL(specifier, context.parentURL));
    if (target) for (const candidate of [target, target + '.ts', target + '.tsx', target + '/index.ts']) {
      if (isFile(candidate)) return next(pathToFileURL(candidate).href, context);
    }
    return next(specifier, context);
  }
  export async function load(url, context, next) {
    if (url === 'fake:harness-source') return { format: 'module', shortCircuit: true, source: \`
      export const listHarnessSourceDirectory = async (_v, _p, path) => globalThis.harnessTree.list(path);
      export const readHarnessSourceText = async (_v, _p, path) => globalThis.harnessTree.read(path);
      export const harnessSourcePathExists = async (_v, _p, path) => globalThis.harnessTree.exists(path);\` };
    if (/node_modules/.test(url) || !/\\.tsx?$/.test(url)) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { fileName: url, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX } });
    return { format: 'module', shortCircuit: true, source: 'import.meta.env = {};' + outputText };
  }`)}`);

const load = (path) => import(pathToFileURL(join(ROOT, path)).href);
const { scanHarness } = await load('src/entities/agent-files/model/repo-scan.ts');
const { harnessReadClass, harnessListClass } = await load('src/entities/agent-files/model/harness-read-scope.ts');
const { hookScriptPath } = await load('src/entities/agent-files/model/hook-wiring.ts');
const { ruleGlobs, scriptPathScopes, workflowPathFilters } = await load('src/entities/agent-files/model/scope-declarations.ts');
const { bridgePort } = await load('src/features/harness-report/model/bridge-port.ts');

/** The app's three source commands over a case, with the codes `src-tauri/crates/connected-code/src/harness_source` gives. */
function tree({ files, refused = {} }) {
  const isFolder = (path) => path === '' || Object.keys(files).some((file) => file.startsWith(`${path}/`));
  const refuse = (path, kind) => {
    if (refused[path]) throw refused[path];
    if (kind === 'invalid') throw 'harness-path-invalid';
    if (kind === 'denied') throw 'harness-path-denied';
    if (kind === 'not-allowed') throw `harness-path-not-allowed: ${path}`;
  };
  return {
    list(path) {
      refuse(path, harnessListClass(path));
      if (path in files) throw 'harness-not-a-directory';
      if (!isFolder(path)) throw 'harness-path-missing';
      const prefix = path ? `${path}/` : '';
      const entries = new Map();
      for (const file of Object.keys(files).filter((file) => file.startsWith(prefix))) {
        const [name, child] = file.slice(prefix.length).split('/');
        if (harnessListClass(name) !== 'denied') entries.set(name, child === undefined ? 'file' : 'directory');
      }
      return [...entries].map(([name, kind]) => ({ name, kind })).sort((a, b) => Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)));
    },
    read(path) {
      refuse(path, harnessReadClass(path));
      if (!(path in files)) throw isFolder(path) ? 'harness-not-a-file' : 'harness-path-missing';
      return { text: files[path], lastModified: 1, bytes: Buffer.byteLength(files[path]) };
    },
    exists(path) {
      const kind = harnessReadClass(path);
      if (kind === 'invalid') throw 'harness-path-invalid';
      return kind !== 'denied' && (path in files || isFolder(path));
    },
  };
}

async function recorded({ name, files, refused, excluded = [] }) {
  globalThis.harnessTree = tree({ files, refused });
  const progress = [];
  const asked = { name, files, ...(refused ? { refused } : {}), excluded };
  try {
    const report = await scanHarness(bridgePort({ vaultRoot: '/vault', projectSlug: 'p' }), {
      excludedFolders: excluded,
      onProgress: ({ stage, done, total }) => progress.push([stage, done, total]),
    });
    const texts = (map) => [...map].map(([path, text]) => [path, text !== '']);
    return {
      ...asked,
      progress,
      // Each file's text is the case's own, so only its path and size are kept.
      answer: {
        files: [...report.contents].map(([path, text]) => {
          if (text !== files[path]) throw new Error(`${path} was answered with another text`);
          return [path, Buffer.byteLength(text)];
        }),
        hookGroups: report.hookGroups,
        checkScripts: [...report.checkScriptCommands],
        declarations: report.declarations,
        gitHooks: texts(report.gitHookTexts),
        workflows: texts(report.workflowTexts),
        checkPrograms: report.checkProgramsFile?.path ?? null,
        topLevelFolders: report.topLevelFolders,
        skipped: report.skipped,
      },
    };
  } catch (error) {
    return { ...asked, progress, error: error.code };
  }
}

const sorted = (value) => Array.isArray(value)
  ? value.map(sorted)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, entry]) => [key, sorted(entry)]))
    : value;
const hooksPart = (hooks) => Object.fromEntries(Object.entries(hooks).map(([event, groups]) => [
  event, groups.map((group) => ({ hooks: group.hooks.filter((hook) => hook.command).map(({ command }) => ({ command })) })),
]));
/** The part of a config file the app's read gives the page (`harness_source/projection.rs`). */
const PARTS = {
  '.mcp.json': (file) => ({ mcpServers: Object.fromEntries(Object.keys(file.mcpServers ?? {}).map((name) => [name, {}])) }),
  '.claude/settings.json': (file) => ({
    ...(file.hooks ? { hooks: hooksPart(file.hooks) } : {}),
    ...(file.permissions ? { permissions: Object.fromEntries(['allow', 'deny', 'ask'].filter((key) => Array.isArray(file.permissions[key])).map((key) => [key, file.permissions[key].map(() => '')])) } : {}),
  }),
  '.codex/hooks.json': (file) => ({ hooks: hooksPart(file.hooks ?? {}) }),
  'package.json': (file) => ({ scripts: file.scripts ?? {} }),
};

/** This repository's tracked agent files. A text no reader looks inside keeps its first 160 characters. */
function thisRepository() {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const files = {};
  for (const path of tracked) {
    const top = path.split('/')[0];
    if (harnessReadClass(path) === 'not-allowed' || harnessReadClass(path) === 'denied') {
      // A folder the scan names but does not open.
      if (path.includes('/') && !top.startsWith('.')) files[`${top}/held`] = '';
      continue;
    }
    const text = readFileSync(join(ROOT, path), 'utf8');
    if (PARTS[path]) files[path] = JSON.stringify(sorted(PARTS[path](JSON.parse(text))));
    else if (path === '.codex/config.toml') files[path] = text.split('\n').filter((line) => line.startsWith('[mcp_servers')).join('\n');
    else if (path.startsWith('.githooks/') || path === '.gitignore') files[path] = text;
    else if (path.startsWith('.claude/rules/')) files[path] = /^---\n[\s\S]*?\n---/.exec(text)?.[0] ?? text.slice(0, 160);
    else if (path.startsWith('.github/workflows/')) files[path] = text.split('\njobs:')[0] + '\njobs:\n';
    else files[path] = text.slice(0, 160);
  }
  return { name: 'this repository', files, excluded: [] };
}

const hooks = (byEvent) => JSON.stringify({ hooks: Object.fromEntries(Object.entries(byEvent).map(([event, commands]) => [event, [{ hooks: commands.map((command) => ({ command })) }]])) });
const EDGES = {
  name: 'edges',
  excluded: ['ontology'],
  files: {
    'AGENTS.md': '# root\n',
    'CLAUDE.md': '# 안내 — with a wide text\n',
    '.aiignore': '',
    'README.md': 'never read',
    'src/AGENTS.md': 'refused',
    'app/AGENTS.md': '# app\n',
    'app/deep/AGENTS.md': 'too deep',
    'dist/AGENTS.md': 'a build folder',
    '.hidden/AGENTS.md': 'a dot folder',
    'ontology/a.md': '',
    'output/run.log': '',
    'keep/file.ts': '',
    'nested/inner/file.ts': '',
    'Zeta/file': '',
    'élan/file': '',
    '한글/file': '',
    'secrets/key.txt': '',
    '.claude/settings.json': hooks({
      PermissionRequest: ['"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/guard.sh"', 'npx prettier --write src/index.js'],
      PreToolUse: ['"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/guard.sh"', 'bash -x scripts/check.sh --all', 'node ./scripts/gone.mjs', '  ', 'bash $HOOKS/guard.sh', 'scripts/Alpha.py', 'node .claude/hooks/secret.js'],
      Stop: ['python3 a/b/c/d/e/f/g/h/i/j/k/l/m/n.py', 'bash ../outside.sh', 'true', 'bash scripts.sh', 'node app.js'],
    }),
    '.codex/hooks.json': hooks({ PreToolUse: ['bash .codex/hooks/guard.sh', 'bash .codex/hooks/guard.sh'] }),
    '.codex/hooks/guard.sh': '#!/bin/sh\n',
    '.codex/hooks/.keep': '',
    '.codex/notes.txt': 'not allowed',
    '.codex/auth.json': '{"never":"listed"}',
    '.codex/config.toml': '[mcp_servers.atlas]\n[mcp_servers.other]',
    'scripts/check.sh': '',
    'scripts/Alpha.py': '',
    'scripts.sh/held': '',
    '.claude/hooks/guard.sh': '#!/bin/sh\n',
    '.claude/hooks/secret.js': 'never listed',
    '.claude/hooks/moved.sh': 'refused',
    '.claude/rules/always.md': '---\ndescription: all\n---\n',
    '.claude/rules/big.md': 'refused',
    '.claude/rules/credentials.md': 'never listed',
    '.claude/rules/inline.md': '---\npaths: [src/**, "app/**"]\n---\n',
    '.claude/rules/note.txt': '---\npaths: src/**\n---\n',
    '.claude/rules/sub/scoped.md': '---\npaths:\n  - "src/**"\n  - app/**\n---\n\n# Scoped\n',
    '.claude/skills/a/SKILL.md': 'one level',
    '.claude/skills/a/b/c/d/deepest.md': 'the last level read',
    '.claude/skills/a/b/c/d/e/below.md': 'one too deep',
    '.claude/skills/a/node_modules/x.md': 'never entered',
    '.claude/skills/huge/SKILL.md': 'refused listing',
    '.githooks/pre-push': '#!/bin/sh\ngrep -E "^(src|app)/" "scripts/lib/check.mjs"\n',
    '.githooks/commit-msg': 'refused',
    '.githooks/lib/shared.sh': 'a folder, not a hook',
    '.github/workflows/b.yaml': 'on:\n  push:\n    paths:\n      - "src/**"\n      - docs/**\njobs:\n  x:\n    paths:\n      - no\n',
    '.github/workflows/a.yml': 'on: push\r\njobs:\r\n',
    '.github/workflows/refused.yml': 'refused',
    '.github/workflows/notes.md': 'no workflow',
    '.github/workflows/sub/c.yml': 'a folder down',
    '.gitignore': '# a comment\r\noutput/\r\n/keep/\n*.log\n!nested\nnested/inner\nno[t]this\n\n',
    'package.json': JSON.stringify({ scripts: { build: 'vite', lint: 'eslint', linty: 'no', 'test:run': 'vitest run', test: 7, typecheck: 'tsc' } }),
  },
  refused: {
    'src/AGENTS.md': 'harness-path-not-allowed: src/AGENTS.md',
    '.claude/rules/big.md': 'harness-file-too-large',
    '.claude/hooks/moved.sh': 'harness-path-changed',
    '.claude/skills/huge': 'harness-listing-too-large',
    '.githooks/commit-msg': 'harness-not-text',
    '.github/workflows/refused.yml': 'harness-read-failed: .github/workflows/refused.yml: denied',
    '.mcp.json': 'harness-path-denied',
  },
};
const SMALL = [
  { name: 'a repository with no harness', files: { 'README.md': 'hello', 'src/a.ts': '' } },
  { name: 'configs that do not parse', files: { 'AGENTS.md': '', 'package.json': '', '.claude/settings.json': '', '.codex/hooks.json': '{}', '.github/check-programs.yml': 'version: 1\n' } },
  { name: 'scripts that are no table', files: { 'package.json': '{"scripts":["lint"]}', '.codex/hooks.json': '{"hooks":{}}' } },
  { name: 'a root that is a file', files: { 'a.md': '' }, refused: { '': 'harness-not-a-directory' } },
  { name: 'a root that is gone', files: {}, refused: { '': 'harness-path-missing' } },
  { name: 'a root that cannot be listed', files: {}, refused: { '': 'harness-read-failed: .: denied' } },
  { name: 'a root with too many entries', files: {}, refused: { '': 'harness-listing-too-large' } },
  { name: 'a refusal that means nothing can be read', files: { 'AGENTS.md': '' }, refused: { 'CLAUDE.md': 'harness-binding-changed' } },
];

let seed = 20261217;
const random = (below) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % below;
};
const pick = (items) => items[random(items.length)];
const some = (items, most, joint = '') => Array.from({ length: random(most) + 1 }, () => pick(items)).join(joint);

const WORDS = ['bash', 'sh', '/bin/zsh', 'node', 'deno', 'npx', '-x', '--flag=1', 'a.sh', './b/c.mjs', 'x.py', '"${CLAUDE_PROJECT_DIR:-.}/h/a.sh"', '${CLAUDE_PROJECT_DIR}/q.js', '$CLAUDE_PROJECT_DIR/w.cjs', '"$CLAUDE_PROJECT_DIR"/z.sh', '/abs/a.sh', '~/a.sh', '../a.sh', 'a/../b.sh', './/c.sh', '$X/a.sh', 'true', "'q uoted.sh'", 'run.ts', '\u3000', '&&'];
const GLOBS = ['src/**', '"app/**"', "'a b/*.ts'", './x', '[a, "b/**"]', 'a/**, b/**', '"a, b"', '', ' ', '한글/**', '"', '""'];
const RULE_LINES = ['paths:', 'paths: ', 'paths:\t', '  - ', '\t-', '  -', 'description: x', '---', '', '  - x\r', 'paths: x\r'];
const SCRIPT_BITS = ['^src/', '^(src|app)/', '^\\.claude/', '^(a\\.b|c-d)/', '"src/lib/*.ts"', "'a/b/'", '"a"', '^src', '/', '"', "'", '^(', ')', '|', 'a/b/c', '\n', ' ', '"x/**/y"', '"\u2028a/b"'];
const YAML_LINES = ['on:', '  push:', '    paths:', '    paths: ', '      - "src/**"', "      - 'a'", '      - docs/** ', '      -', 'jobs:', '  jobs:', '    branches:', '', '      - x\r', '    paths:\r', '\t- tab'];

const texts = {
  scripts: Array.from({ length: 250 }, () => some(WORDS, 4, pick([' ', '  ', '\t']))),
  rules: Array.from({ length: 250 }, () => `${pick(['---\n', '---\n', '---\r\n', ''])}${Array.from({ length: random(6) + 1 }, () => pick(RULE_LINES) + (random(2) ? pick(GLOBS) : '')).join('\n')}${pick(['\n---\n', '\n---', '\n'])}`),
  guards: Array.from({ length: 250 }, () => some(SCRIPT_BITS, 7)),
  workflows: Array.from({ length: 250 }, () => some(YAML_LINES, 9, '\n')),
};
const unique = (list) => [...new Set(list)];

const out = {
  cases: [await recorded(thisRepository()), await recorded(EDGES)],
  readers: {
    scripts: unique(texts.scripts).map((text) => [text, hookScriptPath(text)]),
    rules: unique(texts.rules).map((text) => [text, ruleGlobs(text)]),
    guards: unique(texts.guards).map((text) => [text, scriptPathScopes(text)]),
    workflows: unique(texts.workflows).map((text) => [text, workflowPathFilters(text)]),
  },
};
for (const small of SMALL) out.cases.push(await recorded(small));
const rows = (list) => list.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
writeFileSync(OUT, `{\n  "cases": [\n${rows(out.cases)}\n  ],\n  "readers": {\n${Object.entries(out.readers).map(([name, list]) => `  ${JSON.stringify(name)}: [\n${rows(list)}\n  ]`).join(',\n')}\n  }\n}\n`);
console.log(out.cases.map(({ name, answer, error }) => `${name}: ${error ?? `${answer.files.length} files, ${answer.skipped.length} skipped`}`).join('\n'));
