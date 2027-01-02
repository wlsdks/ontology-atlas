import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { ArchiveRestore, type LucideIcon } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { CloseButton } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/**
 * Under the title bar, whatever place is open: what became of the person's work, most often where its
 * uncommitted part is now. It stands until they close it.
 */
export function NoticeCard({
  testId,
  icon: Icon = ArchiveRestore,
  title,
  about,
  takesFocus,
  presses,
  onClose,
  children,
}: {
  testId: string;
  icon?: LucideIcon;
  title: string;
  /** What it answers: another value is another answer, which may take the focus again. */
  about: string | number;
  /** The press it answers may have left with its window; one found on arrival leaves the focus alone. */
  takesFocus: boolean;
  presses: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("atlasGit.act");
  const heading = useRef<HTMLHeadingElement>(null);
  const take = useEffectEvent(() => {
    if (takesFocus && (document.activeElement === null || document.activeElement === document.body)) heading.current?.focus({ preventScroll: true });
  });
  useEffect(() => take(), [about]);
  return (
    <div className="shrink-0 px-5 pb-3">
      <section
        role="status"
        data-testid={testId}
        className={cn(
          // A title alone stands in the middle of its presses.
          children === null ? "items-center" : "items-start",
          "git-fade-in flex gap-3 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-2)] py-3 pr-2.5 pl-4 text-body leading-body",
        )}
      >
        <span aria-hidden className="flex h-[1lh] shrink-0 items-center text-[color:var(--color-text-secondary)]">
          <Icon size={ICON_SIZE.md} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 ref={heading} tabIndex={-1} className="font-[var(--font-weight-emphasis)] wrap-anywhere text-[color:var(--color-text-primary)] focus-visible:rounded-micro focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">{title}</h2>
          {children}
        </div>
        <span className="flex shrink-0 items-center gap-1">
          {presses}
          <CloseButton label={t("close")} onClick={onClose} />
        </span>
      </section>
    </div>
  );
}

/** Its lines, each a whole sentence. */
export const NOTICE_LINES = "mt-1 flex flex-col gap-0.5 text-[color:var(--color-text-secondary)]";
