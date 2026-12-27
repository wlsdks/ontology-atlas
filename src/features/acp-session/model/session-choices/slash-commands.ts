/** The command being typed: only while the first character is `/` and there is no space yet, as its arguments come after. */
export function slashQuery(draft: string): string | null {
  if (!draft.startsWith('/')) return null;
  const rest = draft.slice(1);
  if (/\s/u.test(rest)) return null;
  return rest;
}
