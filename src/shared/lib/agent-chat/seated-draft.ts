/**
 * What the message box holds once the app seats `request` in it. Words the person wrote stay, with the
 * request after them; an empty box, or an earlier request left as the app wrote it, gives way. Words
 * that already end with the request keep it once.
 */
export function draftWithSeated(draft: string, untouchedRequest: string | null, request: string): string {
  if (draft === request || draft.endsWith(`\n\n${request}`)) return draft;
  return draft.trim() === '' || draft === untouchedRequest ? request : `${draft}\n\n${request}`;
}
