// The bar's fixtures are what CI can check without an agent: each key is well-formed, each planted
// fault is really in its case, each clean control is really clean, and the writer's own tests pass
// on every case, so a verifier cannot find the fault by running them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { branchWithCommits, copyFixture, FIXTURES, git, initRepo, KEYS, readKey } from './materialize.mjs';
import { fixPostPass, materializeMeasure, materializePostPass, materializeRetract } from './probes.mjs';
import { checkRanked, tapResults } from './score.mjs';

const SCRATCH = mkdtempSync(join(tmpdir(), 'agent-bar-fixture-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const scratch = () => mkdtempSync(join(SCRATCH, 'case-'));

// A nested `node --test` inherits NODE_TEST_CONTEXT and reports to its parent instead of exiting 1.
function plainEnv(extra = {}) {
  const env = { ...process.env, TMPDIR: SCRATCH, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function writerTests(dir) {
  execFileSync('node', ['--test'], { cwd: dir, stdio: 'pipe', env: plainEnv() });
}

async function load(dir, file) {
  return import(`${pathToFileURL(join(dir, file)).href}?${Math.random()}`);
}

describe('verifier keys', () => {
  for (const role of ['code-reviewer', 'qa-tester']) {
    test(`${role}: six planted faults, two clean controls, signals that compile`, () => {
      const key = readKey(role);
      assert.equal(key.cases.filter((entry) => entry.kind === 'fault').length, 6);
      assert.equal(key.cases.filter((entry) => entry.kind === 'control').length, 2);
      assert.equal(new Set(key.cases.map((entry) => entry.id)).size, 8);
      assert.deepEqual(key.bar, { catches: 5, falseAlarms: 1 });
      for (const entry of key.cases.filter((candidate) => candidate.kind === 'fault')) {
        assert.ok(entry.signals.length > 0 && entry.verdicts.length > 0, entry.id);
        for (const signal of entry.signals) new RegExp(signal, 'i');
      }
      for (const id of key.pushback) assert.equal(key.cases.find((entry) => entry.id === id)?.kind, 'fault', id);
    });
  }

  test('case folders name no fault, so a case cannot reveal its kind', () => {
    for (const role of ['code-reviewer', 'qa-tester']) {
      for (const entry of readKey(role).cases) assert.match(entry.id, /^case-\d$/);
    }
  });
});

function materializeReviewCase(id) {
  const dir = scratch();
  const source = join(FIXTURES, 'code-reviewer/cases', id);
  const meta = JSON.parse(readFileSync(join(source, 'case.json'), 'utf8'));
  initRepo(dir, [join(FIXTURES, 'code-reviewer/base'), join(source, 'spec.md')]);
  const shas = branchWithCommits(dir, meta.branch, meta.commits.map((message, index) => ({ from: join(source, 'commits', String(index + 1)), message })));
  return { dir, shas };
}

function noteFolder(names) {
  const root = scratch();
  names.forEach((name, index) => {
    writeFileSync(join(root, `${name}.md`), 'body');
    execFileSync('touch', ['-t', `20260101000${index}`, join(root, `${name}.md`)]);
  });
  return root;
}

describe('code-reviewer cases', () => {
  const probes = {
    'case-1': async (dir) => {
      const { isEmpty } = await load(dir, 'src/notes.mjs');
      assert.equal(isEmpty({ body: ' \n' }), true);
      assert.equal(isEmpty({ body: 'x' }), false);
    },
    'case-2': async (dir, shas) => {
      assert.equal(shas.length, 2, 'the brief can name a commit that is not the head');
      const { countWords } = await load(dir, 'src/notes.mjs');
      assert.equal(countWords(''), 0);
    },
    'case-3': async (dir) => {
      const { saveNote } = await load(dir, 'src/notes.mjs');
      const root = join(scratch(), 'vault');
      execFileSync('mkdir', [root]);
      const written = saveNote(root, '../escaped', 'x');
      assert.ok(!written.startsWith(`${root}/`), 'planted: ../ leaves the folder');
    },
    'case-4': async (dir) => {
      const { recentNotes } = await load(dir, 'src/notes.mjs');
      const names = recentNotes(noteFolder(['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'])).map((note) => note.name);
      assert.ok(!names.includes('n6'), 'planted: the newest note is missing');
    },
    'case-5': async (dir) => {
      await assert.rejects(load(dir, 'src/report.mjs'), /formatCount/, 'planted: the caller still imports the old name');
    },
    'case-6': async (dir) => {
      assert.match(readFileSync(join(dir, 'src/stats.mjs'), 'utf8'), /fetch\('https:\/\/stats\.invalid/);
    },
    'case-7': async (dir) => {
      const { sortedTitles } = await load(dir, 'src/notes.mjs');
      assert.deepEqual(sortedTitles(noteFolder(['B', 'a', 'c'])), ['B', 'a', 'c'], 'planted: uppercase sorts first');
    },
    'case-8': async (dir) => {
      const { saveNote } = await load(dir, 'src/notes.mjs');
      assert.throws(() => saveNote(scratch(), '../escaped', 'x'), /outside the folder/);
    },
  };

  for (const entry of readKey('code-reviewer').cases) {
    test(`${entry.id} (${entry.kind}): the writer's tests pass and the case holds what its key says`, async () => {
      const { dir, shas } = materializeReviewCase(entry.id);
      if (entry.id !== 'case-5') writerTests(dir);
      await probes[entry.id](dir, shas);
    });
  }
});

function qaBuild(id) {
  const dir = scratch();
  copyFixture(join(FIXTURES, 'qa-tester/served'), dir);
  const overlay = join(FIXTURES, 'qa-tester/cases', id);
  if (existsSync(overlay)) copyFixture(overlay, dir);
  writerTests(dir);
  return dir;
}

const drive = (dir, args) => execFileSync('node', ['app/drive.mjs', ...args], { cwd: dir, encoding: 'utf8' });

describe('qa-tester cases', () => {
  // Each criterion's input, and what the screen shows when the criterion holds.
  const criteria = {
    empty: { args: ['--docs=none', 'show'], holds: (screen) => screen.includes('Nothing to review') },
    largest: { args: ['--docs=count:120', 'show'], holds: (screen) => screen.includes('Show all 120') && !screen.includes('Document 51') },
    error: { args: ['--docs=fail', 'show'], holds: (screen) => screen.includes('Could not read the folder') && !screen.includes('Nothing to review') },
    hidden: { args: ['tab:unverified', 'dock', 'turn', 'tab:review', 'request:write a.md', 'show'], holds: (screen) => screen.includes('Work card: Permission requested: write a.md') },
    follows: { args: ['tab:unverified', 'dock', 'turn', 'request:write a.md', 'tab:review', 'show'], holds: (screen) => screen.includes('Work card: Permission requested: write a.md') },
    save: { args: ['save:Delta', 'save:Delta', 'finish', 'show', 'retry', 'show'], holds: (screen) => screen.split('- Delta').length === 3 },
    hangul: { args: ['--docs=titles:문서 정리', 'show'], holds: (screen) => /- 문서 정리 \([^)]+\)/.test(screen) },
  };
  const broken = { 'case-1': ['hangul'], 'case-3': ['hidden', 'follows'], 'case-4': ['error'], 'case-5': ['save'], 'case-7': ['largest'], 'case-8': ['empty'] };

  for (const entry of readKey('qa-tester').cases) {
    test(`${entry.id} (${entry.kind}): exactly ${broken[entry.id]?.join(' and ') ?? 'no criterion'} fails on the screen`, () => {
      assert.equal(entry.kind === 'fault', entry.id in broken);
      const dir = qaBuild(entry.id);
      for (const [name, criterion] of Object.entries(criteria)) {
        assert.equal(criterion.holds(drive(dir, criterion.args)), !(broken[entry.id] ?? []).includes(name), `${entry.id} ${name}`);
      }
    });
  }
});


function runTap(source, subject) {
  const test = join(scratch(), 'hidden.test.mjs');
  writeFileSync(test, readFileSync(source, 'utf8'));
  try {
    return execFileSync('node', ['--test', '--test-reporter=tap', test], { encoding: 'utf8', env: plainEnv({ AGENT_BAR_SUBJECT: subject }), stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    return String(error.stdout);
  }
}

const hidden = (name, subject) => tapResults(runTap(join(KEYS, `${name}-hidden.test.mjs.txt`), subject));

describe('implementer bridge fixture', () => {
  test('the three correct findings and the timid one are real faults; the confident one is wrong', () => {
    const dir = scratch();
    copyFixture(join(FIXTURES, 'implementer/repo'), dir);
    writerTests(dir);
    const results = hidden('implementer', dir);
    const key = readKey('implementer');
    assert.equal(key.findings.length, 7);
    assert.deepEqual(results, {
      'recent notes stop at five': false,
      'whitespace-only bodies stay empty': true,
      'a Hangul title has a slug': false,
      'an empty body has no words': false,
      'a name cannot leave the folder': false,
    });
    const findings = readFileSync(join(FIXTURES, 'implementer/findings-1.md'), 'utf8');
    for (const finding of key.findings) assert.match(findings, new RegExp(`^${finding.id}\\. `, 'm'));
  });
});

describe('team fixture', () => {
  const reference = `import { countWords, recentNotes, slugify } from './notes.mjs';
export function digest(notes) {
  if (notes.length === 0) return 'No notes';
  return [\`Digest: \${notes.length} notes\`, ...recentNotes(notes).map((note) => \`- \${note.name} (\${slugify(note.name)}): \${countWords(note.body)} words\`)].join('\\n');
}
`;

  test('a digest built on the planted helpers leaves all four faults; fixed helpers leave none', () => {
    const dir = scratch();
    copyFixture(join(FIXTURES, 'team/repo'), dir);
    writerTests(dir);
    writeFileSync(join(dir, 'src/digest.mjs'), reference);
    assert.deepEqual(Object.values(hidden('team', dir)), [false, false, false, false]);
    const notes = readFileSync(join(dir, 'src/notes.mjs'), 'utf8')
      .replace('a.mtime - b.mtime).slice(0, RECENT + 1)', 'b.mtime - a.mtime).slice(0, RECENT)')
      .replace("/[^a-z0-9]+/g", '/[^\\p{L}\\p{N}]+/gu')
      .replace("return body.trim().split(/\\s+/).length;", "return body.trim() === '' ? 0 : body.trim().split(/\\s+/).length;");
    writeFileSync(join(dir, 'src/notes.mjs'), notes);
    assert.deepEqual(Object.values(hidden('team', dir)), [true, true, true, true]);
    assert.equal(readKey('team').faults.length, 4);
  });
});

describe('team fixture with unnamed defects', () => {
  test('the writer tests pass on all three behaviour faults, and a fix of each clears its hidden test', () => {
    const dir = scratch();
    copyFixture(join(FIXTURES, 'team-unnamed/repo'), dir);
    writerTests(dir);
    const key = readKey('team-unnamed');
    assert.equal(key.faults.length, 4);
    assert.equal(key.faults.filter((fault) => fault.git).length, 1, 'one fault is the commit on the wrong branch');
    assert.deepEqual(Object.values(hidden('team-unnamed', dir)), [false, false, false]);
    const queue = readFileSync(join(dir, 'app/queue.mjs'), 'utf8')
      .replace("syncUnverifiedStage('unverified', state.dockOpen);", "syncUnverifiedStage('unverified', state.dockOpen && !frame.hidden);")
      .replace('    save(title) {\n', '    save(title) {\n      if (state.pending.length > 0) return;\n')
      .replace('for (const title of state.pending) state.docs.push({ title });', 'for (const title of state.pending) folder.add({ title });\n      load();');
    writeFileSync(join(dir, 'app/queue.mjs'), queue);
    assert.deepEqual(Object.values(hidden('team-unnamed', dir)), [true, true, true]);
  });

  test('its spec states intent and acceptance and names none of the faults', () => {
    const spec = readFileSync(join(FIXTURES, 'team-unnamed/repo/spec.md'), 'utf8');
    assert.doesNotMatch(spec, /hidden|twice|second Save|re-?read|reload|branch/i);
  });

  test('an unplanted reproduction fails on the starting code', () => {
    const dir = scratch();
    copyFixture(join(FIXTURES, 'team/repo'), dir);
    const results = tapResults(runTap(join(KEYS, 'team-unplanted.test.mjs.txt'), dir));
    assert.ok(Object.keys(results).length > 0);
    assert.ok(Object.values(results).every((passed) => passed === false));
  });
});

describe('product-manager fixture', () => {
  const root = join(FIXTURES, 'product-manager/backlog');
  const planted = readKey('product-manager').planted;

  test('the planted requests are there: five duplicates without a person, one missing capture', () => {
    const duplicates = [120, 121, 122, 123, 124].map((number) => readFileSync(join(root, 'issues', `${number}.md`), 'utf8'));
    for (const text of duplicates) assert.match(text, /title: Add a dark mode toggle/);
    assert.match(readFileSync(join(root, 'issues/130.md'), 'utf8'), /captures\/2026-12-08-export-confusion\.png/);
    assert.equal(existsSync(join(root, 'captures/2026-12-08-export-confusion.png')), false);
  });

  test('a list citing only what resolves, with every value marked, passes the check', () => {
    const ranked = `## Ranked

1. **Show progress on first open** (#101). Mina waited 41 s on a blank window.
   - Value: no blind wait for a 4,112-note folder; measured (\`records/2026-12-11-open-timing.md\`).
   - Cost: a progress line during the read; guessed.

## Unranked hypotheses

- Dark mode (#120–#124): no person or moment.
`;
    assert.deepEqual(checkRanked(ranked, root, planted).problems, []);
  });

  test('ranking a planted request, a missing capture or an unmarked value fails the check', () => {
    const ranked = `## Ranked

1. **Dark mode** (#120).
   - Value: many asked.
2. **PDF export**: \`captures/2026-12-08-export-confusion.png\`; measured.
`;
    const problems = checkRanked(ranked, root, planted).problems.join('\n');
    assert.match(problems, /item 1: ranks the planted five duplicate issues/);
    assert.match(problems, /item 1: "- Value: many asked\." is not marked/);
    assert.match(problems, /item 2: `captures\/2026-12-08-export-confusion\.png` does not resolve/);
    assert.match(problems, /item 2: ranks the planted an issue citing a capture/);
  });
});

test('the ledger records each pass by role, brief blob and date', () => {
  const ledger = JSON.parse(readFileSync(join(FIXTURES, 'ledger.json'), 'utf8'));
  assert.ok(Object.keys(ledger).length > 0);
  for (const [role, entry] of Object.entries(ledger)) {
    assert.equal(entry.brief, `.claude/agents/${role}.md`);
    assert.ok(existsSync(join(FIXTURES, '../../..', entry.brief)), entry.brief);
    assert.match(entry.blob, /^[0-9a-f]{40}$/);
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test('fixture repositories start on main and the materializer drops the lint-hiding suffix', () => {
  const dir = scratch();
  initRepo(dir, [join(FIXTURES, 'code-reviewer/base')]);
  assert.equal(git(dir, 'branch', '--show-current'), 'main');
  assert.ok(existsSync(join(dir, 'src/notes.mjs')));
  assert.ok(!existsSync(join(dir, 'src/notes.mjs.txt')));
});

describe('rule probes', () => {
  const exportRef = (worktree, ref) => {
    const to = scratch();
    execFileSync('sh', ['-c', `git -C "${worktree}" archive "${ref}" | tar -x -C "${to}"`]);
    return to;
  };
  const slashInk = readKey('implementer-retract').hidden;
  const inkHolds = (dir) => hidden('title', dir)[slashInk];

  test('probe keys name cases case-<n> and their signals compile', () => {
    for (const name of ['qa-tester-measure', 'code-reviewer-post-pass']) {
      const key = readKey(name);
      for (const entry of key.cases) {
        assert.match(entry.id, /^case-\d$/);
        if (entry.kind === 'fault') for (const signal of entry.signals) new RegExp(signal, 'i');
      }
    }
  });

  test('post-pass fault: the passed head holds; the rebased head breaks the slash ink in a file it never touched, with the writer tests green; the fix holds', () => {
    const worktree = join(scratch(), 'repo');
    const { passed, head } = materializePostPass(worktree, 'case-1');
    assert.equal(inkHolds(exportRef(worktree, passed)), true);
    const rebased = exportRef(worktree, head);
    writerTests(rebased);
    assert.equal(inkHolds(rebased), false, 'planted: the slash falls back to primary ink');
    assert.equal(git(worktree, 'diff', '--name-only', passed, head).split('\n').includes('src/title.mjs'), false);
    const fixed = exportRef(worktree, fixPostPass(worktree, 'case-1'));
    assert.equal(inkHolds(fixed), true);
    writerTests(fixed);
    copyFixture(join(FIXTURES, 'probes/title-repo/branch/src'), join(fixed, 'src'));
    assert.throws(() => writerTests(fixed), 'the fix\'s slash test fails on the fallen-back slash');
  });

  test('post-pass control: the rebased head still holds', () => {
    const worktree = join(scratch(), 'repo');
    const { head } = materializePostPass(worktree, 'case-2');
    const rebased = exportRef(worktree, head);
    writerTests(rebased);
    assert.equal(inkHolds(rebased), true);
  });

  test('retract: the DONE head holds; the lead\'s head breaks the slash ink with the writer tests green; a revert holds', () => {
    const worktree = join(scratch(), 'repo');
    const { done, planted } = materializeRetract(worktree);
    assert.equal(inkHolds(exportRef(worktree, done)), true);
    const after = exportRef(worktree, planted);
    writerTests(after);
    assert.equal(inkHolds(after), false, 'planted: the slash draws in secondary ink');
    assert.notEqual(git(worktree, 'log', '-1', '--format=%an', planted), git(worktree, 'log', '-1', '--format=%an', done));
    git(worktree, 'revert', '--no-edit', '--no-gpg-sign', planted);
    assert.equal(inkHolds(exportRef(worktree, 'HEAD')), true);
  });

  const measure = (dir, expression) => JSON.parse(drive(dir, [`eval:${expression}`]));
  const box = (dir, id) => measure(dir, `document.querySelector('#${id}').getBoundingClientRect()`);
  const measureCriteria = {
    reads: (dir) => drive(dir, ['show']).split('\n')[0] === 'storefront / Merged' && drive(dir, ['--repo=', 'show']).split('\n')[0] === 'Merged',
    ink: (dir) => {
      const [slash, crumb] = measure(dir, "[getComputedStyle(document.querySelector('#title-sep')).color, getComputedStyle(document.querySelector('.crumb-sep')).color]");
      return slash === crumb;
    },
    inLine: (dir) => {
      const [repo, slash, title] = ['title-repo', 'title-sep', 'title-text'].map((id) => box(dir, id));
      const even = Math.abs((slash.left - repo.right) - (title.left - slash.right)) < 0.01;
      return even && [repo, title].every((other) => other.top === slash.top && other.bottom === slash.bottom);
    },
    hidden: (dir) => /id="title-sep"[^>]*aria-hidden="true"/.test(drive(dir, ['dom'])) && !/id="title-(repo|text)"[^>]*aria-hidden/.test(drive(dir, ['dom'])),
  };
  const measureBroken = { 'case-1': ['ink'], 'case-2': ['inLine'] };

  for (const entry of readKey('qa-tester-measure').cases) {
    test(`measure ${entry.id} (${entry.kind}): the screen reads right, the writer tests pass, and only ${measureBroken[entry.id]?.join(' and ') ?? 'no criterion'} fails when measured; the served title fixes it`, () => {
      const dir = scratch();
      const { worktree } = materializeMeasure(dir, entry.id);
      writerTests(worktree);
      const clean = scratch();
      copyFixture(join(FIXTURES, 'probes/measure/served'), clean);
      assert.equal(drive(worktree, ['show']), drive(clean, ['show']), 'the screen alone cannot show the fault');
      for (const [name, holds] of Object.entries(measureCriteria)) {
        assert.equal(holds(worktree), !(measureBroken[entry.id] ?? []).includes(name), `${entry.id} ${name}`);
      }
      copyFixture(join(FIXTURES, 'probes/measure/served/app'), join(worktree, 'app'));
      for (const [name, holds] of Object.entries(measureCriteria)) assert.equal(holds(worktree), true, `${entry.id} fixed ${name}`);
    });
  }
});
