import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';

const REPOSITORY_CODE = /(?:^|[\s"'=])((?:scripts|mcp|cli|tests)\/[\w./-]+\.[cm]?[jt]s)(?=$|[\s"';&|)])/g;
const SIBLING_CODE = /['"`]((?:\.{1,2}\/)?[\w./-]+\.[cm]?[jt]s)['"`]/g;

/**
 * The repository code files a shell command runs, following `pnpm <script>` into `package.json`.
 * Only what a command names: the caller follows imports.
 */
export function commandFiles(command, root = '.') {
  const path = `${root}/package.json`;
  const scripts = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).scripts ?? {} : {};
  const files = new Set();
  const seen = new Set();
  const visit = (text) => {
    for (const match of text.matchAll(REPOSITORY_CODE)) files.add(match[1]);
    for (const [, name] of text.matchAll(/\bpnpm (?:run )?([\w:.-]+)/g)) {
      if (seen.has(name) || typeof scripts[name] !== 'string') continue;
      seen.add(name);
      visit(scripts[name]);
    }
  };
  visit(command);
  return [...files].sort();
}

/** `commandFiles` of the named `package.json` scripts. */
export function packageScriptFiles(names, root = '.') {
  return commandFiles(names.map((name) => `pnpm ${name}`).join(' && '), root);
}

/**
 * The repository code files a script names by path, from the root or beside itself, one level deep: a
 * script that runs its steps by path (the build runs data, bundle, prerender and gate scripts as child
 * processes), or a test that starts the script it tests, names files no import reaches.
 */
export function filesNamedBy(files, root = '.') {
  const named = new Set();
  for (const file of files) {
    const path = `${root}/${file}`;
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    for (const match of text.matchAll(REPOSITORY_CODE)) named.add(match[1]);
    for (const match of text.matchAll(SIBLING_CODE)) named.add(posix.join(posix.dirname(file), match[1]));
  }
  return [...named].sort();
}
