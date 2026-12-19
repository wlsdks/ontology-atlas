import { describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) =>
  (await import('@/tests/helpers/text-commands')).textCommandRuntime(importOriginal));

/** A commit the runtime refuses to mark, as a runtime that has gone away would. */
const REFUSED = 'refused';
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-edit', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-edit')>();
  return {
    ...original,
    markEvidenceChecked: (text: string, commit: string) =>
      commit === 'refused' ? Promise.reject(new Error('runtime gone')) : original.markEvidenceChecked(text, commit),
  };
});

import { applyRecheckReply, parseRecheckReply, type TakenConcept } from './recheck-apply';

const HEAD = 'a'.repeat(40);
const DOC = [
  '---',
  'kind: capability',
  'title: Pay an invoice',
  'evidence:',
  '  - src/pay.ts',
  'review_state: accepted',
  'review_mark: 0123456789abcdef',
  '---',
  '',
  'Pays one invoice.',
  '## Includes',
  '- Partial payments   ',
  '',
].join('\n');

const reply = (answers: unknown) => `Checked.\n\n\`\`\`json\n${JSON.stringify({ answers })}\n\`\`\`\n`;

function concept(slug: string, overrides: Partial<TakenConcept> = {}): TakenConcept {
  return { slug, path: `${slug}.md`, text: DOC, files: [{ path: 'src/pay.ts', cut: false }], basis: `c1 src/pay.ts@c2`, ...overrides };
}

describe('reading the reply', () => {
  it('takes the last fenced JSON block and drops an answer with no slug or an unknown verdict', () => {
    const text = `${reply([{ slug: 'old', verdict: 'accurate' }])}\nThen:\n${reply([
      { slug: 'capabilities/pay', verdict: 'accurate' },
      { slug: 'capabilities/ship', verdict: 'probably' },
      { verdict: 'outdated' },
    ])}`;
    expect(parseRecheckReply(text)).toEqual([{ slug: 'capabilities/pay', verdict: 'accurate', reason: '', passage: '' }]);
  });

  it('is unreadable without a block, with broken JSON, or without an answers list', () => {
    expect(parseRecheckReply('All accurate.')).toBeNull();
    expect(parseRecheckReply('```json\n{"answers": [\n```')).toBeNull();
    expect(parseRecheckReply('```json\n{"verdicts": []}\n```')).toBeNull();
    expect(parseRecheckReply(null)).toBeNull();
  });
});

describe('settling a run from the reply', () => {
  it('marks only accurate concepts of the run, keeps the reason of the rest, and counts answers about others', async () => {
    const applied = (await applyRecheckReply({
      taken: [concept('capabilities/pay'), concept('capabilities/ship'), concept('capabilities/refund'), concept('capabilities/void')],
      reply: reply([
        { slug: 'capabilities/pay', verdict: 'accurate' },
        { slug: 'capabilities/ship', verdict: 'outdated', reason: 'Ships twice now', passage: 'Pays one invoice.' },
        { slug: 'capabilities/refund', verdict: 'unsure', reason: 'The handler moved' },
        { slug: 'domains/billing', verdict: 'accurate' },
        { slug: 'capabilities/pay', verdict: 'accurate' },
      ]),
      sourceReads: new Set(),
      commit: HEAD,
    }))!;
    expect(applied.marks.map((mark) => mark.path)).toEqual(['capabilities/pay.md']);
    expect(applied.marks[0]!.before).toBe(DOC);
    // One added line; every other byte of the document stays.
    expect(applied.marks[0]!.after).toBe(DOC.replace('\n---\n\nPays', `\nevidence_checked: ${HEAD}\n---\n\nPays`));
    expect(applied.ignored).toBe(1);
    expect(applied.concepts.map(({ slug, outcome, leftReason, reason }) => ({ slug, outcome, leftReason, reason }))).toEqual([
      { slug: 'capabilities/pay', outcome: 'accurate', leftReason: undefined, reason: undefined },
      { slug: 'capabilities/ship', outcome: 'outdated', leftReason: undefined, reason: 'Ships twice now' },
      { slug: 'capabilities/refund', outcome: 'left', leftReason: 'cannot-tell', reason: 'The handler moved' },
      { slug: 'capabilities/void', outcome: 'left', leftReason: 'no-answer', reason: undefined },
    ]);
  });

  it('takes no answer for a concept the reply answers two ways', async () => {
    const applied = (await applyRecheckReply({
      taken: [concept('capabilities/pay')],
      reply: reply([
        { slug: 'capabilities/pay', verdict: 'accurate' },
        { slug: 'capabilities/pay', verdict: 'outdated', reason: 'Pays twice' },
      ]),
      sourceReads: new Set(),
      commit: HEAD,
    }))!;
    expect(applied.marks).toEqual([]);
    expect(applied.concepts[0]).toMatchObject({ outcome: 'left', leftReason: 'no-answer' });
  });

  it('takes "accurate" on a cut diff only when the agent read that file', async () => {
    const taken = [concept('capabilities/pay', { files: [{ path: 'src/pay.ts', cut: true }] })];
    const answer = reply([{ slug: 'capabilities/pay', verdict: 'accurate' }]);
    const unread = (await applyRecheckReply({ taken, reply: answer, sourceReads: new Set(['src/other.ts']), commit: HEAD }))!;
    expect(unread.marks).toEqual([]);
    expect(unread.concepts[0]).toMatchObject({ outcome: 'left', leftReason: 'cut-unread', leftPath: 'src/pay.ts' });
    const read = (await applyRecheckReply({ taken, reply: answer, sourceReads: new Set(['src/pay.ts']), commit: HEAD }))!;
    expect(read.concepts[0]!.outcome).toBe('accurate');
  });

  it('leaves an "accurate" concept with its reason when the mark cannot be written', async () => {
    const taken = [concept('capabilities/pay')];
    const answer = reply([{ slug: 'capabilities/pay', verdict: 'accurate' }]);
    const applied = (await applyRecheckReply({ taken, reply: answer, sourceReads: new Set(), commit: REFUSED }))!;
    expect(applied.marks).toEqual([]);
    expect(applied.concepts[0]).toMatchObject({ outcome: 'left', leftReason: 'mark-failed' });
  });

  it('changes nothing when the reply cannot be read', async () => {
    expect(await applyRecheckReply({ taken: [concept('capabilities/pay')], reply: 'Looks fine to me.', sourceReads: new Set(), commit: HEAD })).toBeNull();
  });
});
