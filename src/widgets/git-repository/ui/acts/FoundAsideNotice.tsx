import { useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { ArchiveRestore } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { Button, CloseButton } from "@/shared/ui";
import { PAGE_HEADER_FRAMES } from "@/shared/ui/layout/page-header-bar";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { FoundNotice } from "../../model/found-aside";
import { useNamedFiles } from "../../model/use-refusal-words";

/** Under the title bar, whatever place is open: where the files of a stash that was cut off are now. */
export function FoundAsideNotice({ notice: { found, isHeldUp }, onOpenStash, onClose }: { notice: FoundNotice; onOpenStash: (hash: string) => void; onClose: () => void }) {
  const t = useTranslations("atlasGit.act");
  const named = useNamedFiles();
  const title = useRef<HTMLHeadingElement>(null);
  /* The press it answers may have left with its window; one found on arrival leaves the focus alone. */
  useEffect(() => {
    if (isHeldUp && (document.activeElement === null || document.activeElement === document.body)) title.current?.focus({ preventScroll: true });
  }, [isHeldUp]);
  const files = (["back", "beside", "kept"] as const).filter((part) => found[part].length > 0);
  const [stash] = found.stashes;
  const lines: [string, ReactNode][] = [
    ...files.map((part): [string, ReactNode] => [part, t(`found.${part}`, { files: named(found[part]) })]),
    ...(stash === undefined ? [] : [["stashes", t(files.length > 0 ? "found.stashesToo" : "found.stashesAll")] as [string, ReactNode]]),
  ];
  return (
    <div className={cn("shrink-0 border-b border-[color:var(--color-divider)] py-3", PAGE_HEADER_FRAMES.panes)}>
      <section
        role="status"
        data-testid="git-found-aside"
        className="git-fade-in flex items-start gap-3 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-2)] py-3 pr-2.5 pl-4 text-body leading-body"
      >
        <span aria-hidden className="flex h-[1lh] shrink-0 items-center text-[color:var(--color-text-secondary)]">
          <ArchiveRestore size={ICON_SIZE.md} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 ref={title} tabIndex={-1} className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] focus-visible:rounded-micro focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">{t("found.title")}</h2>
          <ul className="mt-1 flex flex-col gap-0.5 text-[color:var(--color-text-secondary)]">
            {lines.map(([part, words]) => <li key={part} data-part={part} className="wrap-anywhere text-pretty">{words}</li>)}
          </ul>
          {isHeldUp ? <p className="mt-2 text-[color:var(--color-text-primary)]">{t("found.again")}</p> : null}
        </div>
        <span className="flex shrink-0 items-center gap-1">
          {stash === undefined ? null : <Button size="sm" variant="outline" onClick={() => onOpenStash(stash)}>{t("found.show")}</Button>}
          <CloseButton label={t("close")} onClick={onClose} />
        </span>
      </section>
    </div>
  );
}
