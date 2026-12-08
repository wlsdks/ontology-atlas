import type { ReactNode } from 'react';

/** A key the door answers to, drawn as a keycap beside its action. */
export function DoorKey({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-micro border border-b-2 border-[color:var(--color-border-strong)] px-1 font-mono text-caption leading-caption text-[color:var(--color-text-tertiary)]">
      {children}
    </kbd>
  );
}
