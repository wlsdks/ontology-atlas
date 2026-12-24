/**
 * The `offer` of a notice about one document (`useToast`), named by its slug. A document has one box, so
 * what is true now takes the place of what was: "Saved" does not stand beside the "Not saved" before it.
 */
export const documentNotice = (slug: string): string => `document:${slug}`;
