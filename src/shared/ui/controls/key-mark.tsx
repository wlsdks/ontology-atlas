import type { ReactNode } from 'react';

/** The key a button answers to, drawn on it. The button says the same key in `aria-keyshortcuts`. */
export function KeyMark({ children }: { children: ReactNode }) {
  return (
    <kbd aria-hidden className="rounded-micro px-1 font-mono text-caption leading-label opacity-55 ring-1 ring-current ring-inset">
      {children}
    </kbd>
  );
}
