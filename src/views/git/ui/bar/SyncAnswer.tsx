import { useEffect, useRef } from "react";
import { TriangleAlert } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { PAGE_HEADER_FRAMES } from "@/shared/ui/layout/page-header-bar";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { SyncMessage } from "../../model/use-sync-acts";

/** An answer too long for the bar, whole, on a line under it: a refusal in Git's own words, the files in the way. */
export function SyncAnswer({
  message,
  takesFocus,
}: {
  message: SyncMessage;
  /** The answer came while the person was here; one found on coming back leaves the focus alone. */
  takesFocus: boolean;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  /* A press that left with its answer (a remote just connected) hands its focus on. */
  useEffect(() => {
    if (!takesFocus) return;
    const active = document.activeElement;
    if (!active || active === document.body) ref.current?.focus({ preventScroll: true });
  }, [message.text, takesFocus]);
  const failed = message.tone === "failed";
  return (
    <div className={cn("shrink-0 border-b border-[color:var(--color-divider)] py-3", PAGE_HEADER_FRAMES.page)}>
      <p
        ref={ref}
        tabIndex={-1}
        role="status"
        data-testid="git-answer"
        data-tone={message.tone}
        className={cn(
          "git-fade-in flex items-start gap-1.5 text-body leading-body focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
          failed ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-secondary)]",
        )}
      >
        {failed ? (
          <span aria-hidden className="flex h-[1lh] shrink-0 items-center text-[color:var(--color-status-warning)]">
            <TriangleAlert size={ICON_SIZE.md} />
          </span>
        ) : null}
        <span className="min-w-0 wrap-anywhere text-pretty">{message.text}</span>
      </p>
    </div>
  );
}
