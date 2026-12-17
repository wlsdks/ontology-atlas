import { describe, expect, it, vi } from 'vitest';

// Stands in for Rust's key edit; the line endings, BOM and tight bodies it keeps are pinned by
// `a_held_text_gets_one_key_line_and_keeps_its_endings_and_body` in `src-tauri/src/vault/edit/tests.rs`.
const writer = vi.hoisted(() => ({ extra: '' }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-edit', () => ({
  editText: async (text: string, updates: Record<string, string>) => {
    const [[key, value]] = Object.entries(updates) as [[string, string]];
    const line = `${key}: ${value}`;
    const existing = new RegExp(`^${key}:.*$`, 'm');
    const next = existing.test(text) ? text.replace(existing, line) : text.replace(/\n---\n/, `\n${line}\n---\n`);
    return next.replace('kind: capability', `kind: capability${writer.extra}`);
  },
}));

import { applyRecheckReply, markEvidenceChecked, parseRecheckReply, type TakenConcept } from './recheck-apply';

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

const bodyOf = (text: string) => text.slice(text.indexOf('\n---\n', 4) + 5);

describe('marking a document still accurate', () => {
  it('adds one evidence_checked line and leaves every body byte where it was', async () => {
    const marked = (await markEvidenceChecked(DOC, HEAD))!;
    expect(marked).not.toBeNull();
    expect(bodyOf(marked)).toBe(bodyOf(DOC));
    const added = marked.split('\n').filter((line) => !DOC.split('\n').includes(line));
    expect(added).toEqual([`evidence_checked: ${HEAD}`]);
  });

  it('moves an older mark to the new commit and changes nothing else', async () => {
    const older = (await markEvidenceChecked(DOC, 'b'.repeat(40)))!;
    expect(await markEvidenceChecked(older, HEAD)).toBe(await markEvidenceChecked(DOC, HEAD));
  });



  it('refuses a document the writer would change by more than the one line', async () => {
    writer.extra = ' ';
    try {
      expect(await markEvidenceChecked(DOC, HEAD)).toBeNull();
    } finally {
      writer.extra = '';
    }
    expect(await markEvidenceChecked('No frontmatter here.\n', HEAD)).toBeNull();
  });
});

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

  it('changes nothing when the reply cannot be read', async () => {
    expect(await applyRecheckReply({ taken: [concept('capabilities/pay')], reply: 'Looks fine to me.', sourceReads: new Set(), commit: HEAD })).toBeNull();
  });
});
