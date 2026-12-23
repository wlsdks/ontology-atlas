import type { ReactNode } from "react";

export function StoppedTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{children}</h2>
  );
}
