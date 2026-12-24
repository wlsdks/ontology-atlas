import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import ja from '../../../../../messages/ja.json';
import ko from '../../../../../messages/ko.json';
import zh from '../../../../../messages/zh.json';
import { troubleHintKeysOf, troubleTitleKeyOf } from './trouble-hint-key';

const card = { canChooseAnotherTool: false, authTool: 'claude', signInHolder: null, signingIn: false, failedAgain: false, begun: false } as const;
const auth = { ...card, trouble: { kind: 'auth' } };

describe('troubleHintKeysOf', () => {
  it('gives a usage limit its own sentence when no other tool can carry on, and never New chat', () => {
    const limit = { ...card, trouble: { kind: 'limit' } };
    expect(troubleHintKeysOf({ ...limit, canChooseAnotherTool: true })).toEqual(['trouble.limit.hint']);
    expect(troubleHintKeysOf({ ...limit, failedAgain: true })).toEqual(['trouble.limit.hintOnlyTool']);
  });

  it('tells a Claude sign-in by whose it is, and always that the chat is kept', () => {
    expect(troubleHintKeysOf(auth)).toEqual(['trouble.auth.hint', 'trouble.auth.kept']);
    expect(troubleHintKeysOf({ ...auth, signInHolder: 'atlas' })).toEqual(['trouble.auth.hintApp', 'trouble.auth.kept']);
    expect(troubleHintKeysOf({ ...auth, signInHolder: 'terminal', failedAgain: true })).toEqual(['trouble.auth.hintTerminal', 'trouble.auth.keptAgain']);
    expect(troubleHintKeysOf({ ...auth, signInHolder: 'computer' })).toEqual(['trouble.auth.hint', 'trouble.auth.kept']);
    expect(troubleTitleKeyOf(auth)).toBe('trouble.auth.titleClaude');
  });

  it('names no button while its own sign-in waits, only that the chat is kept', () => {
    expect(troubleHintKeysOf({ ...auth, signInHolder: 'atlas', signingIn: true })).toEqual(['trouble.auth.kept']);
    expect(troubleHintKeysOf({ ...auth, signingIn: true, failedAgain: true })).toEqual(['trouble.auth.keptAgain']);
  });

  it('keeps the hint of the tool that holds any other sign-in', () => {
    expect(troubleHintKeysOf({ ...auth, authTool: 'codex' })).toEqual(['trouble.auth.hintCodex']);
    expect(troubleHintKeysOf({ ...auth, authTool: 'other' })).toEqual(['trouble.auth.hintOther']);
    expect(troubleTitleKeyOf({ ...auth, authTool: 'codex' })).toBe('trouble.auth.title');
  });

  it('names New chat once a retry met the same trouble, and what a crash kept', () => {
    expect(troubleHintKeysOf({ ...card, trouble: { kind: 'network' } })).toEqual(['trouble.network.hint']);
    expect(troubleHintKeysOf({ ...card, trouble: { kind: 'network' }, failedAgain: true })).toEqual(['trouble.network.hint', 'trouble.again']);
    expect(troubleHintKeysOf({ ...card, trouble: { kind: 'exited' }, begun: true })).toEqual(['trouble.exited.hint', 'trouble.exited.kept']);
    expect(troubleHintKeysOf({ ...card, trouble: null })).toEqual(['trouble.unknown.hint']);
  });

  it('names the buttons by the words on them, in every language', () => {
    for (const { acpChat } of [en, ko, ja, zh]) {
      const { auth: words, retry, again } = acpChat.trouble;
      for (const hint of [words.hint, words.hintTerminal]) {
        expect(hint).toContain(retry);
        expect(hint).toContain(words.signIn);
      }
      expect(words.hintApp).toContain(words.signIn);
      expect(words.keptAgain).toContain(acpChat.newChat);
      expect(again).toContain(acpChat.newChat);
      expect(acpChat.trouble.exited.hint).toContain(retry);
    }
  });

  it('lets a mode trouble name its own way out, however often it came back', () => {
    for (const kind of ['mode', 'modeInNewChat']) {
      expect(troubleHintKeysOf({ ...card, trouble: { kind }, failedAgain: true })).toEqual([`trouble.${kind}.hint`]);
    }
  });
});
