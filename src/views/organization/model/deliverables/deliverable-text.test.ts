import { describe, expect, it } from 'vitest';

import type { Deliverable } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import scope from '../../../../../src-tauri/crates/organization-documents/tests/fixtures/deliverable-2026-11-20-scope.json';
import weekly from '../../../../../src-tauri/crates/organization-documents/tests/fixtures/deliverable-2026-11-25-weekly.json';
import { deliverableMarkdown, linesHoldingCopy, nextDeliverablePath } from './deliverable-text';

const WEEKLY = weekly as Deliverable;
const SCOPE = scope as Deliverable;

describe('nextDeliverablePath', () => {
  it('names the file by today and the kind, and numbers it when the name is taken', () => {
    expect(nextDeliverablePath('scope', '2026-12-04', [])).toBe('deliverables/2026-12-04-scope.md');
    expect(nextDeliverablePath('scope', '2026-12-04', ['deliverables/2026-12-04-scope.md', 'deliverables/2026-12-04-scope-2.md'])).toBe('deliverables/2026-12-04-scope-3.md');
    expect(nextDeliverablePath('weekly', '2026-12-04', ['deliverables/2026-12-04-scope.md'])).toBe('deliverables/2026-12-04-weekly.md');
  });
});

describe('the copy', () => {
  it('holds no citation and no ## Mine, and keeps every section heading in order', () => {
    const copied = deliverableMarkdown(WEEKLY);
    expect(copied).not.toContain('[[');
    expect(copied).not.toContain('## Mine');
    expect(copied.startsWith(`# ${WEEKLY.title}\n\n## ${WEEKLY.sections[0]!.heading}\n\n- ${WEEKLY.sections[0]!.lines[0]!.text}\n`)).toBe(true);
    expect([...copied.matchAll(/^## (.+)$/gm)].map((match) => match[1])).toEqual(WEEKLY.sections.map((section) => section.heading));
  });

  it("is held for a weekly update with a line that carries a speaker's words, and not for a note to the product team with the same line", () => {
    const held = linesHoldingCopy(WEEKLY);
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((line) => line.carriesSpeakerWords)).toBe(true);
    expect(linesHoldingCopy({ ...WEEKLY, type: 'field-note' })).toEqual([]);
    expect(linesHoldingCopy(SCOPE)).toEqual([]);
  });
});
