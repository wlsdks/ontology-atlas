import { describe, expect, it } from 'vitest';

import type { SetupPhase, SetupPlan } from '@/features/agent-setup';

import type { ChatLane } from './agent-paths';
import { ownSignInStateOf } from './chat-state';

const lane = (reason: ChatLane['reason'], action: ChatLane['action'] = null): ChatLane => ({ state: 'none', reason, action });
const READY = lane('ready', 'chat');
const UNCONFIRMED = lane('loginUnconfirmed', 'chat');
const SIGNED_OUT = lane('signIn', 'setUp');
const ABSENT = lane('install', 'setUp');
const plan = (facts: Partial<SetupPlan['facts']> = {}) =>
  ({ facts: { program: true, runtime: 'found', signIn: 'app', ...facts }, steps: [] }) as unknown as SetupPlan;
const FAILURE = { code: 'installFailed', detail: 'x' } as const;

describe('where a chat that signs in for itself stands', () => {
  it.each<[string, SetupPhase, SetupPlan | null, ChatLane, string]>([
    ['the plan is newer than the list after a sign-in', { kind: 'ready' }, plan(), SIGNED_OUT, 'signedIn'],
    ['and after a sign-out', { kind: 'signIn' }, plan(), READY, 'signedOut'],
    ['a tool that gave no answer is not called signed out', { kind: 'signIn' }, plan(), UNCONFIRMED, 'unconfirmed'],
    ['the connector alone comes with the first chat', { kind: 'offer' }, plan(), READY, 'signedIn'],
    ['and is not called missing before the list answered', { kind: 'offer' }, plan(), lane('checking'), 'asking'],
    ['a missing program is said before the list answered', { kind: 'offer' }, plan({ program: false }), lane('checking'), 'toInstall'],
    ['the list answers before the plan', { kind: 'checking' }, null, READY, 'signedIn'],
    ['nothing is said while both are asked', { kind: 'checking' }, null, lane('checking'), 'asking'],
    ['nor an install before the plan names it', { kind: 'checking' }, null, ABSENT, 'asking'],
    ['a browser, or a computer Atlas has no program for', { kind: 'unsupported' }, null, ABSENT, 'unsupported'],
    ['a chat still opens there with one of their own', { kind: 'unsupported' }, null, READY, 'signedIn'],
    ['what stood stays while something is taken away', { kind: 'removing' }, plan(), READY, 'signedIn'],
  ])('%s', (_, phase, read, from, state) => {
    expect(ownSignInStateOf(phase, read, from).kind).toBe(state);
  });

  it('says that Node.js is what is missing only when the program is here', () => {
    expect(ownSignInStateOf({ kind: 'offer' }, plan({ runtime: 'missing' as never }), ABSENT)).toEqual({ kind: 'toInstall', reason: 'needsNode' });
    expect(ownSignInStateOf({ kind: 'offer' }, plan({ program: false, runtime: 'missing' as never }), ABSENT)).toEqual({ kind: 'toInstall', reason: 'install' });
  });

  it('tells of an install that failed while nobody looked, unless a chat opens anyway', () => {
    expect(ownSignInStateOf({ kind: 'offer' }, plan({ program: false }), ABSENT, FAILURE)).toEqual({ kind: 'failed', error: FAILURE });
    expect(ownSignInStateOf({ kind: 'offer' }, plan(), READY, FAILURE).kind).toBe('signedIn');
  });
});
