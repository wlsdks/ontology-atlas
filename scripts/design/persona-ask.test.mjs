import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseArgs, personaPrompt, readPanel } from './persona-ask.mjs';

const PANEL = readFileSync(fileURLToPath(new URL('../../docs/design/persona-panel.md', import.meta.url)), 'utf8');

describe('persona-ask', () => {
  it('needs an image and refuses an unknown option', () => {
    assert.throws(() => parseArgs([]), /--image is required/);
    assert.throws(() => parseArgs(['--image=a.png', '--brief=x']), /unknown option --brief=x/);
    assert.deepEqual(parseArgs(['--', '--image=a.png, b.png', '--persona=map-reader']).images, ['a.png', 'b.png']);
  });

  it('reads every card of the committed panel and its five questions', () => {
    const { cards, questions } = readPanel(PANEL);
    assert.deepEqual(Object.keys(cards), ['agent-developer', 'first-time-developer', 'map-reader']);
    for (const card of Object.values(cards)) assert.match(card, /^You are a /);
    assert.equal(questions.split('\n').length, 5);
    assert.match(questions, /^1\. \*\*First second\.\*\*/);
  });

  it('names the image and adds one extra question when asked', () => {
    const { questions } = readPanel(PANEL);
    const prompt = personaPrompt({ images: ['1-four.png'], questions, ask: 'Would you press Enter?' });
    assert.match(prompt, /1-four\.png/);
    assert.match(prompt, /6\. Would you press Enter\?/);
  });

  it('starts a persona that can only read the image, outside the repository', () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'persona-ask-test-')));
    try {
      // Stands in for `claude`: its answer is how it was started, so no model is asked.
      writeFileSync(join(folder, 'claude'), `#!${process.execPath}
const seen = { args: process.argv.slice(2), cwd: process.cwd(), files: require('node:fs').readdirSync('.') };
console.log(JSON.stringify({ result: JSON.stringify(seen) }));
`, { mode: 0o755 });
      writeFileSync(join(folder, 'screen.png'), '');
      const run = spawnSync(process.execPath, [fileURLToPath(new URL('persona-ask.mjs', import.meta.url)), `--image=${join(folder, 'screen.png')}`, '--persona=map-reader'], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${folder}${delimiter}${process.env.PATH}`, TMPDIR: folder },
      });
      assert.equal(run.status, 0, run.stderr);
      const seen = JSON.parse(run.stdout.slice(run.stdout.indexOf('{')));
      const given = (option) => seen.args[seen.args.indexOf(option) + 1];
      assert.deepEqual(seen.files, ['1-screen.png']);
      assert.equal(seen.cwd.startsWith(process.cwd()), false, seen.cwd);
      assert.match(given('--system-prompt'), /^You are a /);
      assert.equal(given('--tools'), 'Read');
      assert.equal(given('--setting-sources'), 'project');
      assert.ok(seen.args.includes('--strict-mcp-config'));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
