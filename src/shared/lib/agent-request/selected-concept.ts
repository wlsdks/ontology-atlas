import { quotedLine } from './data-block';

export const SELECTED_CONCEPT = 'Selected on the map:';

/** The concept the message box names, told to the agent after the person's own words. */
export interface SelectedConcept {
  slug: string;
  label: string;
}

export function selectedConceptLine({ slug, label }: SelectedConcept): string {
  return `${SELECTED_CONCEPT} ${quotedLine(label)} (${quotedLine(slug)})`;
}

/** The person's own words of a question sent with `selectedConceptLine` after them. */
export function withoutSelectedConcept(text: string): string {
  const at = text.lastIndexOf(`\n${SELECTED_CONCEPT}`);
  return at > 0 ? text.slice(0, at).trimEnd() : text;
}
