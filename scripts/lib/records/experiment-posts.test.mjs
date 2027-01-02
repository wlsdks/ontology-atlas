import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import '../test-git/own-git-config.mjs';
import {
  appendOnlyProblem,
  ENVIRONMENT_NUMBERS,
  ENVIRONMENT_REQUIRED_FROM,
  ENVIRONMENT_STRINGS,
  isExperimentPost,
  POST_SECTIONS,
  postHistoryProblems,
  postSchemaProblems,
  postShapeProblems,
  readExperimentPosts,
  rewordingProblem,
} from './experiment-posts.mjs';
import { parseFrontmatter } from '../frontmatter-codec.mjs';
import { environmentYaml, parseArguments, readEnvironment } from '../../records/experiment-env.mjs';
import { listExperiments } from '../../records/list-experiments.mjs';

const GATE = fileURLToPath(new URL('../../records/check-decision-record.mjs', import.meta.url));

const post = (id, { metrics = 'metrics:\n  faults_planted: 4\n  faults_caught: 0', body = 'Body.', environment = '' } = {}) =>
  `---\ntitle: Probe ${id}\ndoc_type: experiment\nstatus: historical\narea: formation\nid: ${id}\ndate: ${id.slice(0, 10)}\n`
  + `subjects:\n  - code-reviewer\nmethod: team-vs-single\n${metrics}\n${environment}verdict: rejected\nlinks:\n  - PR #1\n---\n\n# Probe\n\n${body}\n`;

const ENVIRONMENT = `environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 4.32
  load_avg_1m_max: 7.1
  concurrent_agent_sessions: 2
  worktrees: 10
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus xhigh; implementer: opus high"
  ci_runner: none
  base_commit: "9b0cc3668e1110fac341db56648e92bf882c8cb0"
`;
const NEW = '2026-12-21-probe';
/** The environment messages the schema reports for one post's text. */
const environmentProblems = (id, text) => {
  const { frontmatter } = parseFrontmatter(text);
  return postSchemaProblems(`docs/experiments/${id}.md`, frontmatter).filter(({ key }) => key === 'environment').map(({ message }) => message);
};

function repo(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-experiments-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

test('a post is a dated file directly in docs/experiments; the README is not', () => {
  assert.equal(isExperimentPost('docs/experiments/2026-12-19-bar.md'), true);
  assert.equal(isExperimentPost('docs/experiments/README.md'), false);
  assert.equal(isExperimentPost('docs/experiments/old/2026-12-19-bar.md'), false);
});

test('only appended dated Follow-up lines that link a post leave a committed post unchanged', () => {
  const base = post('2026-12-19-bar');
  const follow = 'Follow-up (2026-12-20): round 2 measured unplanted defects [newer post](2026-12-20-bar-two.md).';
  assert.equal(appendOnlyProblem(base, `${base}\n${follow}\n`), null);
  assert.match(appendOnlyProblem(base, base.replace('Body.', 'Edited.')), /committed text changed/);
  assert.match(appendOnlyProblem(base, `${base}\nA new paragraph.\n`), /not a dated Follow-up/);
  assert.match(appendOnlyProblem(base, `${base}\n${follow}\n`, { postExists: () => false }), /does not exist/);
  assert.equal(appendOnlyProblem(base.replace(/\n/g, '\r\n'), base), null, 'line endings are not an edit');
});

test('a Follow-up line ends at its link and links another post of the same day or later', () => {
  const self = 'docs/experiments/2026-12-19-bar.md';
  const base = post('2026-12-19-bar');
  const line = (target, tail = '.') => `${base}\nFollow-up (2026-12-20): reran it [newer](${target})${tail}\n`;
  assert.equal(appendOnlyProblem(base, line('2026-12-20-bar-two.md'), { self }), null);
  assert.equal(appendOnlyProblem(base, line('2026-12-20-bar-two.md', ''), { self }), null);
  assert.match(appendOnlyProblem(base, line('2026-12-20-bar-two.md', ', and the old verdict was wrong after all.'), { self }), /not a dated Follow-up/);
  assert.match(appendOnlyProblem(base, line('2026-12-18-older.md'), { self }), /older than the post itself/);
  assert.match(appendOnlyProblem(base, line('2026-12-19-bar.md'), { self }), /links the post itself/);
  assert.equal(appendOnlyProblem(base, line('2026-12-19-a-later-run.md'), { self }), null, 'a post of the same day whose name sorts first');
});

test('a rewording keeps every field but the title, every dated line and the numbers', () => {
  const follow = 'Follow-up (2026-12-20): a second round [newer post](2026-12-20-bar-two.md).';
  const base = post('2026-12-19-bar', { body: `It caught 0 of 4 in 1,200 s, at 12:30.\n\n${follow}` });
  const reworded = (body, options) => post('2026-12-19-bar', { body: `${body}\n\n${follow}\n\nReworded (2027-01-02): an earlier version is in the history.`, ...options });
  assert.equal(rewordingProblem(base, reworded('Of 4 faults it caught 0. That took 1200 s.')), null);
  assert.equal(rewordingProblem(base, reworded('Of 4 faults it caught 0.').replace('title: Probe 2026-12-19-bar', 'title: The bar caught none')), null);
  assert.equal(rewordingProblem(base, reworded('It caught 0 of 4 (#4700, `65ffe2242a`). Text CC BY 4.0.')), null, 'a reference is not a figure');
  assert.match(rewordingProblem(base, reworded('It caught 3 of 4.')), /numbers the committed post did not: 3/);
  assert.equal(rewordingProblem(base, `${reworded('It caught 3 of 4.')}\nCorrection (2027-01-02): it said 0 of 4; the run log says 3.\n`), null);
  const corrected = `${reworded('It caught 3 of 4, 75% of them.')}\nCorrection (2027-01-02): it said 0 of 4; the run log says 3.\n`;
  assert.match(rewordingProblem(base, corrected), /did not: 75/, 'a correction lets in only the numbers it gives');
  const later = 'Follow-up (2027-01-02): a third round [newer post](2027-01-02-bar-three.md).';
  assert.equal(rewordingProblem(base, `${reworded('None.')}\n${later}\n`, { self: 'docs/experiments/2026-12-19-bar.md' }), null, 'a new follow-up may come with it');
  assert.match(rewordingProblem(base, `${reworded('None.')}\n${later}\n`, { postExists: () => false }), /does not exist/);
  assert.match(rewordingProblem(base, reworded('None.', { metrics: 'metrics:\n  faults_planted: 4' })), /`metrics` changed/);
  assert.match(rewordingProblem(base, reworded('None.').replace('verdict: rejected', 'verdict: adopted')), /`verdict` changed/);
  assert.match(rewordingProblem(base, reworded('None.').replace(follow, '')), /lost a dated line: Follow-up/);
  assert.match(rewordingProblem(base, base.replace('It caught', 'It found')), /without a line `Reworded/);
});

test('a post has the title, sections, summary and closing line of the template', () => {
  const summary = 'It held in each of the ten runs we made. '.repeat(5).trim();
  const sections = POST_SECTIONS.filter((section) => section !== 'Details').map((section) => `## ${section}\n\n${section === 'In short' ? summary : 'Text.'}`);
  const asOf = 'This post describes our code and our ways of working as they were on 2026-12-19, except where it names a later day.';
  const body = `# It held\n\n${sections.join('\n\n')}\n\nWritten by AI agents from the sources above.\n\n${asOf}\n`;
  const first = (title, text) => postShapeProblems({ title, date: '2026-12-19' }, text)[0];
  assert.deepEqual(postShapeProblems({ title: 'It held', date: '2026-12-19' }, body), []);
  assert.deepEqual(postShapeProblems({ title: 'It held', date: '2026-12-19' }, body.replace('## Sources', '## Details\n\nMore.\n\n## Sources')), []);
  assert.deepEqual(postShapeProblems({ title: 'It held', date: '2026-12-19' }, body.replace('Text.', '```md\n## Not a section\n```')), []);
  assert.match(first('Did it hold?', body.replace('# It held', '# Did it hold?')), /title asks/);
  assert.match(first('It did', body), /first line is not/);
  assert.match(first(`It ${'really '.repeat(13)}held`, body), /letters, at most 90/);
  assert.match(first('It held', body.replace('## How we tested', '## Method')), /its sections are/);
  assert.match(first('It held', body.replace(summary, 'It held.')), /has 2 words; it takes 35 to 120/);
  assert.match(first('It held', body.replace(summary, `- ${summary}`)), /without a list/);
  assert.match(first('It held', body.replace('Written by AI agents from the sources above.', '')), /closing line/);
  assert.match(first('It held', body.replace('on 2026-12-19,', 'on 2026-12-20,')), /as they were on 2026-12-19/);
});

test('any change to a committed post other than an append is refused, whatever its git status', () => {
  const file = 'docs/experiments/2026-12-19-bar.md';
  const text = post('2026-12-19-bar');
  const read = () => text;
  const check = (status) => postHistoryProblems([{ status, path: file }], { readBase: read, readHead: read, postExists: () => true });
  assert.deepEqual(check('A'), []);
  assert.deepEqual(check('M'), []);
  assert.match(check('T').join(), /changed its file type or state \(git status T\)/);
  assert.match(check('X').join(), /git status X/);
  assert.match(check('D').join(), /deleted or renamed/);
});

test('experiments:list returns each post\'s metrics and names a broken schema', () => {
  const root = repo({
    'docs/experiments/README.md': '# index\n',
    'docs/experiments/2026-12-19-bar.md': post('2026-12-19-bar'),
    'docs/experiments/2026-12-19-broken.md': post('2026-12-19-broken', { metrics: 'metrics:\n  cost_usd: about 35' }),
  });
  try {
    const { posts, broken } = listExperiments(root);
    assert.deepEqual(posts.map((entry) => entry.id), ['2026-12-19-bar', '2026-12-19-broken']);
    assert.deepEqual(posts[0].metrics, { faults_planted: 4, faults_caught: 0 });
    assert.equal(posts[0].environment, null, 'a post from before the cutoff lists no environment');
    assert.equal(posts[0].verdict, 'rejected');
    assert.deepEqual(posts[0].problems, []);
    assert.deepEqual(broken.map((entry) => entry.id), ['2026-12-19-broken']);
    assert.match(broken[0].problems.join(), /cost_usd is not a number/);
    assert.deepEqual(readExperimentPosts(path.join(root, 'missing')), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a post dated from the cutoff names every environment key, numbers as numbers; older posts are exempt', () => {
  assert.equal(NEW.slice(0, 10), ENVIRONMENT_REQUIRED_FROM, 'the probe post sits on the first required date');
  assert.deepEqual(environmentProblems(NEW, post(NEW, { environment: ENVIRONMENT })), []);
  assert.deepEqual(environmentProblems('2026-12-20-old', post('2026-12-20-old')), [], 'a post from before the cutoff keeps its frontmatter');

  assert.match(environmentProblems(NEW, post(NEW)).join(), /is required on a post dated 2026-12-21 or later/);
  assert.match(environmentProblems(NEW, post(NEW, { environment: ENVIRONMENT.replace('memory_gb: 48', 'memory_gb: "48"') })).join(), /memory_gb is not a number or `none`: "48"/);
  assert.match(environmentProblems(NEW, post(NEW, { environment: ENVIRONMENT.replace('memory_gb: 48', 'memory_gb: about 48') })).join(), /memory_gb is not a number/);
  assert.match(environmentProblems(NEW, post(NEW, { environment: ENVIRONMENT.replace('  worktrees: 10\n', '') })).join(), /worktrees is missing; write `none`/);
  assert.match(environmentProblems(NEW, post(NEW, { environment: ENVIRONMENT.replace('pnpm: "10.34.9"', 'pnpm: 10.3') })).join(), /pnpm is not a string/);
  assert.match(environmentProblems(NEW, post(NEW, { environment: ENVIRONMENT.replace('lead: opus xhigh; ', 'lead opus; ') })).join(), /models is not `role: model effort` pairs/);
  assert.match(environmentProblems(NEW, post(NEW, { environment: ENVIRONMENT.replace(/models: .*\n/, 'models:\n    lead: opus xhigh\n') })).join(), /models is not a string.*lead is not an environment key/);
  assert.match(environmentProblems(NEW, post(NEW, { environment: ENVIRONMENT.replace('"9b0cc3668e', '"main 9b0cc3668e') })).join(), /base_commit is not a commit hash/);
  assert.match(environmentProblems(NEW, post(NEW, { environment: `${ENVIRONMENT}  gpu: none\n` })).join(), /gpu is not an environment key/);
  const none = ENVIRONMENT.replace('performance_cores: 6', 'performance_cores: none').replace(/models: .*/, 'models: none');
  assert.deepEqual(environmentProblems(NEW, post(NEW, { environment: none })), [], '`none` stands for a key that does not apply');
  assert.match(environmentProblems('2026-12-20-old', post('2026-12-20-old', { environment: 'environment:\n  cpu_cores: 18\n' })).join(), /memory_gb is missing/, 'an older post that adds the map is held to it');
});

test('experiments:env prints a map the schema accepts on this machine, and refuses a run it cannot sample', () => {
  const printed = environmentYaml(readEnvironment(undefined, { start: 1.5, max: 2.25 }));
  const { frontmatter } = parseFrontmatter(`---\n${printed}---\n`);
  assert.deepEqual(Object.keys(frontmatter.environment), [...ENVIRONMENT_NUMBERS, ...ENVIRONMENT_STRINGS]);
  assert.equal(frontmatter.environment.load_avg_1m_max, 2.25);
  assert.deepEqual(environmentProblems(NEW, post(NEW, { environment: printed })), []);

  assert.deepEqual(parseArguments(['--', '--sample', '2', '--', 'pnpm', 'test']), { interval: 2, command: ['pnpm', 'test'] });
  assert.deepEqual(parseArguments([]), { interval: null, command: [] });
  assert.match(parseArguments(['--sample', '0', '--', 'true']).error, /positive number/);
  assert.match(parseArguments(['--sample', '2']).error, /-- <command>/);
  assert.match(parseArguments(['--json']).error, /unknown argument/);
});

test('decisions:check refuses a deleted, renamed or rewritten post and accepts a new post or a follow-up', () => {
  const ledger = `# Decisions\n`;
  const root = repo({ 'docs/DECISIONS.md': ledger, 'docs/experiments/2026-12-19-bar.md': post('2026-12-19-bar') });
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const commit = (message) => {
    git('add', '.');
    git('-c', 'user.email=t@example.com', '-c', 'user.name=Probe', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
  };
  const gate = () => spawnSync(process.execPath, [GATE, '--base=base'], { cwd: root, encoding: 'utf8' });
  const restore = () => git('reset', '-q', '--hard', 'base');
  try {
    git('init', '-q');
    commit('base');
    git('tag', 'base');

    writeFileSync(path.join(root, 'docs/experiments/2026-12-20-bar-two.md'), post('2026-12-20-bar-two'));
    writeFileSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'), `${post('2026-12-19-bar')}\nFollow-up (2026-12-20): superseded [round two](2026-12-20-bar-two.md).\n`);
    commit('new post and follow-up');
    assert.equal(gate().status, 0, gate().stderr);
    restore();

    rmSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'));
    commit('delete');
    let result = gate();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /2026-12-19-bar\.md: a committed experiment post was deleted or renamed/);
    restore();

    git('mv', 'docs/experiments/2026-12-19-bar.md', 'docs/experiments/2026-12-19-renamed.md');
    commit('rename');
    assert.match(gate().stderr, /deleted or renamed/);
    restore();

    writeFileSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'), post('2026-12-19-bar', { body: 'A better story.' }));
    commit('rewrite');
    result = gate();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /without a line `Reworded/);
    restore();

    writeFileSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'), post('2026-12-19-bar', { body: 'A better story.\n\nReworded (2027-01-02): an earlier version is in the history.' }));
    commit('reword');
    assert.equal(gate().status, 0, gate().stderr);
    restore();

    rmSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'));
    symlinkSync('../DECISIONS.md', path.join(root, 'docs/experiments/2026-12-19-bar.md'));
    commit('symlink');
    result = gate();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /changed its file type or state \(git status T\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
