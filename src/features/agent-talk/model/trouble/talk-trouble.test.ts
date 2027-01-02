import { describe, expect, it } from 'vitest';

import { wordsOfFailure } from '../talk/standing-of-talk';
import { readTalkTrouble } from './talk-trouble';

/**
 * Tested against measured strings only — tuned to an invented error, it would fail to recognize a
 * real one.
 */
describe('translating errors: translates only what is known and folds the original when not', () => {
  it('recognizes a lapsed login (exactly as measured 2026-08-16)', () => {
    const raw =
      '{"code":-32603,"message":"Internal error: Failed to authenticate: OAuth session expired and could not be refreshed","data":{"errorKind":"authentication_failed"}}';
    expect(readTalkTrouble(raw).kind).toBe('auth');
    // The original is never discarded — it is folded away and shown under "details".
    expect(readTalkTrouble(raw).detail).toContain('authentication_failed');
  });

  it('reads a different sentence from another tool into the same branch', () => {
    expect(readTalkTrouble('Authentication required').kind).toBe('auth');
    expect(readTalkTrouble('Error: unauthorized (401)').kind).toBe('auth');
  });

  it('names a model the account lacks, as Atlas and as Codex word it', () => {
    expect(readTalkTrouble(wordsOfFailure('no-such-model')).kind).toBe('model');
    expect(readTalkTrouble("The 'gpt-6-astra' model is not supported when using Codex with a ChatGPT account.").kind).toBe('model');
  });

  it('names a folder that left the list by what the panel says of it', () => {
    expect(readTalkTrouble(wordsOfFailure('folder-left-the-list')).kind).toBe('folderLeft');
  });

  it('**invents nothing** for what it could not recognize', () => {
    const raw = 'Error: something we have never seen';
    expect(readTalkTrouble(raw)).toEqual({ kind: 'unknown', detail: raw });
  });

  it('reads it as auth even when other words mix into an auth problem, since that is the work to do', () => {
    expect(readTalkTrouble('network error: oauth token refresh failed').kind).toBe('auth');
  });
});

describe('a tool that ran out of plan', () => {
  it('is named as a limit, not a generic problem, so the retry is not pressed into a wall', () => {
    const raw = '{"code":-32603,"message":"Internal error: You\'ve hit your session limit · resets 1am (Asia/Seoul)","data":{"errorKind":"rate_limit"}}';
    expect(readTalkTrouble(raw).kind).toBe('limit');
    expect(readTalkTrouble('429 Too Many Requests').kind).toBe('limit');
    const codex = '{"code":-32603,"message":"Internal error","data":{"message":"You\'ve hit your usage limit. Visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at Sep 12th, 2026 1:07 PM.","codexErrorInfo":"usageLimitExceeded"}}';
    expect(readTalkTrouble(codex).kind).toBe('limit');
    // The limit is read before the other kinds: it is the most specific fact about what the
    // person can do next, and the message names the hour it lifts.
  });
});
