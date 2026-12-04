import type {
  Deliverable,
  DeliverableKind,
  DeliverableLine,
  DeliverableMark,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { isForCustomer } from './deliverable-kinds';

/** The file a new deliverable of `kind` is written to: today's date and the kind, `-2`, `-3` when taken. */
export function nextDeliverablePath(kind: DeliverableKind, today: string, taken: Iterable<string>): string {
  const paths = new Set(taken);
  const base = `deliverables/${today}-${kind}`;
  if (!paths.has(`${base}.md`)) return `${base}.md`;
  let n = 2;
  while (paths.has(`${base}-${n}.md`)) n += 1;
  return `${base}-${n}.md`;
}

/** Every line of the document, in order. */
export function linesOf(deliverable: Pick<Deliverable, 'sections'>): DeliverableLine[] {
  return deliverable.sections.flatMap((section) => section.lines);
}

/** A flag sits on the line's mark: a number not in the folder, or a speaker's words in a customer kind. */
export function isFlagged(line: DeliverableLine): boolean {
  return line.numbersNotFound.length > 0 || line.carriesSpeakerWords;
}

/** The lines whose speaker's words hold the copy; none for a kind that does not go to the customer. */
export function linesHoldingCopy(deliverable: Pick<Deliverable, 'kind' | 'sections'>): DeliverableLine[] {
  if (!isForCustomer(deliverable.kind)) return [];
  return linesOf(deliverable).filter((line) => line.carriesSpeakerWords);
}

/** The Markdown that goes on the clipboard: the title, each section and its lines, no citations, no `## Mine`. */
export function deliverableMarkdown(deliverable: Pick<Deliverable, 'title' | 'sections'>): string {
  const parts = deliverable.title ? [`# ${deliverable.title}`] : [];
  for (const section of deliverable.sections) {
    parts.push(`## ${section.heading}`);
    if (section.lines.length > 0) parts.push(section.lines.map((line) => `- ${line.text}`).join('\n'));
  }
  return `${parts.join('\n\n')}\n`;
}

/** The marks that occur in `counts`, weakest first, with how many lines carry each. */
export function marksThatOccur(counts: Record<DeliverableMark, number>, order: readonly DeliverableMark[]): Array<[DeliverableMark, number]> {
  return order.flatMap((mark) => (counts[mark] > 0 ? [[mark, counts[mark]] as [DeliverableMark, number]] : []));
}
