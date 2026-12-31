import { createContext, useContext, type ReactNode } from 'react';

/** The next step as a row, while the pane that holds its card is folded; `null` while that stands open. */
export const NextStepRow = createContext<ReactNode>(null);

/** Under a terminal, or under a stage without a message box to stand on. */
export function NextStepFoot() {
  const row = useContext(NextStepRow);
  // The row itself may have nothing to say.
  return row === null ? null : <div className="flex-none border-t border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] px-4.5 py-2.5 empty:hidden">{row}</div>;
}
