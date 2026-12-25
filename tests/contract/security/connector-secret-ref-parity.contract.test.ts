import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { connectorSecretRef } from '@/shared/lib/connectors/connector-record';
import { ACP_SECRET_REF_KEY } from '@/shared/lib/connectors/tauri-connector-secrets';

/**
 * One literal has to mean the same thing on both sides of the Tauri boundary, and neither side can
 * see the other.
 *
 * The WebView writes `{"name":"NOTION_TOKEN","__atlasSecretRef":"connector:c1:NOTION_TOKEN"}` into
 * the outgoing `session/new`; Rust swaps that object for `{"name":…,"value":…}` on the way out. If
 * the two spellings drifted, nothing would fail loudly: the marker would travel to the agent
 * untouched, the connector would start with the literal string `connector:c1:NOTION_TOKEN` where
 * its token belongs, and every call it made would be refused by a service that has no idea why.
 *
 * The reference **format** is pinned here too, because Rust validates it before it becomes a
 * keychain account name — a TypeScript builder that produced a different shape would have every
 * save rejected as invalid.
 */

const rust = readFileSync(
  join(process.cwd(), 'src-tauri/crates/agent-hosting/src/connectors/secrets.rs'),
  'utf-8',
);

describe('the connector secret marker means the same on both sides', () => {
  it('spells the marker key identically in TypeScript and Rust', () => {
    const declared = /pub\(crate\) const SECRET_REF_KEY: &str = "([^"]+)";/.exec(rust);
    expect(declared?.[1]).toBe(ACP_SECRET_REF_KEY);
  });

  it('agrees on the reference format the keychain account is built from', () => {
    // Rust's validator: `connector` · id · variable, three colon-separated parts.
    expect(rust).toContain('matches!(parts.next(), Some("connector"))');
    expect(connectorSecretRef('c1', 'NOTION_TOKEN').split(':')).toEqual(['connector', 'c1', 'NOTION_TOKEN']);
  });
});
