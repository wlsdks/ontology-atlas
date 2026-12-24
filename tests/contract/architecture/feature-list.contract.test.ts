import { execFileSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { routing } from '@/i18n/routing';

const ROOT = process.cwd();
const FEATURES = 'src/features';
const LIST = `${FEATURES}/listed/list.ts`;

const lineOf = (folder: string, id: string) => `export { feature as ${id} } from '../${folder}/feature';`;

/** T1 for the page: a `feature.ts` has one line in the list, and a line has its `feature.ts`. */
function listOffences(list: string, idByFolder: ReadonlyMap<string, string>): string[] {
  const lines = list.split('\n').filter((line) => line.startsWith('export { feature'));
  const wanted = new Map([...idByFolder].map(([folder, id]) => [lineOf(folder, id), folder]));
  return [
    ...[...wanted].filter(([line]) => !lines.includes(line)).map(([line, folder]) => `${folder} is not listed: add \`${line}\` to ${LIST}`),
    ...lines.filter((line) => !wanted.has(line)).map((line) => `\`${line}\` has no such feature.ts: take the line out`),
    ...lines.filter((line, index) => lines.indexOf(line) !== index).map((line) => `\`${line}\` stands twice: take one out`),
  ];
}

function featureFolders(): Map<string, string> {
  const ids = new Map<string, string>();
  for (const folder of readdirSync(join(ROOT, FEATURES))) {
    const file = join(ROOT, FEATURES, folder, 'feature.ts');
    if (existsSync(file)) ids.set(folder, /\bid: '([A-Za-z]+)'/.exec(readFileSync(file, 'utf8'))?.[1] ?? 'its id');
  }
  return ids;
}

describe('the list of features', () => {
  it('names every feature.ts once, and nothing else', () => {
    expect(listOffences(readFileSync(join(ROOT, LIST), 'utf8'), featureFolders())).toEqual([]);
  });

  it('keeps the words of each feature under its id, and of no other folder', () => {
    const own = new Set([...featureFolders()].flatMap(([folder, id]) => routing.locales.map((locale) => `${folder}/messages/${locale}/${id}.json`)));
    const words = globSync('*/messages/**/*.*', { cwd: join(ROOT, FEATURES) }).map((file) => file.replaceAll('\\', '/'));
    expect(words.filter((file) => !own.has(file)), "name it messages/<locale>/<the feature's id>.json").toEqual([]);
  });

  it('is told of a folder without a line, and of a line a merge brought back or kept twice', () => {
    const one = lineOf('desk-lamp', 'deskLamp');
    expect(listOffences('', new Map([['desk-lamp', 'deskLamp']]))).toEqual([`desk-lamp is not listed: add \`${one}\` to ${LIST}`]);
    expect(listOffences(`${one}\n`, new Map())).toEqual([`\`${one}\` has no such feature.ts: take the line out`]);
    expect(listOffences(`${one}\n${one}\n`, new Map([['desk-lamp', 'deskLamp']]))).toEqual([`\`${one}\` stands twice: take one out`]);
  });
});

describe('two branches that each add a feature', () => {
  let scratch: string | null = null;
  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = null;
  });

  it('merge with both lines, and leave the list as it was once both features go', () => {
    const root = (scratch = mkdtempSync(join(tmpdir(), 'atlas-feature-list-')));
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Atlas', '-c', 'user.email=atlas@example.invalid', ...args], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' },
      });
    const list = join(root, LIST);
    const read = () => readFileSync(list, 'utf8');
    const before = readFileSync(join(ROOT, LIST), 'utf8');
    const added = [lineOf('probe-one', 'probeOne'), lineOf('probe-two', 'probeTwo')];

    mkdirSync(dirname(list), { recursive: true });
    writeFileSync(join(root, '.gitattributes'), readFileSync(join(ROOT, '.gitattributes')));
    writeFileSync(list, before);
    git('init', '-q', '-b', 'main');
    git('add', '--all');
    git('commit', '-q', '-m', 'main');
    for (const [index, line] of added.entries()) {
      git('checkout', '-q', '-b', `add-${index}`, 'main');
      writeFileSync(list, `${before}${line}\n`);
      git('commit', '-q', '-a', '-m', line);
    }
    git('merge', '-q', '--no-edit', 'add-0');
    for (const line of added) expect(read().split('\n').filter((one) => one === line)).toHaveLength(1);

    writeFileSync(list, added.reduce((text, line) => text.replace(`${line}\n`, ''), read()));
    expect(read()).toBe(before);
  });
});
