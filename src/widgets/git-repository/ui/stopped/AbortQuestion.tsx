import { useId, useRef } from "react";
import { useTranslations } from "use-intl";

import { scrollEdgeMask, useScrollEdges } from "@/shared/lib/overlays/use-scroll-edges";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button } from "@/shared/ui";

import { firstAndMore, namesOf } from "../../lib/file-names";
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
      <StoppedTitle id={id}>{t("merge.abortTitle")}</StoppedTitle>
      {asked.state === "waits" ? (
        <p role="alert" title={asked.paths.join("\n")} className="mt-1 text-body break-words text-[color:var(--color-status-warning)]">
          {t("merge.abortWaits", firstAndMore(asked.paths))}
        </p>
      ) : (
        <div className="flex flex-col gap-4 pt-1">
          {asked.conflicted.length > 0 ? <Files says={t("merge.abortBody", { count: asked.conflicted.length })} paths={asked.conflicted} /> : null}
          {asked.kept.length > 0 ? <Files says={t("merge.abortKept", { count: asked.kept.length })} paths={asked.kept} /> : null}
        </div>
      )}
      <div className="mt-4 flex h-8 items-center gap-3">
        {asked.state === "asks" ? (
          <Button variant="danger" size="sm" waiting={isWaiting} data-confirm-step data-testid="git-abort-confirm" onClick={onAbort}>
            {t("merge.abort")}
          </Button>
        ) : null}
        <Button variant="outline" size="sm" data-focus="cancel" onClick={onCancel}>
          {t("cancelButton")}
        </Button>
      </div>
    </div>
  );
}

function Files({ says, paths }: { says: string; paths: readonly string[] }) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const edges = useScrollEdges(listRef);
  const { names } = namesOf(paths, paths.length);
  return (
    <div>
      <p className="text-body text-[color:var(--color-text-secondary)]">{says}</p>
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
