import { useEffect, useRef } from "react";
import { cn } from "@/shared/lib/cn";

/** What Discard or Restore came to, on one line above the columns. */
export function RestoreResultLine({ notice, error }: { notice: string | null; error: string | null }) {
  const ref = useRef<HTMLParagraphElement | null>(null);
  const text = error ?? notice;
  /* The pressed button leaves with its result, so the result takes the focus it had. */
  useEffect(() => {
    if (!text) return;
    const active = document.activeElement;
    if (!active || active === document.body) ref.current?.focus({ preventScroll: true });
  }, [text]);
  if (!text) return null;
  return (
    <p
      ref={ref}
      tabIndex={-1}
      role="status"
      title={text}
      data-testid={error ? "atlas-git-restore-error" : "atlas-git-restore-notice"}
      className={cn(
        "git-fade-in max-w-full min-w-0 text-label leading-label focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
        // An error ends with what to fix, so it wraps; a notice stays one line.
        error ? "wrap-anywhere text-pretty text-[color:var(--color-danger-text)]" : "truncate text-[color:var(--color-text-tertiary)]",
      )}
    >
      {text}
    </p>
  );
}
