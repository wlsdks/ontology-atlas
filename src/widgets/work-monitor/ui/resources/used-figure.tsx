import type { ReactNode } from 'react';

/** The figure in the words of a meter: read first, before the whole it is a part of. */
export const usedFigure = (chunks: ReactNode) => <span className="text-body-lg leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{chunks}</span>;
