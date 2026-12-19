import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { researchFileProblems } from '../lib/research/research-file.mjs';
import { robotsAllow } from '../lib/research/robots.mjs';
import { researchProblems } from './check.mjs';
import { chooseSources, main, pageText, sharedRuns } from './overlap.mjs';

const HEAD = '| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |\n|---|---|---|---|---|---|---|---|\n';
const ROW = {
  id: 'S1', source: '[A page](https://open.example/a)', published: 'An Author, 2026-12-01', read: '2026-12-19, full',
  terms: 'no licence seen; ideas only', took: 'A step is kept until its input changes', words: 'ours', strength: 'measured',
};
const row = (changes = {}) => `| ${Object.values({ ...ROW, ...changes }).join(' | ')} |\n`;
const file = (body, ...rows) => `---\ntitle: T\n---\n\n# T\n\n${body}\n\n## Sources\n\n${HEAD}${rows.length > 0 ? rows.join('') : row()}`;
const problems = (raw) => researchFileProblems('docs/research/2026-12-19-t.md', raw).map(({ key, message }) => `${key}: ${message}`);

test('a file that keeps the rules passes', () => {
  assert.deepEqual(problems(file('A finding (S1).')), []);
  assert.deepEqual(problems(file('The author calls it “a step that is kept until something it read has changed” (S1).', row({ words: 'quoted' }))), []);
  assert.deepEqual(problems(file('Seen only in results (S1).', row({ source: '[A post](https://medium.com/a)', read: '2026-12-19, search result' }))), []);
  assert.deepEqual(problems(file('A person read it (S1).', row({ source: '[A talk](https://www.youtube.com/watch?v=1)', read: '2026-12-19, full, person' }))), []);
  assert.deepEqual(problems(file('Its terms (S1).', row({ source: '[Terms](https://discord.com/terms)', read: '2026-12-19, terms page', strength: 'rule' }))), []);
});

test('each broken rule is named', () => {
  const cases = [
    [file('No table (S1).').split('## Sources')[0], /^sources: ends with/],
    [file('A finding (S1).', row({ terms: '' })), /names its licence or terms/],
    [file('A finding (S1).', row({ terms: 'unknown' })), /names its licence or terms/],
    [file('A finding (S1).', row({ source: '[A post](https://www.reddit.com/r/rust/1)' })), /cites www.reddit.com as read/],
    [file('A finding (S1).', row({ source: '[Comments](https://news.ycombinator.com/item?id=1)' })), /api-only/],
    [file('A finding (S1).', row({ source: '[A transcript](https://sozai.app/transcript/a)', read: '2026-12-19, refused' })), /never opened or linked/],
    [file('A finding (S1).', row({ source: '[A post](https://discord.com/blog)', read: '2026-12-19, terms page' })), /not the page of terms/],
    [file('A finding (S1).', row({ published: 'An Author' })), /author and the date/],
    [file('A finding (S1).', row({ read: 'yesterday' })), /"Read" is/],
    [file('A finding (S1).', row({ took: '' })), /what we took/],
    [file('A finding (S1).', row({ words: 'mine' })), /"Words" is one of/],
    [file('A finding (S1).', row({ strength: 'strong' })), /"Strength" is one of/],
    [file('Nothing cited.'), /not cited in the text/],
    [file('A finding (S1, S2).'), /S2: is cited but not in the table/],
    [file('A finding (S1) at [a page](https://open.example/b).'), /web links stand only/],
    [file(`He wrote "${'word '.repeat(26).trim()}" (S1).`, row({ words: 'quoted' })), /has 26 words/],
    [file(`> ${'word '.repeat(30).trim()}\n\nFrom S1.`, row({ words: 'quoted' })), /has 30 words/],
    [file('He wrote "First sentence here. Second one." (S1).', row({ words: 'quoted' })), /more than one sentence/],
    [file('He wrote "eight words that nobody has written down here" (S1).'), /is not recorded/],
  ];
  for (const [raw, expected] of cases) assert.match(problems(raw).join('\n'), expected);
});

test('the committed folder keeps the rules', () => {
  assert.deepEqual(researchProblems(), []);
});

test('robots.txt: the named group, the longest rule, an opt-out and an empty file', () => {
  const robots = 'User-agent: *\nDisallow: /private\nAllow: /private/open\n\nUser-agent: other\nDisallow: /\n';
  assert.equal(robotsAllow(robots, 'research-overlap-check', '/a'), true);
  assert.equal(robotsAllow(robots, 'research-overlap-check', '/private/a'), false);
  assert.equal(robotsAllow(robots, 'research-overlap-check', '/private/open/a'), true);
  assert.equal(robotsAllow(robots, 'other/1', '/a'), false);
  assert.equal(robotsAllow('User-agent: *\nContent-Signal: search=yes, ai-input=no\nAllow: /\n', 'research-overlap-check', '/a'), false);
  assert.equal(robotsAllow('User-agent: *\nDisallow: /*.pdf$\n', 'research-overlap-check', '/a.pdf'), false);
  assert.equal(robotsAllow('', 'research-overlap-check', '/a'), true);
});

test('only sources an agent may open are opened again', () => {
  const raw = file('S1 S2 S3 S4.', row(), row({ id: 'S2', source: '[B](https://x.com/b)' }), row({ id: 'S3', source: '[C](https://open.example/c)', read: '2026-12-19, refused' }), row({ id: 'S4', source: '[D](https://arxiv.org/abs/1)' }));
  const { open, left } = chooseSources([{ raw }, { raw: 'A post with [a link](https://elsewhere.example/) and [a paper](https://arxiv.org/abs/2).' }]);
  assert.deepEqual([...open.keys()], ['https://open.example/a', 'https://arxiv.org/abs/1', 'https://arxiv.org/abs/2']);
  assert.deepEqual([...left.keys()], ['https://x.com/b', 'https://open.example/c', 'https://elsewhere.example/']);
});

test('a shared run of eight words is found, in English and Korean, and a shorter or quoted one is not', async () => {
  const source = pageText('<p>One check that has <b>passed</b> is kept until something that it read has changed.</p><script>one two three four five six seven eight</script>');
  assert.deepEqual(sharedRuns(['We say: one check, that has passed is kept until something new.'], source), ['one check that has passed is kept until something']);
  assert.deepEqual(sharedRuns(['one check that has passed is kept'], source), []);
  assert.deepEqual(sharedRuns(['one two three four five six seven eight'], source), []);
  const korean = '하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉';
  assert.equal(sharedRuns([`앞 ${korean} 뒤`], `글 ${korean}. 끝`)[0], korean);

  const folder = mkdtempSync(path.join(tmpdir(), 'overlap-'));
  try {
    const run = async (body, words) => {
      const name = path.join(folder, 'a.md');
      writeFileSync(name, file(body, row({ words })));
      const lines = [];
      const code = await main(['--', name], { read: async () => source, log: (line) => lines.push(line) });
      return { code, text: lines.join('\n') };
    };
    assert.equal((await run('One check that has passed is kept until something that it read has changed (S1).', 'ours')).code, 1);
    const quoted = await run('The author: "One check that has passed is kept until something that it read has changed" (S1).', 'quoted');
    assert.equal(quoted.code, 0);
    assert.match(quoted.text, /Checked against 1 of 1 listed source\(s\) on \d{4}-\d\d-\d\d; .* does not show that a text is original/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('nothing compared is not a pass', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'overlap-'));
  try {
    const name = path.join(folder, 'a.md');
    writeFileSync(name, file('A finding (S1).'));
    const lines = [];
    assert.equal(await main([name], { read: async () => { throw new Error('it answered 403'); }, log: (line) => lines.push(line) }), 2);
    assert.match(lines.join('\n'), /not compared: https:\/\/open\.example\/a: it answered 403/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
