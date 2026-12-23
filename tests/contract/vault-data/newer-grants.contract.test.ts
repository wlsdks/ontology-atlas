import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import type { WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';
import { NEWER_GRANTS, refusedByNewerGrants } from '@/shared/lib/vault-folder/newer-grants';
import { briefingStatus } from '@/views/change-briefing/model/briefing-status';

const GRANTS = readFileSync(join(import.meta.dirname, '../../../src-tauri/src/vault/grants.rs'), 'utf8');

it('reads the reason Rust gives a folder a newer Atlas was granted', () => {
  const detail = /const NEWER_GRANTS: &str = "([^"]+)";/.exec(GRANTS)?.[1];
  expect(detail).toBe(NEWER_GRANTS);
  expect(refusedByNewerGrants(`source-root-not-granted: ${detail}`)).toBe(true);
});

it('reads the status Rust gives a history whose folder a newer Atlas was granted', () => {
  const answers = /fn source_refusal_status\([^]*?\n\}/.exec(GRANTS)?.[0];
  const statuses = [...(answers ?? '').matchAll(/^\s+(?:return )?"([a-z-]+)";?$/gm)].map(([, status]) => status);
  const known = ['unreadable', 'ungranted-newer', 'ungranted'] satisfies WorkStatusSnapshot['status'][];
  expect(statuses).toEqual(known);
  expect(known.map((status) => briefingStatus({ root: '/shop', hasRange: true, error: false, loading: false, data: { status, commits: [] } })))
    .toEqual(['sourceUnavailable', 'sourceUngrantedNewer', 'sourceUngranted']);
});
