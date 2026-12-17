import { describe, expect, it } from 'vitest';

import { encodeOpenVaultSnapshot } from './encode-snapshot';
import type { GraphSnapshot } from './open-vault-protocol';
import fixture from './snapshot-fixture.json';

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

describe('encodeOpenVaultSnapshot', () => {
  /** The Rust reader's test (`open_vault/snapshot.rs`) turns the same bytes back into the same names. */
  it('writes the bytes the Rust reader reads for the shared fixture', () => {
    expect(hex(encodeOpenVaultSnapshot(fixture.openId, fixture.snapshot as GraphSnapshot))).toBe(fixture.bytesHex);
  });

  it('writes an empty folder as its header alone', () => {
    const empty: GraphSnapshot = {
      nodeIds: [],
      nodeKinds: [],
      nodeNames: [],
      nodeSummaries: [],
      nodeProjects: [],
      projectIds: [],
      documentKinds: [],
      documentSlugs: [],
      documentPaths: [],
      documentNames: [],
      documentSummaries: [],
      documentTags: [],
      projects: [],
    };
    expect(hex(encodeOpenVaultSnapshot(0, empty))).toBe('04' + '00'.repeat(20));
  });
});
