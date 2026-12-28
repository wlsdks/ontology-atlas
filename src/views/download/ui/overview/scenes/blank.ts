import type { SceneText } from '../../../lib/scene/scene';

/** Stands in a blank while its sentence is read; no message holds it. */
const BLANK = '\u0000';

/**
 * A sentence's words before and after its one blank, so a scene can put an element there and every
 * language keeps its own word order.
 */
export function aroundBlank(text: SceneText, key: string, blank: string): [before: string, after: string] {
  const [before = '', after = ''] = text(key, { [blank]: BLANK }).split(BLANK);
  return [before, after];
}
