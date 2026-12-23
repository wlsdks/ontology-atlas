import { describe, expect, it } from 'vitest';

import type { OrganizationMapDocument } from '@/widgets/organization-map';

import { withoutUnreadHolders } from './unread-holders';

const subtree = { unit: 0, role: 0, system: 0, work: 0, decision: 0, commitment: 0, goal: 0 };
const at = (slug: string, home: string | null, notKnown: string[]): OrganizationMapDocument => ({ slug, type: 'decision', title: slug, x: 0, y: 0, home, notKnown, pastDue: false, degree: 0 });
const unit = (slug: string, parent: string | null, notKnown: number): OrganizationMapDocument => ({ ...at(slug, parent, []), type: 'unit', unit: { parent, subtree, differs: 0, notKnown, pastDue: 0 } });

describe('the Not known yet mark beside a file that could not be read', () => {
  const documents = [unit('office', null, 3), unit('team', 'office', 2), at('refunds', 'team', ['decided_by']), at('vendor', 'team', ['decided_by']), at('ledger', 'office', ['owned_by', 'state'])];

  it('leaves the document whose holder is that file, and the count of every unit above it', () => {
    const shown = new Map(withoutUnreadHolders(documents, new Set(['refunds'])).map((document) => [document.slug, document]));
    expect(shown.get('refunds')?.notKnown).toEqual([]);
    expect(shown.get('vendor')?.notKnown).toEqual(['decided_by']);
    expect([shown.get('team')?.unit?.notKnown, shown.get('office')?.unit?.notKnown]).toEqual([1, 2]);
  });

  it('keeps what else is not known of it, still counted, and the same array when nothing changes', () => {
    const shown = withoutUnreadHolders(documents, new Set(['ledger']));
    expect(shown[4]?.notKnown).toEqual(['state']);
    expect(shown[0]?.unit?.notKnown).toBe(3);
    expect(withoutUnreadHolders(documents, new Set())).toBe(documents);
  });
});
