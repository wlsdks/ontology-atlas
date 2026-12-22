import { describe, expect, it } from 'vitest';

import { authoredParts, authoredWords } from './authored-text';

describe('authoredWords', () => {
  it.each([
    ['The server is `ontology-atlas-mcp`, built from `src-tauri`.', 'The server is ontology-atlas-mcp, built from src-tauri.'],
    ['Reads [[capabilities/checkout|Checkout]] and [[elements/guard#why]].', 'Reads Checkout and guard.'],
    ['See [the policy](./policy.md) **before** *any* _write_.', 'See the policy before any write.'],
    ['**검증**은 먼저 한다.', '검증은 먼저 한다.'],
    ['*도메인*은 _경계_를 정한다.', '도메인은 경계를 정한다.'],
    ['Walks src/**/*.ts, docs/* and 2 * 3 * 4.', 'Walks src/**/*.ts, docs/* and 2 * 3 * 4.'],
    ['Calls validate_vault, __init__ and _private.', 'Calls validate_vault, __init__ and _private.'],
    ['Keeps `**kwargs` and `[a](b)` as written.', 'Keeps **kwargs and [a](b) as written.'],
    ['An open ` stays.', 'An open ` stays.'],
  ])('%s', (raw, words) => {
    expect(authoredWords(raw)).toBe(words);
  });

  it('sets names apart from words', () => {
    expect(authoredParts('Run `pnpm build` first.')).toEqual([
      { code: false, text: 'Run ' },
      { code: true, text: 'pnpm build' },
      { code: false, text: ' first.' },
    ]);
  });
});
