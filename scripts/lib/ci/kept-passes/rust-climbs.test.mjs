import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { DECLARED_CLIMBS } from './declared-climbs.mjs';
import { readsByClimbing } from './rust-climbs.mjs';

const ROOT = join(import.meta.dirname, '../../../..');
const FILES = ['docs/note.md', 'docs/guides/a.md', 'samples/shop/cart.md', 'src/data/protocol.ts', 'src-tauri/crates/one/src/lib.rs', 'src-tauri/crates/two/src/lib.rs'];
const snapshot = {
  isFile: (path) => FILES.includes(path),
  isFolder: (path) => FILES.some((file) => file.startsWith(`${path}/`)),
};
const reads = (source, options = {}) => {
  const { files, folders, unknown } = readsByClimbing(source, { crate: 'src-tauri/crates/one', snapshot, ...options });
  return { paths: [...files, ...folders].sort(), unknown };
};
const HERE = 'Path::new(env!("CARGO_MANIFEST_DIR"))';

describe('readsByClimbing', () => {
  it('follows joins of literals and of the file\'s own constants', () => {
    for (const [source, paths] of Object.entries({
      [`const OUT: &str = "src/data/protocol.ts"; let p = ${HERE}\n  .join("../../..")\n  .join(OUT);`]: ['src/data/protocol.ts'],
      [`let p = ${HERE}.join("..").join("..").join("..").join("samples").join("shop");`]: ['samples/shop'],
      [`let p = ${HERE}.join("../../../docs").join(name);`]: ['docs'],
      [`std::fs::create_dir_all(file.parent().unwrap()).unwrap(); let p = ${HERE}.join("tests");`]: [],
    })) assert.deepEqual(reads(source), { paths, unknown: [] }, source);
  });

  it('names every climb it cannot follow', () => {
    for (const [source, unknown] of Object.entries({
      [`let p = ${HERE}.join("../../..").join(name);`]: [`let p = ${HERE}.join("../../..").join(name)`],
      [`let p = ${HERE}.join("../../..").join(OUT);`]: [`let p = ${HERE}.join("../../..").join(OUT)`],
      [`let up = ${HERE}.join("..");`]: [`let up = ${HERE}.join("..")`],
      [`let up = ${HERE}.ancestors().nth(3);`]: [`let up = ${HERE}.ancestors().nth(3)`],
      [`let root = ${HERE}.join("tests"); let up = root\n  .parent()\n  .unwrap();`]: ['let up = root .parent() .unwrap()'],
      [`const A: &str = "docs"; mod b { const A: &str = "src"; } let p = ${HERE}.join("../../..").join(A);`]: [`let p = ${HERE}.join("../../..").join(A)`],
    })) assert.deepEqual(reads(source), { paths: [], unknown }, source);
  });

  it('takes a call of the function that gives the root as a climb', () => {
    const roots = ['repository_root'];
    assert.deepEqual(reads('let v = repository_root().join("samples/shop");', { roots }), { paths: ['samples/shop'], unknown: [] });
    assert.deepEqual(reads('let root = repository_root();', { roots }).unknown, ['let root = repository_root()']);
  });

  it('believes a declaration only while the file bears it out', () => {
    const source = `fn repository(path: &str) -> PathBuf { ${HERE}.join("../../..").join(path) }\nfn t() { repository("samples/shop"); }\n`;
    const declaration = { climbs: [`${HERE}.join("../../..").join(path)`], reads: ['samples/shop'], notRead: ['docs'], holds: 'fn t()' };
    const read = (text, change = {}) => reads(text, { declaration: { ...declaration, ...change } });
    assert.deepEqual(read(source), { paths: ['samples/shop'], unknown: [] });
    assert.deepEqual(read(`${source}let c = file.parent();`).unknown, ['let c = file.parent()'], 'a new climb');
    assert.deepEqual(read(`${source}repository("docs/guides");`).unknown, ['docs/guides'], 'a new path, though the folder above it is not read');
    assert.deepEqual(read(`${source}repository(&format!("docs/guides/{name}.md"));`).unknown, ['docs/guides'], 'a path cut by a placeholder');
    assert.deepEqual(read(`${source}repository("docs");`).unknown, [], 'a path looked at and not read');
    assert.deepEqual(read(source.replace('.join(path)', '.join(other)')).unknown.length, 2, 'a climb that changed');
    assert.deepEqual(read(source.replace('fn t()', 'fn u()')).unknown, ['fn t()'], 'the text its reason depends on');
    assert.deepEqual(read(source, { reads: ['samples/gone', 'samples/shop'] }).unknown, ['samples/gone'], 'a declared path that is gone');
  });
});

it('every declared file exists', () => {
  assert.deepEqual(Object.keys(DECLARED_CLIMBS).filter((file) => !existsSync(join(ROOT, file))), []);
});
