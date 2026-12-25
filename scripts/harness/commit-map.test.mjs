/** The commit step `.githooks/commit-msg-map.mjs`, run by Git itself on real commits in a small repository. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';

import { tempFolder } from '../lib/temp-folder.mjs';
import '../lib/test-git/own-git-config.mjs';
import { OFF_FILE, looksIn, namedIn, stagedEntries, stepAfter, wordsChangedIn } from '../lib/vault/map-looks.mjs';

/** Only the hook under test: `pre-commit` beside it builds this repository's documents. */
const HOOKS = tempFolder('commit-map-hooks-');
writeFileSync(join(HOOKS, 'commit-msg'), `#!/bin/sh\nexec sh "${resolve('.githooks/commit-msg')}" "$1"\n`, { mode: 0o755 });
const STEP = resolve('.githooks/commit-msg-map.mjs');
const REPORT = resolve('scripts/vault/map-looks.mjs');
const ENTRY = 'docs/ontology/capabilities/login.md';
const SENTENCE = 'A wrong password is answered after one second.';
const folders = [];
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

function repository() {
  const root = mkdtempSync(join(tmpdir(), 'commit-map-'));
  folders.push(root);
  const at = (cwd) => (...args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_EDITOR: 'true' } });
  const git = at(root);
  git('init', '-q', '-b', 'main');
  write(root, 'src/login.ts', 'one\n');
  write(root, 'src/other.ts', 'one\n');
  write(root, ENTRY, `---\nslug: capabilities/login\nkind: capability\npath: src/login.ts\nrelates: []\n---\n\n${SENTENCE}\n`);
  git('add', '.');
  git('commit', '-qm', 'chore: start');
  git('config', 'core.hooksPath', HOOKS);
  const change = (path = 'src/login.ts') => {
    appendFileSync(join(root, path), 'more\n');
    git('add', path);
  };
  const commit = (message, ...args) => git('commit', '-m', message, ...args);
  return { root, git, at, change, commit };
}

const landed = (result) => assert.equal(result.status, 0, result.stderr);
const stopped = (result, text) => {
  assert.equal(result.status, 1, 'the commit went in');
  assert.match(result.stderr, text);
};
const STILL_TRUE = 'fix: more\n\nstill true: capabilities/login';

describe('a commit that changes code the map describes', () => {
  it('stops, and says which entry to read and each way on', () => {
    const { change, commit } = repository();
    change();
    const result = commit('fix: more');
    stopped(result, /docs\/ontology\/capabilities\/login\.md/);
    for (const part of [/src\/login\.ts/, /still true: capabilities\/login/, /git add/, /not read: <slug>/, /-F "/]) assert.match(result.stderr, part);
  });

  it('goes in with the entry corrected, named as still true, or named as not read', () => {
    const { root, git, change, commit } = repository();
    change();
    appendFileSync(join(root, ENTRY), 'More.\n');
    stopped(commit('fix: corrected but not staged'), /still true/);
    git('add', ENTRY);
    landed(commit('fix: more'));
    change();
    landed(commit(STILL_TRUE));
    change();
    landed(commit('fix: more\n\nnot read: capabilities/login'));
  });

  it('is not satisfied by another entry, or by the words inside a sentence', () => {
    const { change, commit } = repository();
    change();
    stopped(commit('fix: more\n\nstill true: capabilities/logout'), /capabilities\/login/);
    stopped(commit('fix: more\n\nIt is still true: capabilities/login'), /capabilities\/login/);
  });

  it('is not satisfied by an entry touched without a sentence', () => {
    const { root, git, change, commit } = repository();
    const text = readFileSync(join(root, ENTRY), 'utf8');
    change();
    for (const touched of [`${text}\n\n`, text.replace('relates: []', 'relates: [elements/other]')]) {
      write(root, ENTRY, touched);
      git('add', ENTRY);
      stopped(commit('fix: more'), /still true: capabilities\/login/);
    }
  });

  it('goes in when the same command runs again, with -a, --amend or file names', () => {
    const { root, git, change, commit } = repository();
    const correct = () => {
      appendFileSync(join(root, ENTRY), 'More.\n');
      git('add', ENTRY);
    };
    const holds = (...files) => assert.deepEqual(git('show', '--name-only', '--format=').stdout.trim().split('\n'), files);
    appendFileSync(join(root, 'src/login.ts'), 'more\n');
    stopped(commit('fix: more', '-a'), /with its -a, --amend or file names/);
    correct();
    landed(commit('fix: more', '-a'));
    holds(ENTRY, 'src/login.ts');

    change('src/other.ts');
    landed(commit('fix: other'));
    change();
    stopped(commit('fix: other', '--amend'), /-F "/);
    landed(commit(STILL_TRUE, '--amend'));
    holds('src/login.ts', 'src/other.ts');

    change();
    change('src/other.ts');
    stopped(commit('fix: more', '--', 'src/login.ts'), /-F "/);
    correct();
    landed(commit('fix: more', '--', 'src/login.ts', ENTRY));
    holds(ENTRY, 'src/login.ts');
  });

  it('is still asked under Git settings of the person\'s own', () => {
    for (const setting of ['grep.lineNumber=true', 'color.ui=always', 'grep.patternType=fixed', 'diff.noprefix=true']) {
      const { git, change } = repository();
      change();
      stopped(git('-c', setting, 'commit', '-m', 'fix: more'), /still true: capabilities\/login/);
    }
  });

  it('goes on from the kept message, with the line added', () => {
    const { root, git, change, commit } = repository();
    change();
    const { stderr } = commit('fix: a long message worth keeping');
    const kept = resolve(root, /-F "([^"]+)"/.exec(stderr)[1]);
    appendFileSync(kept, '\nstill true: capabilities/login\n');
    landed(git('commit', '-F', kept));
    assert.match(git('log', '-1', '--format=%s').stdout, /a long message worth keeping/);
  });

  it('is asked about a cited file that is removed or moved, and told what becomes of the entry', () => {
    const { git, commit } = repository();
    git('mv', 'src/login.ts', 'src/sign-in.ts');
    stopped(commit('refactor: move'), /gone from there/);
  });

  it('is asked for a file under a folder the entry cites, and for part of the changes', () => {
    const { root, git, change, commit } = repository();
    write(root, 'docs/ontology/elements/kit.md', '---\nslug: elements/kit\nkind: element\npath: "src/kit/"\n---\n\nText.\n');
    write(root, 'src/kit/a.ts', 'one\n');
    git('add', '.');
    landed(commit('feat: kit'));
    change('src/kit/a.ts');
    stopped(commit('fix: more'), /elements\/kit/);
    change('src/other.ts');
    landed(commit('fix: other', '--', 'src/other.ts'));
    stopped(commit('fix: more', '--', 'src/kit/a.ts'), /elements\/kit/);
  });
});

describe('a commit the step leaves alone', () => {
  it('changes nothing the map describes, or only the map', () => {
    const { root, git, change, commit } = repository();
    change('src/other.ts');
    const result = commit('fix: other');
    landed(result);
    assert.doesNotMatch(result.stderr, /map|look/);
    appendFileSync(join(root, ENTRY), 'More.\n');
    git('add', ENTRY);
    landed(commit('docs: correct the entry'));
  });

  it('is a merge, clean or with a conflict in the cited file', () => {
    for (const both of [false, true]) {
      const { root, git, change, commit } = repository();
      git('switch', '-qc', 'side');
      change();
      landed(commit(STILL_TRUE));
      git('switch', '-q', 'main');
      if (both) write(root, 'src/login.ts', 'other\n');
      else write(root, 'src/other.ts', 'other\n');
      git('add', '.');
      landed(commit(STILL_TRUE));
      const merged = git('merge', '--no-ff', 'side', '-m', 'chore: side');
      assert.equal(merged.status, both ? 1 : 0, merged.stderr);
      if (!both) {
        assert.equal(git('rev-list', '--count', '--merges', 'HEAD').stdout.trim(), '1');
        continue;
      }
      write(root, 'src/login.ts', 'both\n');
      git('add', '.');
      landed(git('commit', '-m', 'chore: take both sides'));
    }
  });

  it('is written by Git: a revert, a fixup, a rebase that keeps the message, an amended message', () => {
    const { git, change, commit } = repository();
    change();
    landed(commit(STILL_TRUE));
    landed(git('revert', '--no-edit', 'HEAD'));
    change();
    stopped(commit('Revert to the older login'), /still true/);
    landed(git('commit', '--fixup', 'HEAD~1'));
    landed(git('commit', '--amend', '-m', 'fix: another message'));
    git('switch', '-qc', 'side', 'HEAD~2');
    change('src/other.ts');
    landed(commit('fix: other'));
    landed(git('rebase', 'main'));
  });

  it('meets a fault of the step itself, which it says in one line', () => {
    const { root, change } = repository();
    change();
    const message = join(root, 'message');
    writeFileSync(message, 'fix: more\n');
    const run = (cwd) => spawnSync(process.execPath, [STEP, message], { cwd, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
    assert.equal(run(root).status, 1);
    const elsewhere = run(tmpdir());
    assert.equal(elsewhere.status, 0);
    assert.match(elsewhere.stderr, /^\[commit-msg\] the look at the map failed and holds nothing back: .+\n$/);
  });
});

describe('several worktrees', () => {
  it('are asked each for their own change, at the same time', () => {
    const { root, git, at } = repository();
    const trees = ['one', 'two', 'three'].map((name) => {
      const folder = join(root, `../${name}-${root.split('-').at(-1)}`);
      folders.push(folder);
      git('worktree', 'add', '-q', '-b', name, folder);
      return folder;
    });
    trees.forEach((folder, index) => {
      const file = index === 2 ? 'src/other.ts' : 'src/login.ts';
      appendFileSync(join(folder, file), 'more\n');
      at(folder)('add', '.');
    });
    const script = trees.map((folder, index) => `(cd "${folder}" && git commit -qm "fix: more${index === 1 ? '\n\nstill true: capabilities/login' : ''}" 2>/dev/null; echo ${index}=$?) &`).join('\n');
    const out = execFileSync('sh', ['-c', `${script}\nwait`], { encoding: 'utf8' });
    assert.deepEqual(out.trim().split('\n').sort(), ['0=1', '1=0', '2=0']);
  });
});

describe('the step itself, when it brings nothing', () => {
  let commits = 0;
  const look = (how, wrong = false) => ({ id: `${commits += 1}`, how, wrong });
  const times = (count, how) => Array.from({ length: count }, () => look(how));

  it('asks for a sentence after 20 looks that corrected nothing, or two that were wrong', () => {
    assert.equal(stepAfter(times(19, 'still true')), 'ask');
    assert.equal(stepAfter(times(20, 'still true')), 'quote');
    assert.equal(stepAfter([...times(19, 'still true'), look('corrected')]), 'ask');
    assert.equal(stepAfter([look('corrected'), look('still true', true)]), 'ask');
    assert.equal(stepAfter([look('corrected'), look('still true', true), look('still true', true)]), 'quote');
  });

  it('counts a commit once, however many entries it met', () => {
    const formatter = (how) => times(20, how).map((one) => ({ ...one, id: how }));
    assert.equal(stepAfter([...formatter('still true'), ...formatter('quoted')]), 'ask');
    assert.equal(stepAfter([...times(19, 'quoted'), ...['quoted', 'corrected'].map((how) => ({ ...look(how), id: 'both' }))]), 'ask');
  });

  it('counts no entry that was not read, which says nothing of reading', () => {
    assert.equal(stepAfter(times(40, 'not read')), 'ask');
    assert.equal(stepAfter([...times(20, 'still true'), ...times(20, 'not read')]), 'quote');
  });

  it('turns itself off after 20 more, and not when one of them corrected an entry', () => {
    assert.equal(stepAfter([...times(20, 'still true'), ...times(19, 'quoted')]), 'quote');
    assert.equal(stepAfter([...times(20, 'still true'), ...times(20, 'quoted')]), 'off');
    assert.equal(stepAfter([...times(19, 'quoted'), look('corrected')]), 'ask');
  });

  it('reads all of it from the commits alone', () => {
    const { root, git, change, commit } = repository();
    const report = () => execFileSync(process.execPath, [REPORT], { cwd: root, encoding: 'utf8' });
    const next = (message) => {
      change();
      return commit(message);
    };
    const twenty = (message) => {
      for (let count = 0; count < 20; count += 1) {
        change();
        landed(git('-c', 'core.hooksPath=/dev/null', 'commit', '-m', message));
      }
    };
    twenty(STILL_TRUE);
    assert.match(report(), /still true +20,[^]*asks for the sentence/);

    stopped(next(STILL_TRUE), /word for word/);
    stopped(commit(`${STILL_TRUE} "A sentence that is nowhere in the entry."`), /word for word/);
    stopped(commit(`${STILL_TRUE} "after one second"`), /word for word/);
    const quoted = `${STILL_TRUE} "${SENTENCE.replace(' is ', '\nis ')}"`;
    landed(commit(quoted));
    twenty(quoted);

    stopped(next(quoted), /turns itself off[^]*login\.md[^]*Tell the owner/);
    landed(commit('fix: more\n\nnot read: capabilities/login'));
    change();
    write(root, OFF_FILE, '');
    git('add', OFF_FILE);
    landed(commit('fix: more'));
    landed(next('fix: nobody is asked now'));
    assert.match(report(), /the step now +is off/);
    git('rm', '-q', OFF_FILE);
    landed(commit('chore: turn the step on'));
    stopped(next('fix: the step is on again'), /still true: capabilities\/login\n/);
    landed(commit(STILL_TRUE));
  });

  it('takes no sentence from the fields of the entry, whatever the step asks for', () => {
    const { change, commit } = repository();
    change();
    stopped(commit(`${STILL_TRUE} "slug: capabilities/login kind: capability"`), /still true/);
  });

  it('is on in this repository', () => assert.equal(existsSync(OFF_FILE), false));
});

describe('what Git remembers of the looks', () => {
  const entries = [{ slug: 'a', file: 'map/a.md', frontmatter: { kind: 'element', path: 'a.ts' } }];
  const code = (message = '') => ({ id: message, message, files: ['a.ts'], corrected: new Set(), reworded: new Set() });
  const entry = (reworded = true) => ({ id: 'entry', message: '', files: ['map/a.md'], corrected: new Set(['map/a.md']), reworded: new Set(reworded ? ['map/a.md'] : []) });

  it('calls a look wrong when the entry is reworded later with its file unchanged', () => {
    const wrong = (...commits) => looksIn(commits, entries).looks.map((look) => look.wrong);
    assert.deepEqual(wrong(code('still true: a'), entry()), [true]);
    assert.deepEqual(wrong(code('still true: a'), entry(false)), [false], 'a sentence was only added');
    assert.deepEqual(wrong(code('still true: a'), code(), entry()), [false], 'the file changed in between');
    assert.deepEqual(wrong(code('not read: a'), entry()), [false]);
    assert.deepEqual(wrong(code('still true: a'), { ...entry(), files: ['map/a.md', 'b.ts'] }), [false], 'other code changed with it');
  });

  it('lists an entry as behind until somebody looks', () => {
    const behind = (...commits) => looksIn(commits, entries).behind.get('a')?.commits;
    assert.equal(behind(code(), code('not read: a')), 2);
    assert.equal(behind(code(), code('still true: a')), undefined);
    assert.equal(behind(code(), entry(false)), undefined);
  });

  it('reads the line as people write it, and as a squash merge indents it', () => {
    const slugs = (message) => [...namedIn(message).keys()];
    assert.deepEqual(slugs('Squashed\n\n    still true: a/b\n    not read: c/d'), ['a/b', 'c/d']);
    assert.deepEqual(slugs('Still true: a/b.\n- still true: `c/d`'), ['a/b', 'c/d']);
    assert.equal(namedIn('still true: a/b\n"One sentence of it."').get('a/b').sentence, 'One sentence of it.');
    assert.deepEqual(slugs('the note is still true: a/b'), []);
  });

  it('tells a sentence from a field, a link and an empty line', () => {
    const diff = (...lines) => ['--- a/map/a.md', '+++ b/map/a.md', '@@ -1 +1 @@', ...lines].join('\n');
    const seen = (...lines) => Object.values(wordsChangedIn(diff(...lines))).map((files) => files.size);
    assert.deepEqual(seen('-Old words.', '+New words.'), [1, 1]);
    assert.deepEqual(seen('+New words.'), [1, 0]);
    assert.deepEqual(seen('-path: a.ts', '+path: b.ts'), [1, 0]);
    assert.deepEqual(seen('-relates: []', '+relates: [b]', '+'), [0, 0]);
  });

  it('is not misled by a control byte in a message, or by an entry that cites a file outside', () => {
    const { root, git, change, commit } = repository();
    change();
    landed(commit(`${STILL_TRUE}\n\n\u0001\u0002${ENTRY}`));
    write(root, 'docs/ontology/elements/away.md', '---\nslug: elements/away\nkind: element\npath: ../../x\n---\n\nText.\n');
    git('add', '.');
    landed(commit('docs: more'));
    change();
    stopped(commit('fix: more'), /capabilities\/login/);
    assert.match(execFileSync(process.execPath, [REPORT], { cwd: root, encoding: 'utf8' }), /corrected with the code +1\n +still true +1,/);
  });

  it('leaves out the first commit of a shallow clone, which Git shows as adding everything', () => {
    const { root, git, change, commit } = repository();
    change();
    landed(commit(STILL_TRUE));
    const clone = `${root}-shallow`;
    folders.push(clone);
    landed(git('clone', '-q', '--depth', '1', `file://${root}`, clone));
    assert.match(execFileSync(process.execPath, [REPORT], { cwd: clone, encoding: 'utf8' }), /^\[map\] 0 looks at 1 entries/);
  });

  it('finds the entries of this repository, so the step does not watch over nothing', () => {
    const found = stagedEntries();
    assert.ok(found.length > 50, `${found.length} entries`);
    assert.deepEqual(found.filter(({ slug, frontmatter }) => !/^[a-z0-9/._-]+$/.test(slug) || !existsSync(frontmatter.path)), [], 'an entry nobody can name in a message, or whose file is not there');
  });
});
