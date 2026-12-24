/** The documents the open screen stands on, one entry for each surface drawing one: what changes there is seen there. */
const shown: string[] = [];

/** Says which document a surface shows; the returned call ends that. */
export function showDocument(slug: string): () => void {
  shown.push(slug);
  return () => {
    const at = shown.indexOf(slug);
    if (at >= 0) shown.splice(at, 1);
  };
}

export const isDocumentShown = (slug: string): boolean => shown.includes(slug);
