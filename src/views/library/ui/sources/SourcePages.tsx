import type { useTranslations } from "use-intl";
import { BookText } from "lucide-react";

import type { LibraryWriteUpLink } from "@/entities/docs-vault";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { FileManager } from "../../model/sources/file-manager";
import { AgentDoor } from "../agent/AgentDoor";

/** What a press on Write wiki page would do now. */
export interface SourceWriting {
  onWrite: () => void;
  busy: boolean;
  /** Why it cannot run now, in words, or null when it can. */
  blocked: string | null;
  /** What leaves this computer when it runs, or null when nothing needs saying. */
  transfer: string | null;
  /** There is no agent to write with: the way out is connecting one. */
  needsAgent: boolean;
  fileManager: FileManager;
}

/** The wiki pages written from this source and whether each still says what the file says, or the way to write the first. */
export function SourcePages({ writeUps, writing, canWrite, onOpenWiki, t }: {
  writeUps: readonly LibraryWriteUpLink[];
  writing: SourceWriting;
  /** False for a damaged or empty file, from which no page can be written. */
  canWrite: boolean;
  onOpenWiki: (slug: string) => void;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  if (writeUps.length > 0) {
    return (
      <div data-testid="library-source-writeups" className="mt-5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="flex-none text-body leading-body text-[color:var(--color-text-tertiary)]">{t("source.pages")}</h3>
        <ul className="contents">
          {writeUps.map((page) => (
            <li key={page.slug} className="min-w-0 max-w-full">
              <button
                type="button"
                onClick={() => onOpenWiki(page.slug)}
                data-testid={`library-source-writeup-${page.slug}`}
                data-freshness={page.freshness}
                title={page.title}
                className={controlClass({ shape: "chip", size: "md", tone: "secondary", hoverSurface: "lift", hoverInk: "strong", className: "h-7 max-w-full gap-2 border-transparent bg-[color:var(--color-overlay-2)] px-2.5" })}
              >
                <BookText size={ICON_SIZE.sm} className="flex-none opacity-60" aria-hidden />
                <span className="min-w-0 truncate">{page.title}</span>
                <span className={cn("flex-none text-label", page.freshness === "behind" ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--color-text-tertiary)]")}>
                  {t(`source.writeUp.${page.freshness}`)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div data-testid="library-source-writeups" className="mt-5 flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 text-body leading-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]">
          {t(canWrite && writing.needsAgent ? "source.noPageConnect" : "source.noPage")}
        </p>
        {!canWrite ? null : writing.needsAgent ? (
          <AgentDoor testId="library-source-compile-blocked-door" label={t("start.noAgentLink")} />
        ) : (
          <Button size="sm" data-testid="library-source-compile" disabled={writing.busy || writing.blocked !== null} onClick={writing.onWrite} className="h-7 flex-none px-3">
            {t("wiki.compile")}
          </Button>
        )}
      </div>
      {canWrite && !writing.needsAgent && (writing.blocked ?? writing.transfer) ? (
        <p data-testid="library-transfer" className="text-label leading-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">
          {writing.blocked ?? writing.transfer}
        </p>
      ) : null}
    </div>
  );
}
