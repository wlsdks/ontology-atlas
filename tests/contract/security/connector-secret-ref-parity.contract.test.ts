import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { connectorSecretRef } from '@/shared/lib/connectors/connector-record';

/** Rust checks the reference before it names a keychain account, so another shape would have every save refused. */
const rust = readFileSync(
  join(process.cwd(), 'src-tauri/crates/agent-setup/src/connectors/secrets.rs'),
  'utf-8',
);

describe('a secret of a connector is named the same on both sides', () => {
  it('agrees on the reference format the keychain account is built from', () => {
    // Rust's validator: `connector` · id · variable, three colon-separated parts.
    expect(rust).toContain('matches!(parts.next(), Some("connector"))');
    expect(connectorSecretRef('c1', 'NOTION_TOKEN').split(':')).toEqual(['connector', 'c1', 'NOTION_TOKEN']);
  });
});
