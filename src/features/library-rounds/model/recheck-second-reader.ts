/**
 * The brief for a second agent that never saw the first one's reasons: it looks for code that makes
 * a proposed correction false. A person is offered to accept only what it found nothing against.
 */

import { cutText } from '@/shared/lib/cut-text';
import { oneLine, quotedLine } from '@/shared/lib/agent-request/data-block';
import { untrustedTextNotice } from '@/shared/lib/agent-request/untrusted-text';

import { lastJsonBlock } from './last-json-block';
import { quotedBlock } from './recheck-brief';
import type { ProposedEdit, RecheckEdit } from './recheck-edits';

const DOUBT_MAX_CHARS = 400;

export interface CorrectionToCheck extends ProposedEdit {
  slug: string;
  /** The connected code folder its files are in; `null` for the repository around the folder. */
  source: string | null;
  files: readonly string[];
}

export function buildSecondReaderBrief({ vaultRoot, locale, corrections }: { vaultRoot: string; locale: string; corrections: readonly CorrectionToCheck[] }): string {
  return [
    `This is an unattended check for the ontology folder ${quotedLine(vaultRoot)}. Nobody is at the screen, so do not ask a question and do not wait for approval.`,
    untrustedTextNotice('en'),
    'Another agent proposes the corrections below to documents that describe code. Your work is to find what is wrong with them, not to improve them. A person reads your answer before anything changes.',
    '',
    'For each correction, take the "New text" claim by claim:',
    '- Read the code that decides the claim: call connection_info for the bound repository root, or take the folder a correction says its code is in, then analyze_repo_structure with that rootPath and sourceReads on the files named, and on any other file the claim depends on.',
    '- Look for the case that breaks it: a caller that skips the rule, a branch that does otherwise, another platform, an error path. "Always", "never", "only", "every" and "all" are false as soon as one place differs.',
    '- A claim you could not find in the code you read does not hold. A claim that only the old text has, still true and now missing, counts against the correction too.',
    '',
    'Hard boundary: call no tool that writes, edit no file, use no shell.',
    '',
    `Answer: end your reply with one fenced JSON block and nothing after it, one entry per correction. "reason" is one plain sentence in ${locale}, and names the file and the claim that fails; empty when the correction holds.`,
    '```json',
    '{"checks": [{"id": 1, "holds": true, "reason": ""}, {"id": 2, "holds": false, "reason": "..."}]}',
    '```',
    ...corrections.map((correction, index) => [
      `\n## Correction ${index + 1}: ${oneLine(correction.slug)}`,
      `Code: ${correction.files.map(quotedLine).join(', ')}${correction.source === null ? '' : `, in the folder ${quotedLine(correction.source)}`}`,
      quotedBlock('Old text:', correction.passage, 'markdown'),
      quotedBlock('New text:', correction.replacement, 'markdown'),
    ].join('\n\n')),
  ].join('\n');
}

/** What the second reader said of each of `count` corrections, in their order; one it did not answer is `unchecked`. */
export function parseSecondReader(reply: string | null, count: number): Pick<RecheckEdit, 'check' | 'doubt'>[] {
  const checks = lastJsonBlock(reply)?.checks;
  const byId = new Map<number, { holds: boolean; reason: string }>();
  for (const each of Array.isArray(checks) ? (checks as ({ id?: unknown; holds?: unknown; reason?: unknown } | null)[]) : []) {
    if (typeof each?.id !== 'number' || typeof each.holds !== 'boolean') continue;
    const reason = typeof each.reason === 'string' ? cutText(each.reason.trim(), DOUBT_MAX_CHARS) : '';
    // Told twice, the doubt stands.
    if (byId.get(each.id)?.holds !== false) byId.set(each.id, { holds: each.holds, reason });
  }
  return Array.from({ length: count }, (_, index) => {
    const told = byId.get(index + 1);
    if (!told) return { check: 'unchecked' };
    return told.holds ? { check: 'holds' } : { check: 'doubted', doubt: told.reason };
  });
}
