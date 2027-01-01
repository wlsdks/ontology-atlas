import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en/failures.json';
import ko from '../../../../messages/ko/failures.json';
import { errorRepair, knownTurnFailure, providerDetailOf } from './turn-error';

describe('providerDetailOf', () => {
  it('returns the provider sentence the notice carries in brackets', () => {
    expect(providerDetailOf('Something went wrong. (The server had an error.)', 'Something went wrong.')).toBe('The server had an error.');
  });

  it('returns nothing when the notice is the sentence alone', () => {
    expect(providerDetailOf('Something went wrong.', 'Something went wrong.')).toBeNull();
  });
});

describe('errorRepair', () => {
  it.each([
    ['rejected', 'openModels'],
    ['cloud-model', 'openModels'],
    ['key-unreadable', 'openModels'],
    ['model-invalid', 'openModels'],
    ['model-unknown', 'openModels'],
    ['model-without-tools', 'openModels'],
    ['rate-limited', 'askAgain'],
    ['network-failed', 'askAgain'],
    ['provider-error', 'askAgain'],
    ['answer-unrecorded', 'askAgain'],
    ['model-stopped', 'askAgain'],
  ] as const)('repairs %s by %s', (code, repair) => {
    expect(errorRepair(code)).toBe(repair);
  });
});

describe('knownTurnFailure', () => {
  it.each([
    ['en', en],
    ['ko', ko],
  ] as const)('reads the app\'s refusal of a turn as its sentence in %s, the detail apart', (_, catalogue: Record<string, string>) => {
    const lookup = (code: string) => catalogue[code];
    expect(knownTurnFailure('failed', 'agent-turn-running', lookup)).toEqual({ sentence: catalogue['agent-turn-running'], code: 'agent-turn-running', detail: null });
    expect(knownTurnFailure('failed', 'request-too-large: 262144', lookup)).toEqual({ sentence: catalogue['request-too-large'], code: 'request-too-large', detail: '262144' });
  });

  it('leaves the card\'s own hint for a refusal the catalogue does not know, and for other errors', () => {
    const lookup = (code: string) => (en as Record<string, string>)[code];
    expect(knownTurnFailure('failed', 'runner bridge died', lookup)).toBeNull();
    expect(knownTurnFailure('failed', null, lookup)).toBeNull();
    expect(knownTurnFailure('timed-out', 'request-too-large: 262144', lookup)).toBeNull();
  });

  it.each([
    'open /Users/me/models/x.gguf: no such file or directory',
    'Permission denied (os error 13) reading /Users/me/models',
  ])('leaves a model service\'s own words that look like an OS failure to the card: %s', (detail) => {
    const lookup = (code: string) => (en as Record<string, string>)[code];
    expect(knownTurnFailure('failed', detail, lookup)).toBeNull();
  });
});
