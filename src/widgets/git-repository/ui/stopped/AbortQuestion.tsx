import { useId, useRef } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { scrollEdgeMask, useScrollEdges } from "@/shared/lib/overlays/use-scroll-edges";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button } from "@/shared/ui";

import { namesOf } from "../../lib/file-names";
import type { AbortAsked } from "../../model/merge-acts";
import { StoppedTitle } from "./StoppedTitle";

/** Before an abort: every file whose edits go, those that can be put back apart, or what has to be moved first. */
export function AbortQuestion({ asked, isActing, onAbort, onCancel }: {
  asked: AbortAsked;
  isActing: boolean;
  onAbort: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("atlasGit");
  const id = useId();
  const isWaiting = useDelayedVisible(isActing);
  return (
    <div role="group" aria-labelledby={id} data-testid="git-abort-question" className="pb-3">
      <StoppedTitle id={id}>{t(asked.state === "waits" ? "merge.abortWaitsTitle" : "merge.abortTitle")}</StoppedTitle>
      {asked.state === "waits" ? (
        <div role="alert" className="pt-1">
          <Files says={t("merge.abortWaits")} kind="waits" paths={asked.paths} />
        </div>
      ) : (
        <div className="flex flex-col gap-4 pt-1">
          {asked.conflicted.length > 0 ? <Files says={t("merge.abortBody", { count: asked.conflicted.length })} kind="lost" paths={asked.conflicted} /> : null}
          {asked.kept.length > 0 ? <Files says={t("merge.abortKept", { count: asked.kept.length })} kind="kept" paths={asked.kept} /> : null}
        </div>
      )}
      <div className="mt-4 flex h-8 items-center gap-3">
        {asked.state === "asks" ? (
          <Button variant="danger" size="sm" waiting={isWaiting} data-confirm-step data-testid="git-abort-confirm" onClick={onAbort}>
            {t("merge.abort")}
          </Button>
        ) : null}
        <Button variant="outline" size="sm" data-focus="cancel" onClick={onCancel}>
          {t(asked.state === "waits" ? "merge.close" : "cancelButton")}
        </Button>
      </div>
    </div>
  );
}

/** `lost` cannot be put back, `kept` can, and `waits` has to be moved by the person first. */
function Files({ says, kind, paths }: { says: string; kind: "lost" | "kept" | "waits"; paths: readonly string[] }) {
  const t = useTranslations("atlasGit");
  const listRef = useRef<HTMLDivElement | null>(null);
  const edges = useScrollEdges(listRef);
  const { names } = namesOf(paths, paths.length);
  return (
    <div>
      <p className={cn("text-body", kind === "waits" ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--color-text-secondary)]")}>
        {kind === "lost" ? <strong className="block font-[var(--font-weight-emphasis)] text-[color:var(--color-danger-text)]">{t("discard.unrecoverable")}</strong> : null}
        {says}
      </p>
      <div ref={listRef} style={scrollEdgeMask(edges)} className="mt-2 max-h-48 overflow-y-auto overscroll-contain [scrollbar-width:none]">
        <ul>
          {names.map((name, index) => (
            <li key={paths[index]} title={paths[index]} className="truncate font-mono text-body leading-[1.5rem] text-[color:var(--color-text-primary)]">{name}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
