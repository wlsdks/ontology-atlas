/** The documents the open screen stands on, one entry for each surface drawing one: what changes there is seen there. */
const shown: string[] = [];

const composed = (slug: string) => slug.normalize('NFC');

/** Says which document a surface shows; the returned call ends that. */
export function showDocument(slug: string): () => void {
  const mine = composed(slug);
  shown.push(mine);
  return () => {
    const at = shown.indexOf(mine);
    if (at >= 0) shown.splice(at, 1);
  };
}

export const isDocumentShown = (slug: string): boolean => shown.includes(composed(slug));
