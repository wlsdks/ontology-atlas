import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/shared/lib/cn";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

/** A name's end that never gives way: its last word and the extension. */
const KEPT_NAME_END = 14; // The class of the cut half below repeats it.

/** What stands beside the name: the whole folder, its last part, or none of it; last, a document's name stands without its file's. */
type FolderShown = "whole" | "last" | "none" | "document-alone";

/**
 * A file's name and, beside it, the part of its folder the heading does not say. A document leads with
 * what its reader calls it, and its file name stands quiet beside that. The folder gives way
 * first: to its last part, then altogether unless another file here has the same name; then a document's
 * file name goes, and any other name is cut in its middle. `room` is the column's width, whose change starts the fitting again.
 */
export function FileName({ path, folder, documentName, isNameUnique, isStrong, room, reason, shortReason, warns = false }: {
  path: string;
  folder: string;
  documentName: string | null;
  isNameUnique: boolean;
  /** It goes into the commit, or waits for the person: a quiet name is one that stays out. */
  isStrong: boolean;
  room: number;
  reason: string | null;
  shortReason: string | null;
  warns?: boolean;
}) {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const fits = `${path}|${folder}|${documentName}|${room}`;
  const [fitted, setFitted] = useState<{ fits: string; shown: FolderShown }>({ fits, shown: "whole" });
  if (fitted.fits !== fits) setFitted({ fits, shown: "whole" });
  const { shown } = fitted;
  const hasFolder = reason === null && folder !== "" && (shown === "whole" || shown === "last");
  const canStandAlone = documentName !== null && isNameUnique;
  const hasFileName = !(canStandAlone && shown === "document-alone");

  // What fits is known only once it is laid out; the answer is drawn before anything is painted.
  /* eslint-disable react-hooks/set-state-in-effect */
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || box.scrollWidth <= box.clientWidth) return;
    if (!hasFolder) {
      if (canStandAlone && shown !== "document-alone") setFitted({ fits, shown: "document-alone" });
    } else if (shown === "whole" && folder.includes("/")) setFitted({ fits, shown: "last" });
    else if (isNameUnique) setFitted({ fits, shown: "none" });
    else if (shown === "whole") setFitted({ fits, shown: "last" });
  }, [canStandAlone, hasFolder, shown, folder, fits, isNameUnique]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const ink = isStrong ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-tertiary)]";
  const isCut = hasFolder && shown === "last" && !isNameUnique;
  return (
    <span ref={boxRef} className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
      {documentName !== null ? (
        <span title={documentName} data-testid="git-document-name" className={cn("truncate text-body leading-body", hasFileName || reason !== null ? "max-w-3/5 shrink-0" : "min-w-0", ink)}>{documentName}</span>
      ) : null}
      {hasFileName ? (
        <MiddleCutName
          path={path}
          keepEnd={KEPT_NAME_END}
          testId="git-file-name"
          className={cn(
            documentName === null ? cn("font-mono text-body leading-body", ink) : "font-mono text-label text-[color:var(--color-text-tertiary)]",
            // The cut half ends on a whole character, or a blank stands between its ellipsis and the kept end.
            "[&>span:first-child:not(:last-child)]:max-w-[calc(round(down,100%-14ch,1ch)+0.5px)]",
            ((hasFolder && !isCut) || canStandAlone) && "shrink-0",
          )}
        />
      ) : null}
      {reason !== null ? (
        <span className={cn("shrink-0 truncate text-label", warns ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--color-text-secondary)]")}>
          <span className={cn(shortReason !== null && "@max-[1036px]/git:sr-only")}>{reason}</span>
          {shortReason !== null ? (
            <span aria-hidden className="hidden @max-[1036px]/git:inline">
              {shortReason}
            </span>
          ) : null}
        </span>
      ) : hasFolder ? (
        <span className="shrink-0 font-mono text-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">
          {shown === "last" && folder.includes("/") ? `…/${folder.slice(folder.lastIndexOf("/") + 1)}` : folder}
        </span>
      ) : null}
    </span>
  );
}
