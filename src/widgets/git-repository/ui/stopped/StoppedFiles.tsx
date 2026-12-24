import { useId, type ReactNode, type Ref, type RefObject } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitStopped } from "@/shared/lib/git/repository/merge";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { hasOwnGroup } from "../../model/conflicts";
import { goesIntoMerge } from "../../model/others-at-stop";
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

/**
 * The files in conflict, those the act changed without one, and the person's own changes beside a merge.
 * Nothing here has a tick.
 */
export function StoppedFiles({ conflictsRef, restRef, ownRef, stopped, names, rest, isRestOpen, onRestOpen, own, isOwnOpen, onOwnOpen, ...part }: ListPart & {
  conflictsRef: Ref<ListHandle>;
  restRef: Ref<ListHandle>;
  ownRef: Ref<ListHandle>;
  stopped: GitStopped;
  names: ReadonlyMap<string, string>;
  /** The rows of the other files: those the act changed, or every changed one where it left no conflict. */
  rest: readonly GitChangedRow[];
  isRestOpen: boolean;
  onRestOpen: (open: boolean) => void;
  own: readonly GitChangedRow[];
  isOwnOpen: boolean;
  onOwnOpen: (open: boolean) => void;
}) {
  const t = useTranslations("atlasGit");
  const more = stopped.clean - rest.length;
  const list = (label: string) => (
    <FileList ref={restRef} label={label} rows={rest} names={names} ticks={null} stalePaths={NOTHING_STALE} isActing={false} {...part} />
  );
  if (!hasOwnGroup(stopped)) return rest.length > 0 ? list(t("files.title")) : null;
  const saysRest = t("merge.clean", { count: stopped.clean });
  const saysOwn = t("merge.others", { count: own.length });
  return (
    <>
      {stopped.files.length > 0 ? <ConflictList ref={conflictsRef} files={stopped.files} {...part} /> : null}
      {stopped.clean > 0 ? (
        <Group says={saysRest} testId="git-merged-clean" isOpen={isRestOpen} onOpen={onRestOpen}>
          {rest.length > 0 ? list(saysRest) : null}
          {more > 0 ? <p className="flex h-7 items-center pl-7 text-body text-[color:var(--color-text-tertiary)] @max-[1036px]/git:pl-6.5">{t("moreSlugs", { count: more })}</p> : null}
        </Group>
      ) : null}
      {own.length > 0 ? (
        <Group says={saysOwn} testId="git-merge-others" isOpen={isOwnOpen} onOpen={onOwnOpen}>
          <FileList ref={ownRef} label={saysOwn} rows={own} names={names} ticks={null} stalePaths={NOTHING_STALE} isActing={false} goesIn={goesIntoMerge} {...part} />
        </Group>
      ) : null}
    </>
  );
}

/** A row that opens its files under it. */
function Group({ says, testId, isOpen, onOpen, children }: { says: string; testId: string; isOpen: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  const id = useId();
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        data-testid={testId}
        onClick={() => onOpen(!isOpen)}
        className="mt-2 flex h-7 w-full items-center gap-3 rounded-chip text-left text-body text-[color:var(--color-text-secondary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] @max-[1036px]/git:gap-2.5"
      >
        <span aria-hidden className="flex w-4 shrink-0 justify-center">
          <Chevron size={ICON_SIZE.sm} />
        </span>
        {says}
      </button>
      <div id={id}>{isOpen ? children : null}</div>
    </>
  );
}
