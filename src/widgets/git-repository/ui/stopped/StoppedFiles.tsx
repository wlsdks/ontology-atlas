import { useId, type Ref, type RefObject } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitStopped } from "@/shared/lib/git/repository/merge";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { hasOwnGroup } from "../../model/conflicts";
import { FileList } from "../files/FileList";
import type { ListHandle } from "../files/use-file-rows";
import { ConflictList } from "./ConflictList";

const NOTHING_STALE: ReadonlySet<string> = new Set();

/** What stands with the lists of a stopped act, whichever of them a file is in. */
interface ListPart {
  inView: string | null;
  room: number;
  floor: number;
  scrollRef: RefObject<HTMLElement | null>;
  onOpen: (path: string) => void;
  onRead: (path: string) => void;
}

/** The files in conflict and, closed until pressed, those the act changed without one. Nothing here has a tick. */
export function StoppedFiles({ conflictsRef, restRef, stopped, rest, isRestOpen, onRestOpen, ...part }: ListPart & {
  conflictsRef: Ref<ListHandle>;
  restRef: Ref<ListHandle>;
  stopped: GitStopped;
  /** The rows of the other files: those the act changed, or every changed one where it left no conflict. */
  rest: readonly GitChangedRow[];
  isRestOpen: boolean;
  onRestOpen: (open: boolean) => void;
}) {
  const t = useTranslations("atlasGit");
  const id = useId();
  const more = stopped.clean - rest.length;
  const Chevron = isRestOpen ? ChevronDown : ChevronRight;
  const list = (label: string) => (
    <FileList ref={restRef} label={label} rows={rest} ticks={null} stalePaths={NOTHING_STALE} isActing={false} {...part} />
  );
  if (!hasOwnGroup(stopped)) return rest.length > 0 ? list(t("files.title")) : null;
  const says = t("merge.clean", { count: stopped.clean });
  return (
    <>
      {stopped.files.length > 0 ? <ConflictList ref={conflictsRef} files={stopped.files} {...part} /> : null}
      {stopped.clean > 0 ? (
        <button
          type="button"
          aria-expanded={isRestOpen}
          aria-controls={id}
          data-testid="git-merged-clean"
          onClick={() => onRestOpen(!isRestOpen)}
          className="mt-2 flex h-7 w-full items-center gap-3 rounded-chip text-left text-body text-[color:var(--color-text-secondary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] @max-[1036px]/git:gap-2.5"
        >
          <span aria-hidden className="flex w-4 shrink-0 justify-center">
            <Chevron size={ICON_SIZE.sm} />
          </span>
          {says}
        </button>
      ) : null}
      <div id={id}>
        {isRestOpen && stopped.clean > 0 ? (
          <>
            {rest.length > 0 ? list(says) : null}
            {more > 0 ? <p className="flex h-7 items-center pl-7 text-body text-[color:var(--color-text-tertiary)] @max-[1036px]/git:pl-6.5">{t("moreSlugs", { count: more })}</p> : null}
          </>
        ) : null}
      </div>
    </>
  );
}
