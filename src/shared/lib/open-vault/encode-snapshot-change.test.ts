import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { encodeOpenVaultChange, type GraphSnapshotChange } from './encode-snapshot-change';

const FIXTURE = new URL('./snapshot-fixture.json', import.meta.url);
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

describe('encodeOpenVaultChange', () => {
  /**
   * The Rust reader's test (`open_vault/snapshot.rs`) turns the same bytes, on the fixture's snapshot,
   * into the snapshot `after`. After a format change, `OPEN_VAULT_WRITE_FIXTURE=1` writes them anew.
   */
  it('writes the bytes the Rust reader reads for the shared fixture', () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
      change: { base: { openId: number; revision: number }; change: GraphSnapshotChange; bytesHex: string };
    };
    const written = hex(encodeOpenVaultChange(fixture.change.base, fixture.change.change));
    if (process.env.OPEN_VAULT_WRITE_FIXTURE) {
      fixture.change.bytesHex = written;
      const ascii = JSON.stringify(fixture, null, 2).replace(/[\u0080-￿]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);
      writeFileSync(FIXTURE, `${ascii}\n`);
    }
    expect(written).toBe(fixture.change.bytesHex);
  });

  it('keeps every byte of a change longer than its first buffer', () => {
    const summary = '정산'.repeat(2_000);
    const bytes = encodeOpenVaultChange(
      { openId: 1, revision: 1 },
      { projectIds: [], concepts: [{ position: 0, removed: 0, rows: [{ kind: 'domain', id: 'a', names: [], summary, projects: [] }] }], documents: [], projects: [] },
    );
    expect(new TextDecoder().decode(bytes.subarray(-4 - 12_000, -4))).toBe(summary);
  });
});
