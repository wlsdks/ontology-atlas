import { describe, expect, it } from 'vitest';

import type { OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import type { OrganizationMapDocument, UnitSigns } from '@/widgets/organization-map';

import { splitPlace } from './place-split';
import { listHeights, sheetLists } from './sheet-lists';

const document = (slug: string, type: string, home: string | null, parent: string | null = null) =>
  ({ slug, type, title: slug, home, unit: type === 'unit' ? { parent } : null }) as unknown as OrganizationMapDocument;
const DOCUMENTS = new Map([
  document('top', 'unit', null), document('sales', 'unit', null, 'top'), document('north', 'unit', null, 'sales'), document('south', 'unit', null, 'sales'),
  document('sales-head', 'role', 'sales'), document('limit', 'decision', 'north'), document('rate', 'decision', 'south'),
  document('file', 'commitment', 'north'), document('list', 'commitment', 'south'),
].map((each) => [each.slug, each]));
const claim = (when: string) => ({ basis: 'seen', by: null, when, since: null, until: null, ruledOut: null, source: 's.md', quote: when, quoteChecked: true });
const answer = (to: string, standing = true) => ({ answer: to, to, standing, retired: null, claims: [claim('2026-12-01'), claim('2026-12-05')], claimIds: [] });
const DETAILS = new Map([
  { slug: 'limit', relations: [{ says: 'decided_by', one: true, answers: [answer('north'), answer('south'), answer('old', false)] }] },
  { slug: 'file', relations: [{ says: 'promised_by', one: true, answers: [answer('north')] }, { says: 'promised_to', one: true, answers: [answer('south')] }] },
].map((each) => [each.slug, each as unknown as OverviewDocument]));
const SIGNS = new Map<string, UnitSigns>(['top', 'sales', 'north', 'south'].map((slug) => [slug, { differs: false, pastDue: false, isUnknown: true }]));
const ORDER = ['south', 'north', 'sales'];
const lists = (accountsDiffer: { slug: string; says: string; between: string[] }[], pastDue: { slug: string; due: string; state: null }[]) =>
  sheetLists({ documents: DOCUMENTS, details: DETAILS, accountsDiffer, pastDue, signs: SIGNS, orderOf: (slug) => ORDER.indexOf(slug), today: '2026-12-31' });

describe('the lists beside the sheet', () => {
  it('lists what differs in the order the sheet is read, with the standing answers and their newest claim', () => {
    const { differing, areAllDecisions, unknown } = lists([{ slug: 'limit', says: 'decided_by', between: [] }, { slug: 'rate', says: 'decided_by', between: [] }], []);
    expect(differing.map((row) => row.slug)).toEqual(['rate', 'limit']);
    expect(differing[1].accounts.map((account) => [account.slug, account.claim?.when])).toEqual([['north', '2026-12-05'], ['south', '2026-12-05']]);
    expect(areAllDecisions).toBe(true);
    expect(unknown.count).toBe(0);
  });

  it('lists the promise that is most days late first, with who promised whom', () => {
    const { late } = lists([], [{ slug: 'file', due: '2026-12-20', state: null }, { slug: 'list', due: '2026-12-01', state: null }]);
    expect(late.map((row) => [row.slug, row.daysLate, row.from, row.to])).toEqual([['list', 30, null, null], ['file', 11, 'north', 'south']]);
  });

  it('says whom to ask first while nothing differs and nothing is late', () => {
    expect(lists([], []).unknown).toEqual({ count: 3, rows: [{ unit: 'sales', seat: 'sales-head', title: 'sales-head', count: 3 }] });
  });

  it('ends every list but the last in the middle of a row, and gives a short one no more than it fills', () => {
    const [first, last] = listHeights(900, [19, 11], 48, 8);
    expect((first / 48) % 1).toBe(0.5);
    expect(first + last).toBe(900);
    expect(listHeights(900, [2, 11], 48, 8)[0]).toBe(2 * 48 + 8);
  });

  it('keeps the headings of the lists under a description that takes their room', () => {
    expect(splitPlace(900, 400, 2, 1)).toEqual({ card: 400, lists: 492, areListsCollapsed: false });
    const tight = splitPlace(600, 560, 2, 1);
    expect(tight.areListsCollapsed).toBe(true);
    expect(tight.card + tight.lists + 8).toBe(600);
  });
});
