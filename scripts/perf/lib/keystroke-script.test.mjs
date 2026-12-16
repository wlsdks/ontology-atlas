import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { keystrokeScript, typedNames, typingStates } from './keystroke-script.mjs';

describe('typingStates', () => {
  it('shows a compound vowel and a cluster final key by key', () => {
    // dalk (chicken): initial, syllable, first final key, cluster final.
    assert.deepEqual(typingStates('닭'), ['ㄷ', '다', '달', '닭']);
    // gwa: initial, first vowel key, compound vowel.
    assert.deepEqual(typingStates('과'), ['ㄱ', '고', '과']);
  });

  it('shows the next initial as this syllable final before it moves on', () => {
    // ga before na: ga, then gan.
    assert.deepEqual(typingStates('가', '나'), ['ㄱ', '가', '간']);
    // ga before tta: the doubled initial has no final of its own, so nothing is borrowed.
    assert.deepEqual(typingStates('가', '따'), ['ㄱ', '가']);
  });

  it('types any other character as itself', () => {
    assert.deepEqual(typingStates('a'), ['a']);
    assert.deepEqual(typingStates(' '), [' ']);
  });
});

describe('keystrokeScript', () => {
  it('types Latin letter by letter and Hangul state by state, then its initials', () => {
    assert.deepEqual(keystrokeScript(['ab', '한 글']), [
      'a', 'ab',
      'ㅎ', '하', '한', '한 ', '한 ㄱ', '한 그', '한 글',
      'ㅎ', 'ㅎㄱ',
    ]);
  });

  it('types a decomposed name as its composed form', () => {
    assert.deepEqual(keystrokeScript(['가'.normalize('NFD')]), ['ㄱ', '가', 'ㄱ']);
  });
});

describe('typedNames', () => {
  it('types three Latin names, then the first six Hangul names of the vault', () => {
    const vaultNames = ['Map', '가', 'Tree', '나', '다', '라', '마', '바', '사'];
    assert.deepEqual(typedNames(vaultNames), [
      'Order flow review', 'MCP tool server', 'staleness',
      '가', '나', '다', '라', '마', '바',
    ]);
  });
});
