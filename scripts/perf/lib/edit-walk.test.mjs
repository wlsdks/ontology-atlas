import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { EDIT_KINDS, editOf, editTable, figuresOf, parseEditArgs, summarizeSamples } from './edit-walk.mjs';

const capability = (name) =>
  `---\nuid: 1\nkind: capability\ntitle: ${name}\ndisplay_en: ${name}\ndomain: domains/one\ndepends_on: [capabilities/a]\n---\n\n# ${name}\n`;
const FOLDER = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((name) => [`capabilities/${name}.md`, capability(name)]));

const sample = (over) => ({
  calls: {}, bytes: {}, gitPaths: 0, built: 0, drawn: 0, longTaskMs: 0, longestTaskMs: 0, longestGapMs: 0, settledMs: 0, ...over,
});

describe('parseEditArgs', () => {
  it('measures every edit at 2,000 files when nothing is named', () => {
    assert.deepEqual(parseEditArgs(['--']), { files: [2000], edits: EDIT_KINDS, runs: 9, shape: 'all', before: null, out: null, trace: false, all: false });
  });

  it('keeps every size and edit that is named, in order', () => {
    const { files, edits, before } = parseEditArgs(['--files=2000', '--files=20000', '--edit=link', '--edit=body', '--before=old']);
    assert.deepEqual({ files, edits, before }, { files: [2000, 20000], edits: ['link', 'body'], before: 'old' });
  });

  it('refuses an unknown edit, an unknown flag and a size that is no whole number', () => {
    for (const argument of ['--edit=rename', '--headed', '--files=0', '--files=2k', '--runs=']) {
      assert.throws(() => parseEditArgs([argument]), /usage|whole number/);
    }
  });
});

describe('editOf', () => {
  const linesChanged = (before, after) => {
    const left = before.split('\n');
    const right = new Set(after.split('\n'));
    return left.filter((line) => !right.has(line));
  };

  it('changes only the line its kind names', () => {
    const changed = (kind) => {
      const { path, text } = editOf(FOLDER, kind, 1);
      return linesChanged(FOLDER[path], text).map((line) => line.split(':')[0]);
    };
    assert.deepEqual(changed('body'), []);
    assert.deepEqual(changed('title'), ['title', 'display_en']);
    assert.deepEqual(changed('link'), ['depends_on']);
  });

  it('never points a concept at itself', () => {
    for (let run = 0; run < 30; run += 1) {
      const { path, text } = editOf(FOLDER, 'link', run);
      assert.ok(!text.includes(`depends_on: [${path.replace('.md', '')}]`), `run ${run} links ${path} to itself`);
    }
  });

  it('removes with `delete` the file `add` wrote for the same run', () => {
    const added = editOf(FOLDER, 'add', 3);
    assert.equal(added.path in FOLDER, false);
    assert.deepEqual(editOf(FOLDER, 'delete', 3), { path: added.path, text: null });
  });

  it('refuses a folder with nothing to edit', () => {
    assert.throws(() => editOf({ 'notes/one.md': '# One' }, 'body', 1), /no two capabilities/);
  });
});

describe('figuresOf', () => {
  it('counts one history walk per old call, and one per 512 paths of the new command', () => {
    const walks = (over) => figuresOf(sample(over))['history walks asked for'];
    assert.equal(walks({ calls: { git_paths_last_change: 11 }, gitPaths: 5100 }), 11);
    assert.equal(walks({ calls: { git_dates_since: 1 }, gitPaths: 0 }), 0);
    assert.equal(walks({ calls: { git_dates_since: 1 }, gitPaths: 513 }), 2);
  });

  it('adds up every Git command and no other', () => {
    const figures = figuresOf(sample({ calls: { git_diff: 2, git_status: 1, read_vault_text_files: 1 } }));
    assert.equal(figures['git_* calls'], 3);
    assert.equal(figures['all native calls'], 4);
  });
});

describe('editTable', () => {
  const measured = (build, files, built) => ({ build, files, edit: 'link', figures: summarizeSamples(built.map((count) => sample({ built: count }))) });

  it('puts before beside after, with the spread only where runs differ', () => {
    const table = editTable([measured('before', 2000, [1, 1, 1]), measured('after', 2000, [0, 0, 2])]);
    assert.match(table, /^\| Edit \| Per save \| before, 2,000 files \| after, 2,000 files \|$/m);
    assert.match(table, /^\| link \| map builds started \| 1 \| 0 \(0-2\) \|$/m);
  });

  it('marks an edit one build was not measured on', () => {
    const table = editTable([measured('before', 2000, [1]), { ...measured('after', 2000, [3]), edit: 'body' }]);
    assert.match(table, /^\| link \| map builds started \| 1 \| - \|$/m);
    assert.match(table, /^\| body \| map builds started \| - \| 3 \|$/m);
  });
});
