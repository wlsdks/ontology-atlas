import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en/failures.json';
import { codedFailure, CodedFailure, failureCodeOf, failureCopy, failureDetailOf } from './failure-code';

const catalogue: Record<string, string> = en;
const lookup = (code: string) => catalogue[code];
const FALLBACK = 'The screen says this.';

describe('failure codes — the throw names the failure, the screen owns the sentence', () => {
  it('carries the code as a field and keeps the English on detail', () => {
    const failure = codedFailure('answer-history-unreadable', 'thread="dispute-records"');
    expect(failure).toBeInstanceOf(CodedFailure);
    expect(failureCodeOf(failure)).toBe('answer-history-unreadable');
    expect(failureDetailOf(failure)).toBe('thread="dispute-records"');
    // `message` still says something to a stack trace, and nothing to a screen.
    expect(failure.message).toBe('answer-history-unreadable: thread="dispute-records"');
  });

  it('treats an empty detail as no detail rather than as an empty sentence', () => {
    expect(codedFailure('app-required').detail).toBeNull();
    expect(codedFailure('app-required', '   ').detail).toBeNull();
    expect(codedFailure('app-required').message).toBe('app-required');
  });

  it.each([
    ['Operation not permitted (os error 1)', 'permission-denied'],
    ['EACCES: permission denied, open /x', 'permission-denied'],
    ['No such file or directory (os error 2)', 'target-missing'],
    ['A requested file or directory could not be found', 'target-missing'],
    ['EEXIST: file already exists', 'already-exists'],
    ['stream did not contain valid UTF-8', 'not-utf8'],
  ])('reads the operating system\'s own wording: %s', (text, code) => {
    // These are not ours to re-mint, so the signature tables recognise them instead.
    expect(failureCodeOf(new Error(text))).toBe(code);
    expect(failureCodeOf(text)).toBe(code);
  });

  it('recognises a DOMException by name, which carries no errno', () => {
    const thrown = new Error('the browser said so');
    thrown.name = 'NotFoundError';
    expect(failureCodeOf(thrown)).toBe('target-missing');
  });

  it('returns no code for a failure nothing recognised, so the screen uses its own sentence', () => {
    expect(failureCodeOf(new Error('ENOSPC: no space left on device'))).toBeNull();
    expect(failureCodeOf(undefined)).toBeNull();
    expect(failureCodeOf({})).toBeNull();
    // A whole sentence is not a code, even though it is a string.
    expect(failureCodeOf('The retained question or its history cannot be read.')).toBeNull();
  });

  it('accepts a code a hook already stored, so one lookup serves both', () => {
    // `actionError` holds a code; a raw rejection holds an Error. Both arrive here.
    expect(failureCodeOf('app-required')).toBe('app-required');
    expect(failureCodeOf('')).toBeNull();
  });

  it('keeps a Tauri Err(String) rejection readable as detail', () => {
    // Tauri rejects with the bare string, not an Error (`error-message.ts`).
    expect(failureDetailOf('canonicalize failed (os error 2)')).toBe('canonicalize failed (os error 2)');
    expect(failureDetailOf(new Error('  '))).toBeNull();
  });
});

describe('failureCopy — one reading for every failure', () => {
  it('reads a code that carries a detail, and keeps the detail apart', () => {
    expect(failureCopy('request-too-large: 262144', FALLBACK, lookup)).toEqual({
      sentence: catalogue['request-too-large'],
      code: 'request-too-large',
      detail: '262144',
    });
  });

  it('lets a known code win over the OS wording its detail quotes', () => {
    expect(failureCopy('vault-path-missing: No such file or directory (os error 2)', FALLBACK, lookup)).toMatchObject({
      sentence: catalogue['vault-path-missing'],
      code: 'vault-path-missing',
    });
  });

  it('reads OS wording with no code by its signature', () => {
    expect(failureCopy('No such file or directory (os error 2)', FALLBACK, lookup)).toMatchObject({
      sentence: catalogue['target-missing'],
      code: 'target-missing',
    });
  });

  it.each([
    ['an unknown code', 'made-up: x'],
    ['an English sentence', 'The bundled helper could not be reached.'],
    ['an Error with an unknown code', new Error('made-up: x')],
    ['nothing at all', null],
    ['an undefined failure', undefined],
  ])('shows the screen\'s own sentence for %s, never the input', (_, error) => {
    const read = failureCopy(error, FALLBACK, lookup);
    expect(read.sentence).toBe(FALLBACK);
    expect(read.code).toBeNull();
    expect(read.detail).toBe(error instanceof Error ? error.message : (error ?? null));
  });

  /** Git, npm and a model runner word their own failures, and those words are not about the file Atlas touched. */
  it.each([
    ["fatal: Unable to create '/a/.git/index.lock': File exists", 'already-exists'],
    ['npm error EACCES: permission denied, mkdir /a', 'permission-denied'],
    ["fatal: pathspec 'x' No such file or directory", 'target-missing'],
  ])('shows the screen\'s own sentence for another program\'s words: %s', (text, readAsAtlas) => {
    expect(failureCopy(text, FALLBACK, lookup).code).toBe(readAsAtlas);
    expect(failureCopy(text, FALLBACK, lookup, 'other-program')).toEqual({ sentence: FALLBACK, code: null, detail: text });
  });

  it('still reads a known code in another program\'s text', () => {
    expect(failureCopy('git-timeout: x', FALLBACK, lookup, 'other-program')).toEqual({ sentence: catalogue['git-timeout'], code: 'git-timeout', detail: 'x' });
  });

  it('claims no change was avoided when a file read is refused', () => {
    const read = failureCopy('Permission denied (os error 13)', FALLBACK, lookup);
    expect(read.code).toBe('permission-denied');
    expect(read.sentence).not.toMatch(/nothing changed|refused the write/i);
  });

  it('reads a code minted in TypeScript through the same catalogue', () => {
    expect(failureCopy(codedFailure('app-required'), FALLBACK, lookup)).toEqual({
      sentence: catalogue['app-required'],
      code: 'app-required',
      detail: null,
    });
  });
});
