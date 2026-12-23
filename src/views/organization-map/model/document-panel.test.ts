import { describe, expect, it } from 'vitest';

import type { OverviewAnswer, OverviewClaim, OverviewDocument, OverviewRelation } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import type { VaultManifest } from '@/entities/docs-vault';
import type { OrganizationMapDocument, OrganizationMapLink } from '@/widgets/organization-map';

import { connectionsOf, documentPanelModel, documentsNaming, readableQuote } from './document-panel';

const COMMITMENT = 'organization/commitments/ledger-access';
const ENGINEER = 'organization/roles/engineer';
const FINANCE_LEAD = 'organization/roles/finance-lead';
const LEDGER = 'organization/systems/ledger';

const mapDocument = (slug: string, type: OrganizationMapDocument['type'], title: string): OrganizationMapDocument =>
  ({ slug, type, title, x: 0, y: 0, home: null, notKnown: [], pastDue: false, degree: 1 });
const drawn = new Map([
  mapDocument(COMMITMENT, 'commitment', 'Ledger access'),
  mapDocument(ENGINEER, 'role', 'Engineer'),
  mapDocument(FINANCE_LEAD, 'role', 'Finance lead'),
  mapDocument(LEDGER, 'system', 'Ledger'),
].map((document) => [document.slug, document]));

const PROMISE = 'Finance lead: I will send ledger access by November 15.';
const claim = (quote: string, when = '2026-11-12', basis: OverviewClaim['basis'] = 'said'): OverviewClaim =>
  ({ basis, by: null, when, since: null, until: null, ruledOut: null, source: `sources/${when}.md`, quote, quoteChecked: true });
const answer = (text: string, claims: OverviewClaim[], extra: Partial<OverviewAnswer> = {}): OverviewAnswer =>
  ({ answer: text, to: null, standing: true, retired: null, claims, claimIds: claims.map((held) => held.quote), ...extra });
const relation = (says: string, answers: OverviewAnswer[], one = true): OverviewRelation => ({ says, one, answers });
const overview = (relations: OverviewRelation[], openQuestions = 0): OverviewDocument => ({
  slug: COMMITMENT,
  type: 'commitment',
  title: 'Ledger access',
  summary: '',
  relations,
  openQuestions: Array.from({ length: openQuestions }, (_, index) => ({ text: `Question ${index}`, ask: null })),
  hasReading: false,
});
const link = (from: string, says: string, to: string, bases: OrganizationMapLink['bases'] = ['said']): OrganizationMapLink =>
  ({ from, says, to, bases, differs: false });

/** The commitment the owner looked at: five relations, four of them backed by one sentence. */
const LEDGER_ACCESS = overview([
  relation('promised_by', [answer('Finance lead', [claim(PROMISE)], { to: FINANCE_LEAD })]),
  relation('promised_to', [answer('Engineer', [claim(PROMISE)], { to: ENGINEER })]),
  relation('due', [answer('2026-11-15', [claim(PROMISE)])]),
  relation('state', [
    answer('promised', [claim(PROMISE)]),
    answer('asked', [claim('Engineer: I asked finance for ledger access.')], { standing: false, retired: 'replaced' }),
  ]),
  relation('about', [answer('Ledger', [claim(PROMISE)], { to: LEDGER })]),
]);
const LEDGER_LINES = connectionsOf(COMMITMENT, [
  link(COMMITMENT, 'promised_by', FINANCE_LEAD),
  link(COMMITMENT, 'promised_to', ENGINEER),
  link(COMMITMENT, 'about', LEDGER),
  link(FINANCE_LEAD, 'wanted_by', COMMITMENT),
], drawn);

describe('the map panel of one document', () => {
  it('prints a sentence that backs five claims once, naming the five rows it backs', () => {
    const model = documentPanelModel(LEDGER_ACCESS, LEDGER_LINES);
    expect(model.sources).toHaveLength(1);
    expect(model.sources[0]).toMatchObject({ quote: PROMISE, backs: ['promised_by', 'promised_to', 'due', 'state', 'about'] });
    expect(model.rows.map((row) => row.says)).toEqual(['promised_by', 'promised_to', 'due', 'state', 'about']);
  });

  it('counts a replaced answer on its row and does not list it', () => {
    const state = documentPanelModel(LEDGER_ACCESS, LEDGER_LINES).rows.find((row) => row.says === 'state')!;
    expect(state.answers.map((shown) => shown.text)).toEqual(['promised']);
    expect(state.earlier).toBe(1);
  });

  it('keeps both standing answers when the accounts of a one-answer relation differ', () => {
    const due = relation('due', [answer('2026-11-15', [claim(PROMISE)]), answer('2026-11-18', [claim('Promised again, now by November 18.', '2026-11-20', 'seen')])]);
    const row = documentPanelModel(overview([due]), []).rows[0];
    expect(row.differs).toBe(true);
    expect(row.answers.map((shown) => [shown.text, shown.basis])).toEqual([['2026-11-15', 'said'], ['2026-11-18', 'seen']]);
    // Two standing answers of a relation that takes several are a list, not a difference.
    expect(documentPanelModel(overview([{ ...due, one: false }]), []).rows[0].differs).toBe(false);
  });

  it('gives a linking answer the document at its other end, and lists a leaving line only on its row', () => {
    const model = documentPanelModel(LEDGER_ACCESS, LEDGER_LINES);
    const promisedBy = model.rows.find((row) => row.says === 'promised_by')!;
    expect(promisedBy.answers[0].neighbour?.slug).toBe(FINANCE_LEAD);
    expect(model.rows.find((row) => row.says === 'due')!.answers[0].neighbour).toBeNull();
    // The arriving line keeps its own list; no leaving line is listed twice.
    expect(model.arriving.map((line) => line.neighbour.slug)).toEqual([FINANCE_LEAD]);
    expect(model.rows.flatMap((row) => row.answers).filter((shown) => shown.neighbour)).toHaveLength(3);
  });

  it('shows a leaving line the overview does not name yet as a row of its own', () => {
    const model = documentPanelModel(null, connectionsOf(ENGINEER, [link(ENGINEER, 'reports_to', FINANCE_LEAD)], drawn));
    expect(model.rows).toEqual([{ says: 'reports_to', answers: [{ text: 'Finance lead', answer: FINANCE_LEAD, neighbour: drawn.get(FINANCE_LEAD), basis: 'said', claimIds: null }], differs: false, earlier: 0, ruledOut: null }]);
  });

  it('keeps the three newest of four sentences and counts the one more', () => {
    const facts = ['2026-11-01', '2026-11-03', '2026-11-02', '2026-11-04'].map((when, index) => relation(`fact:fact ${index}`, [answer(`answer ${index}`, [claim(`Sentence ${index}.`, when)])]));
    const model = documentPanelModel(overview(facts, 2), []);
    expect(model.sources.map((source) => source.quote)).toEqual(['Sentence 3.', 'Sentence 1.', 'Sentence 2.']);
    expect(model.moreSources).toBe(1);
    expect(model.openQuestions).toBe(2);
  });
});

describe('a quote as the panel shows it', () => {
  it('shows a Markdown table row as its cells without the pipes, a separator row as nothing, and any other quote as it is', () => {
    expect(readableQuote('| Claims team | Claims lead | approves |')).toBe('Claims team · Claims lead · approves');
    expect(readableQuote('|---|:---:|')).toBe('');
    expect(readableQuote('The lead approves over 100,000.')).toBe('The lead approves over 100,000.');
  });
});

describe('lines arriving at a document', () => {
  it('stands one relation’s arrivals together, in the order each relation first arrives, so its name is said once', () => {
    const lines = [link(ENGINEER, 'uses', LEDGER), link(COMMITMENT, 'about', LEDGER), link(FINANCE_LEAD, 'uses', LEDGER)];
    const model = documentPanelModel(null, connectionsOf(LEDGER, lines, drawn));
    expect(model.arriving.map((line) => [line.link.says, line.neighbour.slug])).toEqual([
      ['uses', ENGINEER],
      ['uses', FINANCE_LEAD],
      ['about', COMMITMENT],
    ]);
  });
});

it('names the documents a removal would leave pointing at nothing: those that answer with it, and those it is the speaker of', () => {
  const said = { ...claim('The ledger is shared.'), by: FINANCE_LEAD };
  const details = new Map([
    [COMMITMENT, LEDGER_ACCESS],
    [LEDGER, { ...overview([relation('state', [answer('shared', [said])])]), slug: LEDGER }],
    [FINANCE_LEAD, { ...overview([]), slug: FINANCE_LEAD }],
  ]);
  expect(documentsNaming(FINANCE_LEAD, details, null).map((document) => document.slug)).toEqual([COMMITMENT, LEDGER]);
  expect(documentsNaming(COMMITMENT, details, null)).toEqual([]);
  // A deliverable that cites it is named too, and a document that does both is counted once.
  const weekly = { slug: 'deliverables/2026-11-25-weekly', title: 'Weekly' } as VaultManifest['docs'][number];
  const folder = { docs: [weekly], backlinkSources: { [COMMITMENT]: [weekly.slug], [FINANCE_LEAD]: [weekly.slug, LEDGER] } };
  expect(documentsNaming(COMMITMENT, details, folder)).toEqual([{ slug: weekly.slug, title: 'Weekly' }]);
  expect(documentsNaming(FINANCE_LEAD, details, folder).map((document) => document.slug)).toEqual([COMMITMENT, LEDGER, weekly.slug]);
});
