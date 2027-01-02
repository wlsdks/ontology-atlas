import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import ja from '../../../../../messages/ja.json';
import ko from '../../../../../messages/ko.json';
import zh from '../../../../../messages/zh.json';
import { readTalkTrouble } from '@/features/agent-talk';
import { troubleHintKeysOf, troubleTitleKeyOf } from './trouble-hint-key';

const card = { canChooseAnotherTool: false, program: 'claude-code', failedAgain: false, areWordsBack: false, begun: false } as const;
const auth = { ...card, trouble: { kind: 'auth' } };

describe('troubleHintKeysOf', () => {
  it('gives a usage limit its own sentence when no other tool can carry on, and never New chat', () => {
    const limit = { ...card, trouble: { kind: 'limit' } };
    expect(troubleHintKeysOf({ ...limit, canChooseAnotherTool: true })).toEqual(['trouble.limit.hint']);
    expect(troubleHintKeysOf({ ...limit, failedAgain: true })).toEqual(['trouble.limit.hintOnlyTool']);
  });

  it('says how to sign in to the program that refused, and never New chat', () => {
    expect(troubleHintKeysOf({ ...auth, failedAgain: true })).toEqual(['trouble.auth.hint']);
    expect(troubleTitleKeyOf(auth)).toBe('trouble.auth.titleClaude');
    expect(troubleHintKeysOf({ ...auth, program: 'codex' })).toEqual(['trouble.auth.hintCodex']);
    expect(troubleTitleKeyOf({ ...auth, program: 'codex' })).toBe('trouble.auth.title');
  });

  it('names New chat once a retry met the same trouble, and what a crash kept', () => {
    expect(troubleHintKeysOf({ ...card, trouble: { kind: 'exited' }, begun: true })).toEqual(['trouble.exited.hint', 'trouble.exited.kept']);
    expect(troubleHintKeysOf({ ...card, trouble: { kind: 'exited' }, failedAgain: true })).toEqual(['trouble.exited.hint', 'trouble.again']);
    expect(troubleHintKeysOf({ ...card, trouble: null })).toEqual(['trouble.unknown.hint']);
  });

  it('says how to go on once the folder left the list, and never New chat', () => {
    const left = { ...card, trouble: readTalkTrouble('folder-left-the-list') };
    expect(troubleTitleKeyOf(left)).toBe('trouble.folderLeft.title');
    expect(troubleHintKeysOf({ ...left, failedAgain: true })).toEqual(['trouble.folderLeft.hint']);
  });

  it('names the buttons and the commands by the words on them, in every language', () => {
    for (const { agentTalk } of [en, ko, ja, zh]) {
      const { auth: words, retry, again, exited } = agentTalk.trouble;
      expect(words.hint).toContain('/login');
      expect(words.hintCodex).toContain('codex login');
      for (const hint of [words.hintCodex, exited.hint]) expect(hint).toContain(retry);
      expect(again).toContain(agentTalk.newChat);
    }
  });
});
