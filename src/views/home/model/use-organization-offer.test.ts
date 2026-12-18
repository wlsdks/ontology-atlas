import { describe, expect, it } from 'vitest';

import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { heldFolderThroughRust } from '@/tests/helpers/held-folder-through-rust';

import { offersOrganization } from './use-organization-offer';

/** Asks about a folder of these notes, by the shape Rust sends with its rows. */
const offered = async (notes: Record<string, string>) => offersOrganization(contentsOfFolder((await heldFolderThroughRust(notes)).mirror.manifest).shape);

describe('the first card asks whether a folder is an organization only when it is nothing yet', () => {
  it('asks in a folder of plain notes, and in an empty one', async () => {
    expect(await offered({ '2026-11-09-kickoff.md': '# Kickoff\n', 'notes/standup.md': '---\ntitle: Standup\n---\n' })).toBe(true);
    expect(await offered({})).toBe(true);
  });

  it('never asks in a folder with a map document, a wiki, or an organization', async () => {
    expect(await offered({ 'kickoff.md': '', 'project.md': '---\nkind: project\n---\n' })).toBe(false);
    expect(await offered({ 'kickoff.md': '', 'wiki/_template.md': '# Shape\n' })).toBe(false);
    expect(await offered({ 'kickoff.md': '', 'organization/_template.md': '# Shape\n' })).toBe(false);
  });
});
