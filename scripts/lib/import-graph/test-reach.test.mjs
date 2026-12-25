import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { canStartProgram, chosenTestsCanStartProgram, createTestReach } from './test-reach.mjs';

const repo = mkdtempSync(path.join(tmpdir(), 'test-reach-'));
after(() => rmSync(repo, { recursive: true, force: true }));

const write = (file, text = '') => {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), text);
};

write('tsconfig.base.json', JSON.stringify({ compilerOptions: { paths: { '@/*': ['./*'], '@/shared/*': ['./src/shared/*'] } } }));
write('cli/src/engine.mjs', "import { helper } from './engine/helpers.mjs';\n");
write('cli/src/engine/helpers.mjs');
write('cli/src/entry.mjs');
write('src/shared/lib/format.ts', "import { engine } from '../../../cli/src/engine.mjs';\n");
write('src/shared/lib/format.test.ts', "import { format } from '@/shared/lib/format';\nconst sample = 'cli/src/entry.mjs';\n");
write('src/views/home/model/rank.ts', "import table from './table.json';\nimport worker from './rank-worker.js?worker';\n");
write('src/views/home/model/table.json', '{}');
write('src/views/home/model/rank-worker.ts');
write('src/views/home/model/rank.perf.test.ts', "import { rank } from '@/src/views/home/model/rank';\n");
write('src/views/home/ui/index.ts', "export * from './Home';\n");
write('src/views/home/ui/Home.tsx', "import { removed } from './removed';\nimport ja from '@/messages/ja.json';\n");
write('src/views/home/ui/Home.test.tsx', "import { Home } from '../ui';\n");
write('tests/helpers/read-styles.ts', `import { readFileSync } from 'node:fs';
// Not read: 'styles/comment.css'.
export const read = (name) => readFileSync(\`styles/parts/\${name}.css\`);
export const readAt = (path) => readFileSync(path);
`);
write('src/styles/parts.test.ts', "import { read } from '../../tests/helpers/read-styles';\n");
write('src/styles/named.test.ts', "import { readAt } from '../../tests/helpers/read-styles';\nconst read = [readAt('styles/named.css'), readAt('./beside.json'), join(here, '..')];\n");
write('src/styles/data.test.ts', "const sample = 'styles/named.css';\n");
write('src/styles/time.perf.test.ts', "import { readAt } from '../../tests/helpers/read-styles';\nreadAt('styles/named.css');\n");
write('src/styles/chapters.ts', "export const chapters = import.meta.glob<string>('/docs/guide/*.md', { query: '?raw' });\n");
write('src/styles/chapters.test.ts', "import { chapters } from './chapters';\n");
write('src/graph/view.ts', "import './loop';\n");
write('src/graph/loop.ts', "import './view';\n");
write('src/graph/model.ts', "import type { View } from './view';\nexport type { View as ModelView } from './view';\nimport type { Removed } from './removed-type';\nexport const model = 1;\n");
write('src/graph/model.perf.test.ts', "import { model } from './model';\n");
write('src/graph/type-forms.test.ts', `import type View from './view';
import type * as Views from './view';
import /* annotation */ type {
  View,
  View as OtherView,
} from './view';
export type * from './view';
export type * as Views from './view';
export type { View, View as OtherView } from './view';
`);
write('src/graph/runtime-forms.test.ts', `import { type View, model } from './model';
import type from './view';
import './side-effect';
const dynamic = import('./removed-runtime');
const example = "import type View from './quoted-code'";
export { type View, model } from './model';
`);
write('src/graph/side-effect.ts');
write('src/graph/quoted-code.ts');
write('src/graph/template-data.test.ts', 'const sample = `\nimport type View from "./view";\n`;\n');
write('src/graph/unsupported.test.ts', `export type { "View" as View } from './view';
import { type View } from './view';
const example = <div>import type View from './view'</div>;
import type { Later } from './later';
`);
write('src/graph/later.ts');
write('src/pages/meta.test.ts', `it.each(['en', 'ko'])('%s', async (locale) => {
  const { default: metadata } = await import(\`../../messages/\${locale}/metadata.json\`);
  const strings = await import(\`./locales/\${locale}-\${'strings'}.ts\`);
  const named = \`./table-\${locale}.json\`;
});
`);
write('messages/en/metadata.json', '{}');
write('messages/ko/metadata.json', '{}');
write('messages/en/other.json', '{}');
write('src/pages/locales/en-strings.ts', "import { shared } from '../shared';\n");
write('src/pages/shared.ts');
write('src/pages/table-en.json', '{}');

// Words: one screen a test shows, one it reaches through a namespace nobody wrote down, and one read from the disk.
write('src/words/Nav.tsx', "import { useTranslations } from 'use-intl';\nconst t = useTranslations('nav');\n");
write('src/words/Agents.tsx', "import { useTranslations } from 'use-intl';\nconst t = useTranslations('agents.list');\n");
write('src/words/Title.tsx', "import { useTranslations } from 'use-intl';\nconst t = useTranslations(namespace);\n");
const shows = (screen) => `import { ${screen} } from './${screen}';\nimport de from '../../messages/de.json';\nrender(<IntlProvider messages={de}><${screen} /></IntlProvider>);\n`;
for (const screen of ['Nav', 'Agents', 'Title']) write(`src/words/${screen}.test.tsx`, shows(screen));
write('src/words/keys-only.test.tsx', "import { Nav } from './Nav';\n");
write('src/words/disk.test.ts', "import { readFileSync } from 'node:fs';\nJSON.parse(readFileSync('messages/de.json', 'utf8'));\n");

const reach = createTestReach(repo);

test('an import chain through relative, alias, .js-to-source and index specifiers reaches its tests', () => {
  assert.deepEqual(reach.testsReaching(['cli/src/engine/helpers.mjs']), {
    unit: ['src/shared/lib/format.test.ts'],
    perf: [],
  });
  assert.deepEqual(reach.testsReaching(['src/views/home/ui/Home.tsx']).unit, ['src/views/home/ui/Home.test.tsx']);
});

test('a JSON import and a query-suffixed import are edges, and each test is grouped by its project', () => {
  for (const file of ['src/views/home/model/table.json', 'src/views/home/model/rank-worker.ts']) {
    assert.deepEqual(reach.testsReaching([file]), { unit: [], perf: ['src/views/home/model/rank.perf.test.ts'] });
  }
});

test('a file is reached by the tests that read it from the disk: named by the test, by its helper, or by a folder', () => {
  const all = ['src/styles/named.test.ts', 'src/styles/parts.test.ts'];
  assert.deepEqual(reach.testsReaching(['styles/named.css']), { unit: ['src/styles/named.test.ts'], perf: [] }, 'a test that reads no file only holds the name as data');
  assert.deepEqual(reach.testsReaching(['styles/parts/cjk.css']).unit, all, 'the helper names the folder, so everything using it counts');
  assert.deepEqual(reach.testsReaching(['src/styles/beside.json']).unit, ['src/styles/named.test.ts'], 'a name relative to the test');
  assert.deepEqual(reach.testsReaching(['styles/comment.css']).unit, []);
  assert.deepEqual(reach.testsReaching(['docs/guide/start.md']).unit, ['src/styles/chapters.test.ts'], 'a Vite glob import');
  assert.deepEqual(reach.testsReaching(['src/other.ts']).unit, [], 'a bare climb names no folder');
  assert.deepEqual(reach.unseenSources(['styles/parts/cjk.css', 'styles/named.css']), ['src/styles/named.test.ts', 'src/styles/time.perf.test.ts', 'tests/helpers/read-styles.ts']);
});

test('the nearest tests of a file import it, directly or through index files alone, or name it to read it', () => {
  assert.deepEqual(reach.nearestTests(['src/views/home/ui/Home.tsx']), ['src/views/home/ui/Home.test.tsx'], 'through the index file');
  assert.deepEqual(reach.nearestTests(['src/shared/lib/format.ts']), ['src/shared/lib/format.test.ts']);
  assert.deepEqual(reach.nearestTests(['styles/named.css']), ['src/styles/named.test.ts'], 'a performance test is no unit test');
  assert.deepEqual(reach.nearestTests(['src/graph/removed-runtime.ts']), ['src/graph/runtime-forms.test.ts'], 'a deleted file a test still imports');
});

test('a test stands as many imports away as the shortest way takes, an index file adding none', () => {
  write('src/far/one.ts');
  write('src/far/index.ts', "export * from './one';\n");
  write('src/far/two.ts', "import './index';\n");
  write('src/far/two.test.ts', "import './two';\n");
  write('src/far/index.test.ts', "import './index';\n");
  write('src/far/long.ts', "import './two';\n");
  write('src/far/long.test.ts', "import './long';\nimport './index';\n");
  const far = createTestReach(repo);
  assert.deepEqual(Object.fromEntries(far.testSteps(['src/far/one.ts'])), { 'src/far/index.test.ts': 1, 'src/far/long.test.ts': 1, 'src/far/two.test.ts': 2 });
  assert.deepEqual(Object.fromEntries(far.testSteps([], ['src/far/two.ts'])), { 'src/far/two.test.ts': 2, 'src/far/long.test.ts': 3 }, 'a source stands one step away');
  assert.deepEqual([...far.testSteps(['src/far/one.ts', 'styles/named.css'], far.unseenSources(['styles/named.css'])).keys()].sort(), far.testsReaching(['src/far/one.ts', 'styles/named.css']).unit, 'it meets every test the change reaches');
});

test('a file no test imports has the tests of the first importers that have any, and no further ones', () => {
  assert.deepEqual(reach.nearestTests(['cli/src/engine/helpers.mjs']), ['src/shared/lib/format.test.ts'], 'three modules below its test');
  write('src/steps/deep.ts');
  write('src/steps/middle.ts', "import './deep';\n");
  write('src/steps/middle.test.ts', "import './middle';\n");
  write('src/steps/top.ts', "import './middle';\n");
  write('src/steps/top.test.ts', "import './top';\n");
  const steps = createTestReach(repo);
  assert.deepEqual(steps.nearestTests(['src/steps/deep.ts']), ['src/steps/middle.test.ts']);
  assert.deepEqual(steps.testsReaching(['src/steps/deep.ts']).unit, ['src/steps/middle.test.ts', 'src/steps/top.test.ts']);
});

test('a path missing on disk reaches the tests whose imports would resolve to it', () => {
  assert.deepEqual(reach.testsReaching(['src/views/home/ui/removed.tsx']).unit, ['src/views/home/ui/Home.test.tsx']);
  for (const file of ['messages/ja.json', 'messages/ja/library.json']) assert.deepEqual(reach.testsReaching([file]).unit, ['src/views/home/ui/Home.test.tsx'], file);
  assert.deepEqual(reach.testsReaching(['src/views/home/ui/never-imported.ts']), { unit: [], perf: [] });
});

test('a changed test reaches itself', () => {
  assert.deepEqual(reach.testsReaching(['src/graph/type-forms.test.ts']).unit, ['src/graph/type-forms.test.ts']);
  assert.deepEqual(reach.testsReaching(['src/graph/model.perf.test.ts']).perf, ['src/graph/model.perf.test.ts']);
});

test('type-only import and export chains are no dependency at run time', () => {
  for (const changed of ['src/graph/view.ts', 'src/graph/loop.ts', 'src/graph/removed-type.ts']) {
    const selected = reach.testsReaching([changed]);
    assert.deepEqual(selected.perf, [], changed);
    assert.ok(!selected.unit.includes('src/graph/type-forms.test.ts'), changed);
  }
  assert.deepEqual(reach.testsReaching(['src/graph/model.ts']).perf, ['src/graph/model.perf.test.ts']);
});

test('mixed imports, a runtime binding named type, side effects and dynamic imports remain runtime dependencies', () => {
  for (const changed of ['src/graph/model.ts', 'src/graph/view.ts', 'src/graph/side-effect.ts', 'src/graph/removed-runtime.ts']) {
    assert.ok(reach.testsReaching([changed]).unit.includes('src/graph/runtime-forms.test.ts'), changed);
  }
});

test('quoted and template code examples cannot masquerade as type-only declarations', () => {
  assert.ok(reach.testsReaching(['src/graph/quoted-code.ts']).unit.includes('src/graph/runtime-forms.test.ts'));
  assert.ok(reach.testsReaching(['src/graph/view.ts']).unit.includes('src/graph/template-data.test.ts'));
  for (const changed of ['src/graph/view.ts', 'src/graph/later.ts']) {
    assert.ok(reach.testsReaching([changed]).unit.includes('src/graph/unsupported.test.ts'), changed);
  }
});

test('a dynamic import of a template literal reaches every file its fixed prefix and suffix bound', () => {
  for (const changed of ['messages/en/metadata.json', 'messages/ko/metadata.json', 'src/pages/locales/en-strings.ts', 'src/pages/shared.ts']) {
    assert.deepEqual(reach.testsReaching([changed]), { unit: ['src/pages/meta.test.ts'], perf: [] }, changed);
  }
  assert.deepEqual(reach.testsReaching(['messages/fr/metadata.json']).unit, ['src/pages/meta.test.ts'], 'a locale missing on disk');
  for (const unrelated of ['messages/en/other.json', 'src/pages/table-en.json']) {
    assert.deepEqual(reach.testsReaching([unrelated]).unit, [], unrelated);
  }
});

test('an edited message part reaches the tests that hold its catalogue and reach a reader of its namespace', () => {
  const part = 'messages/de/nav.json';
  const holds = ['src/words/Agents.test.tsx', 'src/words/Nav.test.tsx', 'src/words/Title.test.tsx'];
  assert.deepEqual(reach.testsReaching([part]).unit, holds, 'nothing known of the change: every test holding the catalogue');
  assert.deepEqual(reach.unseenSources([part]), ['messages/de.json']);

  const edited = reach.forChange({ editedParts: [part] });
  const readers = ['src/words/Nav.test.tsx', 'src/words/Title.test.tsx', 'src/words/disk.test.ts'];
  assert.deepEqual(edited.testsReaching([part]).unit, readers);
  assert.deepEqual(edited.unseenSources([part]), readers, 'the run is handed the very tests the plan counts');
  assert.deepEqual(edited.testsReaching(['messages/de/agents.json']).unit, holds, 'another part of the change, of which nothing is known');

  const own = 'src/features/lists/messages/de/agents.json';
  assert.deepEqual(reach.testsReaching([own]).unit, holds, 'a part in the folder of its feature is composed too');
  assert.deepEqual(reach.forChange({ editedParts: [own] }).testsReaching([own]).unit, ['src/words/Agents.test.tsx', 'src/words/Title.test.tsx', 'src/words/disk.test.ts']);
});

test('a shared file that leaves the site-data program as it was starts none of its tests', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const real = createTestReach(root);
  for (const file of ['src-tauri/Cargo.toml', 'src-tauri/Cargo.lock']) {
    const all = real.testsReaching([file]).unit;
    const same = real.forChange({ sameProgram: [file] });
    // A few tests read the Rust folder themselves, whatever the program is.
    const left = same.testsReaching([file]).unit;
    assert.ok(left.length < 10 && all.length > 100, `${file}: ${all.length} tests for another program, ${left.length} for the same`);
    assert.ok(!same.unseenSources([file]).some((each) => each.startsWith('scripts/')), file);
    assert.ok(same.nearestTests([file]).every((each) => left.includes(each)), `${file}: the run on this computer`);
    const withSource = same.testsReaching([file, 'src-tauri/crates/site-data/src/main.rs']).unit;
    assert.ok(all.every((each) => withSource.includes(each) || left.includes(each)), 'a source of the program beside it starts them all');
  }
});

test('only a test whose imports reach child_process can start a program', () => {
  write('src/asks/program.ts', "import { spawnSync } from 'node:child_process';\nimport '../graph/view';\n");
  write('src/asks/through-helper.test.ts', "import { ask } from '@/src/asks/program';\n");
  write('src/asks/names-it.test.ts', "const where = 'src/asks/program.ts';\n");
  const quiet = ['src/asks/names-it.test.ts', 'src/graph/model.perf.test.ts', 'src/graph/removed.test.ts'];
  assert.equal(canStartProgram(quiet, repo), false);
  assert.equal(canStartProgram([...quiet, 'src/asks/through-helper.test.ts'], repo), true);

  const chose = (files) => ({ vitest: { state: { getPaths: () => files.map((file) => path.join(repo, file)) } } });
  assert.equal(chosenTestsCanStartProgram(chose(quiet), repo), false);
  assert.equal(chosenTestsCanStartProgram(chose(['src/asks/through-helper.test.ts']), repo), true);
  assert.equal(chosenTestsCanStartProgram(chose([]), repo), true, 'no names: any test may be chosen');
});

test('the real helpers that ask the two built programs are seen', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  for (const file of ['tests/helpers/library-through-rust.ts', 'tests/contract/server-session/call-server-tool.ts']) {
    assert.equal(canStartProgram([file], root), true, file);
  }
});
