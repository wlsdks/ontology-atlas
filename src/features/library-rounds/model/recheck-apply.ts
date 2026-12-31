import type { RecheckConcept } from '@/entities/library-round';
import { cutText } from '@/shared/lib/cut-text';
import { markEvidenceChecked } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';

import { lastJsonBlock } from './last-json-block';
import { acceptableEdits, type ProposedEdit } from './recheck-edits';

/**
 * What Atlas does with a recheck agent's reply. The agent holds no write tool; this decides what
 * a run changes: one `evidence_checked` line in each document the reply calls still accurate, and
 * nothing else. A correction it proposes is kept for a person to accept. The document always comes from the run's own list, never from the reply.
 */

const REASON_MAX_CHARS = 400;

/** A concept the run sent: its document as read and what changed in each cited file. */
export interface TakenConcept {
  slug: string;
  /** Vault-relative document. */
  path: string;
  text: string;
  files: readonly { path: string; cut: boolean }[];
  basis: string;
  source: string | null;
  comparedFrom: string | null;
  /** The files of its own repository the agent read. */
  read: ReadonlySet<string>;
}

export type RecheckVerdict = 'accurate' | 'outdated' | 'unsure';

export interface RecheckAnswer {
  slug: string;
  verdict: RecheckVerdict;
  reason: string;
  passage: string;
  /** As the reply wrote them, not yet held against the document. */
  edits?: unknown;
}

const VERDICTS: readonly RecheckVerdict[] = ['accurate', 'outdated', 'unsure'];

const cut = (value: unknown) => (typeof value === 'string' ? cutText(value.trim(), REASON_MAX_CHARS) : '');

/**
 * The answers in the reply's last fenced JSON block, `{"answers": [...]}`. `null` when there is no
 * such block or it does not parse: the run then changes nothing. An answer with an unknown verdict
 * or no slug is dropped, so its concept reads as unanswered.
 */
export function parseRecheckReply(reply: string | null): RecheckAnswer[] | null {
  const answers = lastJsonBlock(reply)?.answers;
  if (!Array.isArray(answers)) return null;
  return answers.flatMap((answer): RecheckAnswer[] => {
    const item = answer as Record<string, unknown> | null;
    if (!item || typeof item.slug !== 'string' || !VERDICTS.includes(item.verdict as RecheckVerdict)) return [];
    return [{ slug: item.slug.trim(), verdict: item.verdict as RecheckVerdict, reason: cut(item.reason), passage: cut(item.passage), ...(item.edits === undefined ? {} : { edits: item.edits }) }];
  });
}

export interface RecheckApplied {
  /** Documents to write, each differing from what the run read by the mark alone. */
  marks: { path: string; before: string; after: string }[];
  concepts: RecheckConcept[];
  /** The corrections proposed for concepts called outdated, which nobody has checked yet. */
  corrections: { concept: RecheckConcept; edits: ProposedEdit[] }[];
  /** Answers naming a concept outside the run. */
  ignored: number;
}

/**
 * Settles each concept the run sent from the agent's answers. "Still accurate" on a cut diff counts
 * only when the agent read that file. `null` when the reply cannot be read.
 */
export async function applyRecheckReply({
  taken,
  reply,
  commit,
}: {
  taken: readonly TakenConcept[];
  reply: string | null;
  /** `HEAD` when the run started: the commit the code was read at. */
  commit: string;
}): Promise<RecheckApplied | null> {
  const answers = parseRecheckReply(reply);
  if (!answers) return null;
  const inRun = new Set(taken.map((concept) => concept.slug));
  const bySlug = new Map<string, RecheckAnswer>();
  const conflicting = new Set<string>();
  let ignored = 0;
  for (const answer of answers) {
    if (!inRun.has(answer.slug)) ignored += 1;
    else if (!bySlug.has(answer.slug)) bySlug.set(answer.slug, answer);
    else if (bySlug.get(answer.slug)!.verdict !== answer.verdict) conflicting.add(answer.slug);
  }
  // Two verdicts for one concept say nothing Atlas can act on.
  for (const slug of conflicting) bySlug.delete(slug);
  const marks: RecheckApplied['marks'] = [];
  const concepts: RecheckConcept[] = [];
  const corrections: RecheckApplied['corrections'] = [];
  for (const concept of taken) concepts.push(await settle(concept));
  return { marks, concepts, corrections, ignored };

  async function settle(concept: TakenConcept): Promise<RecheckConcept> {
    const base = { slug: concept.slug, path: concept.path, files: concept.files.map((file) => file.path), basis: concept.basis, ...(concept.source === null ? {} : { source: concept.source }), ...(concept.comparedFrom === null ? {} : { comparedFrom: concept.comparedFrom }) };
    const answer = bySlug.get(concept.slug);
    if (!answer) return { ...base, outcome: 'left', leftReason: 'no-answer' };
    if (answer.verdict === 'outdated') {
      const outdated = withText({ ...base, outcome: 'outdated' }, answer);
      const edits = acceptableEdits(concept.text, answer.edits);
      if (edits.length > 0) corrections.push({ concept: outdated, edits });
      return outdated;
    }
    if (answer.verdict === 'unsure') return withText({ ...base, outcome: 'left', leftReason: 'cannot-tell' }, answer);
    const unread = concept.files.find((file) => file.cut && !concept.read.has(file.path));
    if (unread) return { ...base, outcome: 'left', leftReason: 'cut-unread', leftPath: unread.path };
    const marked = await markEvidenceChecked(concept.text, commit).then(
      (after) => ({ after }),
      (error: unknown) => ({ error }),
    );
    // Unmarked, the document stays a concept to recheck, and the run says why.
    if ('error' in marked) return { ...base, outcome: 'left', leftReason: 'mark-failed' };
    const { after } = marked;
    if (after === null) return { ...base, outcome: 'left' };
    marks.push({ path: concept.path, before: concept.text, after });
    return withText({ ...base, outcome: 'accurate' }, { ...answer, passage: '' });
  }
}

function withText(concept: RecheckConcept, answer: RecheckAnswer): RecheckConcept {
  if (answer.reason) concept.reason = answer.reason;
  if (answer.passage) concept.passage = answer.passage;
  return concept;
}
