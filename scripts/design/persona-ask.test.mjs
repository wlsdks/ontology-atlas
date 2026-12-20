import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

  it('keeps the designer intent out of the prompt and adds one extra question when asked', () => {
    const { questions } = readPanel(PANEL);
    const prompt = personaPrompt({ images: ['1-four.png'], questions, ask: 'Would you press Enter?' });
    assert.match(prompt, /1-four\.png/);
    assert.match(prompt, /6\. Would you press Enter\?/);
    assert.doesNotMatch(prompt, /intended hero|intended first action|build sheet/i);
  });
});
