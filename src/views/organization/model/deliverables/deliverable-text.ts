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

/** A place in the document whose speaker's words hold the copy: the title, a heading or a line. */
export type HeldPlace = { at: 'title' } | { at: 'heading'; section: number } | { at: 'line'; section: number; line: number };

type CopiedDeliverable = Pick<Deliverable, 'type' | 'title' | 'titleCarriesSpeakerWords' | 'sections'>;

/** The places whose speaker's words hold the copy, in reading order; none for a kind that does not go to the customer. */
export function placesHoldingCopy(deliverable: CopiedDeliverable): HeldPlace[] {
  if (!isForCustomer(deliverable.type)) return [];
  const held: HeldPlace[] = deliverable.titleCarriesSpeakerWords ? [{ at: 'title' }] : [];
  deliverable.sections.forEach((section, sectionIndex) => {
    if (section.carriesSpeakerWords) held.push({ at: 'heading', section: sectionIndex });
    section.lines.forEach((line, lineIndex) => {
      if (line.carriesSpeakerWords) held.push({ at: 'line', section: sectionIndex, line: lineIndex });
    });
  });
  return held;
}

/**
 * The Markdown that goes on the clipboard: the title, each section and its lines, no citations, no
 * `## Mine`. `null` while a place holds the copy: there is no text to copy until it is fixed.
 */
export function deliverableMarkdown(deliverable: CopiedDeliverable): string | null {
  if (placesHoldingCopy(deliverable).length > 0) return null;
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
