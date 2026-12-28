import { createContext, use, type ReactNode } from 'react';

/** What the page around a document stands in its text (`remarkInset`); a change of it draws no Markdown again. */
export const InsetContext = createContext<ReactNode>(null);

export function InsetSeat() {
  return use(InsetContext);
}
