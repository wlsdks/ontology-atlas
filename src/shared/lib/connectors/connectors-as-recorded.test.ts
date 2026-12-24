import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { deserializeConnectorState, looksLikeSecretKey } from './connector-record';

/** What this parser answered over real shapes, for the Rust one that takes its place. */
const recorded = JSON.parse(readFileSync('src-tauri/crates/vault-records/src/fixtures/connectors-as-the-page-read-them.json', 'utf8')) as {
  reads: { case: string; text: string; told: unknown }[];
  credentialNames: [string, boolean][];
};

describe('the recorded answers', () => {
  it.each(recorded.reads)('$case', ({ text, told }) => {
    expect(deserializeConnectorState(text)).toEqual(told);
  });

  it.each(recorded.credentialNames)('whether %j names a credential', (name, isOne) => {
    expect(looksLikeSecretKey(name)).toBe(isOne);
  });
});
