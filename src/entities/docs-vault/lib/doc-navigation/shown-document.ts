/** The document the reader or the editor stands on, so nothing offers to open what is already open. */
let shown: string | null = null;

/** Says which document is on screen; the returned call ends that. */
export function showDocument(slug: string): () => void {
  shown = slug;
  return () => {
    if (shown === slug) shown = null;
  };
}

export const isDocumentShown = (slug: string): boolean => shown === slug;
