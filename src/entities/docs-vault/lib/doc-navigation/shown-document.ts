/**
 * The document the reader or the editor stands on, so nothing offers to open what is already open. A
 * screen that `follows` changes with the document's file, so nothing says that it changed either.
 */
let shown: { slug: string; how: 'shows' | 'follows' } | null = null;

const composed = (slug: string) => slug.normalize('NFC');

/** Says which document is on screen; the returned call ends that. */
export function showDocument(slug: string, how: 'shows' | 'follows' = 'shows'): () => void {
  const mine = { slug: composed(slug), how };
  shown = mine;
  return () => {
    if (shown === mine) shown = null;
  };
}

export const isDocumentShown = (slug: string): boolean => shown?.slug === composed(slug);

export const isDocumentFollowed = (slug: string): boolean => shown?.how === 'follows' && isDocumentShown(slug);
