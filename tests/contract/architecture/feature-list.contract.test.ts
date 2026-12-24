import { execFileSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { routing } from '@/i18n/routing';

import { repositoryFiles } from '../../helpers/repository-files';

const ROOT = process.cwd();
const FEATURES = 'src/features';
const LIST = `${FEATURES}/listed/list.ts`;

const RUST = 'src-tauri/src/features';
const RUST_LIST = `${RUST}.rs`;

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

/** T1 for the Rust sides: a folder has one line in the list, and a page folder of its name. */
function rustListOffences(list: string, folders: readonly string[], pageFolders: ReadonlySet<string>): string[] {
  const lines = (/^features! \{\n([\s\S]*?)^\}/m.exec(list)?.[1] ?? '').split('\n').map((line) => /^ {4}(\w+);$/.exec(line)?.[1] ?? line).filter((line) => line !== '');
  return [
    ...folders.filter((folder) => !lines.includes(folder)).map((folder) => `${RUST}/${folder} is not listed: add \`    ${folder};\` to ${RUST_LIST}`),
    ...lines.filter((line) => !folders.includes(line)).map((line) => `\`${line}\` has no such folder: take the line out of ${RUST_LIST}`),
    ...lines.filter((line, index) => lines.indexOf(line) !== index).map((line) => `\`${line}\` stands twice in ${RUST_LIST}: take one out`),
    ...folders.filter((folder) => !pageFolders.has(folder.replaceAll('_', '-'))).map((folder) => `${RUST}/${folder} is of no feature: ${FEATURES}/${folder.replaceAll('_', '-')}/feature.ts is not there`),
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

  it('names the Rust side of a feature once, and none of no feature', () => {
    const folders = readdirSync(join(ROOT, RUST), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name);
    expect(rustListOffences(readFileSync(join(ROOT, RUST_LIST), 'utf8'), folders, new Set(featureFolders().keys()))).toEqual([]);
    const written = [...featureFolders().keys()].filter((folder) => existsSync(join(ROOT, FEATURES, folder, 'contract.ts')));
    expect(written.filter((folder) => !folders.includes(folder.replaceAll('-', '_'))), 'its Rust side is gone: delete its contract.ts').toEqual([]);
    const page = new Set(['planted-lamp']);
    expect(rustListOffences('features! {\n    planted_lamp;\n}\n', ['planted_lamp'], page)).toEqual([]);
    expect(rustListOffences('features! {\n}\n', ['planted_lamp'], page)).toEqual([expect.stringMatching(/planted_lamp is not listed/)]);
    expect(rustListOffences('features! {\n    planted_lamp;\n    planted_lamp;\n    planted_clock;\n}\n', ['planted_lamp'], page)).toEqual([expect.stringMatching(/`planted_clock` has no such folder/), expect.stringMatching(/stands twice/)]);
    expect(rustListOffences('features! {\n    planted_lamp;\n}\n', ['planted_lamp'], new Set())).toEqual([expect.stringMatching(/planted_lamp is of no feature/)]);
  });

  it('keeps the words of each feature under its id, and of no other folder', () => {
    const own = new Set([...featureFolders()].flatMap(([folder, id]) => routing.locales.map((locale) => `${folder}/messages/${locale}/${id}.json`)));
    const words = globSync('*/messages/**/*.*', { cwd: join(ROOT, FEATURES) }).map((file) => file.replaceAll('\\', '/'));
    expect(words.filter((file) => !own.has(file)), "name it messages/<locale>/<the feature's id>.json").toEqual([]);
  });

  it('is told of a folder without a line, and of a line a merge brought back or kept twice', () => {
    const one = lineOf('planted-lamp', 'plantedLamp');
    expect(listOffences('', new Map([['planted-lamp', 'plantedLamp']]))).toEqual([`planted-lamp is not listed: add \`${one}\` to ${LIST}`]);
    expect(listOffences(`${one}\n`, new Map())).toEqual([`\`${one}\` has no such feature.ts: take the line out`]);
    expect(listOffences(`${one}\n${one}\n`, new Map([['planted-lamp', 'plantedLamp']]))).toEqual([`\`${one}\` stands twice: take one out`]);
  });
});

/** A list that has one line for a feature, a rule that says what it reaches, and what a command writes. */
const MAY_NAME_A_FEATURE = [LIST, RUST_LIST, '.claude/rules/', 'docs/', 'scripts/data/'];

/** The files outside a feature's own folders that name it: by its folder, its Rust module or its stored keys. */
function namedOutside(texts: ReadonlyMap<string, string>, folder: string, id: string): string[] {
  const snake = folder.replaceAll('-', '_');
  const names = new RegExp(`\\bfeatures/(?:${folder}|${snake})\\b(?!-)|\\bfeatures::${snake}\\b|\\batlas\\.feature\\.${id}\\b`);
  const own = [`${FEATURES}/${folder}/`, `${RUST}/${snake}/`, `${RUST}/${snake}.rs`];
  return [...texts].filter(([file, text]) => ![...own, ...MAY_NAME_A_FEATURE].some((place) => file.startsWith(place)) && names.test(text)).map(([file]) => file);
}

describe('a feature that can leave whole', () => {
  it('is named by no file outside its own folders, so deleting them breaks nothing', () => {
    const files = repositoryFiles().filter((file) => /\.(?:tsx?|mjs|js|json|rs|toml|ya?ml|sh|css|html)$/.test(file) && !/(?:^|\/)fixtures\//.test(file));
    expect(files.length).toBeGreaterThan(3_000);
    const texts = new Map(files.map((file) => [file, readFileSync(join(ROOT, file), 'utf8')]));
    const named = [...featureFolders()].flatMap(([folder, id]) => namedOutside(texts, folder, id).map((file) => `${file} names the feature ${folder}: move what needs it into ${FEATURES}/${folder}/`));
    expect(named).toEqual([]);
  });

  it('is found in a planted file by each of its names, and not by a longer one', () => {
    const texts = (text: string) => new Map([['src/views/desk/ui/Desk.tsx', text]]);
    for (const text of ["import { Lamp } from '@/features/planted-lamp/ui/Lamp';", 'crate::features::planted_lamp::Needs', "'atlas.feature.plantedLamp.on'", 'src-tauri/src/features/planted_lamp.rs']) {
      expect(namedOutside(texts(text), 'planted-lamp', 'plantedLamp'), text).toHaveLength(1);
    }
    expect(namedOutside(texts("'@/features/planted-lamp-shade' atlas.feature.plantedLampShade.on"), 'planted-lamp', 'plantedLamp')).toEqual([]);
    expect(namedOutside(new Map([[`${FEATURES}/planted-lamp/ui/Lamp.tsx`, "'atlas.feature.plantedLamp.on'"]]), 'planted-lamp', 'plantedLamp')).toEqual([]);
  });
});

describe('two branches that each add a feature', () => {
  let scratch: string | null = null;
  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = null;
  });

  it('merge with both lines, and leave both lists as they were once both features go', () => {
    const root = (scratch = mkdtempSync(join(tmpdir(), 'atlas-feature-list-')));
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Atlas', '-c', 'user.email=atlas@example.invalid', ...args], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' },
      });
    const before = new Map([LIST, RUST_LIST].map((file) => [file, readFileSync(join(ROOT, file), 'utf8')]));
    const read = (file: string) => readFileSync(join(root, file), 'utf8');
    const added = ['one', 'two'].map((name) => new Map([[LIST, `${lineOf(`probe-${name}`, `probe${name}`)}\n`], [RUST_LIST, `    probe_${name};\n`]]));

    writeFileSync(join(root, '.gitattributes'), readFileSync(join(ROOT, '.gitattributes')));
    for (const [file, text] of before) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    git('init', '-q', '-b', 'main');
    git('add', '--all');
    git('commit', '-q', '-m', 'main');
    for (const [index, lines] of added.entries()) {
      git('checkout', '-q', '-b', `add-${index}`, 'main');
      writeFileSync(join(root, LIST), before.get(LIST)! + lines.get(LIST)!);
      writeFileSync(join(root, RUST_LIST), before.get(RUST_LIST)!.replace(/\}\n$/, `${lines.get(RUST_LIST)!}}\n`));
      git('commit', '-q', '-a', '-m', `add ${index}`);
    }
    git('merge', '-q', '--no-edit', 'add-0');
    for (const [file, text] of before) {
      const merged = read(file);
      for (const lines of added) expect(merged.split(lines.get(file)!)).toHaveLength(2);
      expect(added.reduce((left, lines) => left.replace(lines.get(file)!, ''), merged)).toBe(text);
    }
  });
});
