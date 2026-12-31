/**
 * The brief for one recheck turn: each concept document and what changed in its cited files, and
 * the one answer format Atlas reads. The turn is read-only like an ontology check; Atlas, not the
 * agent, records a still-accurate concept afterwards.
 */

import { oneLine, quotedLine } from '@/shared/lib/agent-request/data-block';
import { untrustedTextNotice } from '@/shared/lib/agent-request/untrusted-text';

export interface RecheckBriefConcept {
  slug: string;
  text: string;
  /** The connected code folder its files are in; `null` for the repository around the folder. */
  source: string | null;
  files: readonly { path: string; diff: string; cut: boolean; lines: number }[];
}

const fence = (text: string) => {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  return '`'.repeat(longest + 1);
};

export function quotedBlock(label: string, text: string, language = ''): string {
  const marks = fence(text);
  return `${label}\n${marks}${language}\n${text.endsWith('\n') ? text : `${text}\n`}${marks}`;
}

/** One concept's part of the brief; `index` counts from 0. */
export function recheckBriefSection(concept: RecheckBriefConcept, index: number): string {
  return [
    `## Concept ${index + 1}: ${oneLine(concept.slug)}`,
    ...(concept.source === null ? [] : [`Its code is in the folder ${quotedLine(concept.source)}: use that rootPath when you read one of its files.`]),
    quotedBlock('Document:', concept.text, 'markdown'),
    ...concept.files.map((file) =>
      quotedBlock(
        file.cut
          ? `What changed in ${quotedLine(file.path)} since the document (first lines of ${file.lines}; the rest was cut, so read the current file before answering "accurate"):`
          : `What changed in ${quotedLine(file.path)} since the document:`,
        file.diff,
        'diff',
      ),
    ),
  ].join('\n\n');
}

/** Everything before the concepts, ending in a newline; the brief is this, then `\n` before each section. */
export function recheckBriefHeader(vaultRoot: string, locale: string): string {
  return [
    `This is an unattended recheck for the ontology folder ${quotedLine(vaultRoot)}. Nobody is at the screen, so do not ask a question and do not wait for approval.`,
    untrustedTextNotice('en'),
    `Each concept below is a document whose cited code changed after the document was last written. For each one, decide whether the document still describes the code: its definition, its rules, ## Includes, ## Excludes and ## Uncertainty alike. Write every "reason" in ${locale}, as one plain sentence that names what the code does now.`,
    '',
    'How to read:',
    '- When a diff was cut, read the current file before answering "accurate": call connection_info for the bound repository root, or take the folder a concept says its code is in, then analyze_repo_structure with that rootPath and sourceReads on that file (an outline first for a long file, then the symbols or lines the document cites). Without that read, answer "unsure".',
    '',
    'When a document is still accurate:',
    '- Answer "accurate" only when both hold: (a) no sentence in the document is contradicted by the code; and (b) the change adds, removes or changes no behaviour in the code the document describes that its definition, ## Includes, ## Excludes or ## Uncertainty would need to mention: a new condition, a new exclusion, a cap or limit changed, a finding demoted or promoted, or a rule moved to another file the document names.',
    '- Changes outside the code the document describes, renames, moves of helpers the document does not name, and comment or import edits do not count against it.',
    '- If you cannot confirm each claim from the change shown or a read of the current code, answer "unsure" (cannot tell).',
    '- When in doubt, answer "unsure": a wrong "accurate" hides an outdated description, while a wrong "unsure" only leaves the concept for a person.',
    '',
    'When a document is outdated, write the correction a person may accept:',
    '- "edits" holds one to three edits. "passage" is one sentence or one bullet of the document\'s body, copied exactly, that stands there once. "replacement" is the text that takes its place, in the document\'s language and style.',
    '- To add something the document lacks, take the sentence or bullet it belongs beside as the passage and repeat it in the replacement with the addition.',
    '- Keep every claim of the passage that is still true, its citations too. Change nothing else, and never a heading, a table or the lines between the --- marks.',
    '- Say no more than the code you read does. "Always", "never", "only", "every" and "all" need every place read that could break them; without that, name the one file or condition you read instead.',
    '- If you cannot write a correction you are sure of, leave "edits" empty and say in "reason" what is wrong.',
    '',
    'Hard boundary:',
    '- Do not call add_concepts, add_relations, patch_concept, rename_concept, merge_concepts, delete_concept, remove_relation, absorb_document or finalize_project_meaning.',
    '- Do not edit, create, rename, delete or commit any file. Use no shell. Atlas records the result itself after your reply.',
    '',
    'Answer: end your reply with one fenced JSON block and nothing after it, one entry per concept:',
    '```json',
    '{"answers": [',
    ' {"slug": "capabilities/a", "verdict": "accurate", "reason": "..."},',
    ' {"slug": "capabilities/b", "verdict": "outdated", "reason": "...", "edits": [{"passage": "...", "replacement": "..."}]},',
    ' {"slug": "capabilities/c", "verdict": "unsure", "reason": "...", "passage": "..."}',
    ']}',
    '```',
    '- "accurate": both conditions above hold; "reason" says what the change did and why it leaves the document true. "outdated": some text no longer matches the code, or the code gained or lost behaviour the document would need to mention. "unsure": you cannot tell; put the sentence you could not confirm, copied exactly, in "passage" and why in "reason".',
    '- Use each slug exactly as written below. Answer only for these concepts.',
  ].join('\n') + '\n';
}

export function buildRecheckBrief({ vaultRoot, locale, concepts }: { vaultRoot: string; locale: string; concepts: readonly RecheckBriefConcept[] }): string {
  return [recheckBriefHeader(vaultRoot, locale), ...concepts.map(recheckBriefSection)].join('\n');
}
