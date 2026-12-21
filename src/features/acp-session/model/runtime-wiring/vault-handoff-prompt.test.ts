import { describe, expect, it } from 'vitest';

import { sessionSystemPrompt, vaultHandoffPrompt } from './vault-handoff-prompt';

describe('the handoff the agent reads when a conversation opens', () => {
  it('names the vault server only when that server is wired', () => {
    expect(vaultHandoffPrompt(true, 'en')).toContain('`atlas-vault`');
    expect(vaultHandoffPrompt(false, 'en')).not.toContain('`atlas-vault`');
  });

  it('fills the answer language once either way', () => {
    for (const wired of [true, false]) {
      const prompt = vaultHandoffPrompt(wired, 'ko');
      expect(prompt).not.toContain('__ANSWER_LANGUAGE__');
      expect(prompt.match(/Answer in Korean/g)).toHaveLength(1);
    }
  });

  it('appends the screen paragraph after the handoff and ignores a blank one', () => {
    const handoff = vaultHandoffPrompt(true, 'en');
    expect(sessionSystemPrompt(true, 'en', '  Stay on the Library wiki.  ')).toBe(`${handoff} Stay on the Library wiki.`);
    expect(sessionSystemPrompt(true, 'en', '   ')).toBe(handoff);
    expect(sessionSystemPrompt(true, 'en', null)).toBe(handoff);
  });
});
