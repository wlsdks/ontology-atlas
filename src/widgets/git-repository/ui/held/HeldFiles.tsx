import { useEffectEvent, useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import { SentencePress } from "@/features/commit-author";
import type { GitHeldAct, GitHeldFile } from "@/shared/lib/git/repository/discard";
import { scrollEdgeMask, useScrollEdges } from "@/shared/lib/overlays/use-scroll-edges";
import { holdFor } from "@/shared/lib/scheduling/delays";
import { MOTION } from "@/shared/motion/tokens";
import { cn } from "@/shared/lib/cn";
import { RowDisclosure } from "@/shared/ui/controls/row-disclosure";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { folderOf, nameOf } from "../../lib/file-names";
import { partsThatDiffer } from "../../lib/folder-forms";
import type { FileSaid } from "../../model/file-acts";
import { FileSentence, type FileSentencePresses } from "../pane/FileSentence";
import { HeldName } from "./HeldName";

const AT = { discard: "held.discardedAt", restore: "held.restoredAt", abort: "held.abortedAt", side: "held.sideAt" } as const;
/** The line's own height at the foot of the column, with its rule. */
export const HELD_LINE = 36;
/** Between the last line of a sentence and what covers the rest. */
const CLEAR = 8;

/** Discards of one minute, one after the other, were one clearing up; every other act is told apart. */
function underOneHeading(acts: readonly GitHeldAct[]) {
  const groups: { first: GitHeldAct; files: { act: GitHeldAct; file: GitHeldFile }[] }[] = [];
  const minute = (act: GitHeldAct) => Math.floor(act.takenAt / 60_000);
  for (const act of acts) {
    const last = groups.at(-1);
    const isNext = last && act.act === "discard" && last.first.act === "discard" && minute(act) === minute(last.first);
    const files = act.files.map((file) => ({ act, file }));
    if (isNext) last.files.push(...files);
    else groups.push({ first: act, files });
  }
  return groups;
}

/**
 * The files that can be put back until Atlas closes: one line, and on a press each file under the act that
 * took it. In the column of the changed files the line keeps to the floor, over `foot`, so the way back is in
 * sight wherever the list is; alone it scrolls by itself, and the rule stands under it.
 */
export function HeldFiles({ vaultPath, acts, isOpen, onOpen, said, room, presses, onPutBack, column }: {
  vaultPath: string;
  acts: readonly GitHeldAct[];
  isOpen: boolean;
  onOpen: (isOpen: boolean) => void;
  said: FileSaid | null;
  room: number;
  presses: FileSentencePresses;
  onPutBack: (act: GitHeldAct, file: GitHeldFile) => void;
  /** The scroller it stands in, and the height of what follows it at the floor; `null` when it stands alone. */
  column: { ref: RefObject<HTMLElement | null>; foot: number } | null;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const id = useId();
  const listRef = useRef<HTMLDivElement | null>(null);
  const saidRef = useRef<HTMLDivElement | null>(null);
  const files = acts.flatMap((act) => act.files);
  const hasFiles = files.length > 0;

  const placeOf = (scroller: HTMLElement) => {
    const box = scroller.getBoundingClientRect();
    return { top: box.top, floor: box.bottom - (column?.foot ?? 0) };
  };
  /** Answers whether it stands at the top now. */
  const bringUp = () => {
    const scroller = column?.ref.current;
    if (!scroller || !listRef.current) return true;
    const list = listRef.current;
    const away = () => list.getBoundingClientRect().top - placeOf(scroller).top - HELD_LINE;
    scroller.scrollBy({ top: away() });
    return Math.abs(away()) < 1;
  };
  // Only a press brings the list up, never a return to a list left open.
  const wasPressed = useRef(false);
  const afterPress = useEffectEvent(() => {
    if (!wasPressed.current) return undefined;
    wasPressed.current = false;
    if (bringUp()) return undefined;
    // Over a short past there is room to scroll that far only once the list has unfolded. Whoever scrolled on
    // meanwhile, or was shown a sentence, keeps their place.
    const reached = column?.ref.current?.scrollTop;
    return holdFor(() => {
      if (column?.ref.current?.scrollTop === reached) bringUp();
    }, MOTION.base.duration * 1_000);
  });
  useLayoutEffect(() => afterPress(), [isOpen]);
  const onPress = () => {
    const scroller = column?.ref.current;
    // Open below the floor, it is brought up rather than closed out of sight.
    if (isOpen && scroller && listRef.current && listRef.current.getBoundingClientRect().top >= placeOf(scroller).floor) return void bringUp();
    wasPressed.current = !isOpen;
    onOpen(!isOpen);
  };

  // Once for each new sentence, not again on a return to it.
  const saidBefore = useRef(said);
  const clearTheFoot = useEffectEvent(() => {
    if (saidBefore.current === said) return;
    saidBefore.current = said;
    const scroller = column ? column.ref.current : listRef.current;
    if (!scroller || !saidRef.current) return;
    scroller.scrollBy({ top: Math.max(0, saidRef.current.getBoundingClientRect().bottom + CLEAR - placeOf(scroller).floor) });
  });
  useLayoutEffect(() => clearTheFoot(), [said]);

  if (!hasFiles) return null;
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  const today = new Date().toDateString();
  const time = (atMs: number) => {
    const at = new Date(atMs);
    return format.dateTime(at, { hour: "numeric", minute: "2-digit", ...(at.toDateString() === today ? {} : { month: "long", day: "numeric" }) });
  };
  const keptParts = (file: GitHeldFile) =>
    partsThatDiffer(
      folderOf(file.path),
      files.filter((other) => other.path !== file.path && nameOf(other.path) === nameOf(file.path)).map((other) => folderOf(other.path)),
    );
  const list = (
    <RowDisclosure open={isOpen} id={id} className="pl-6.5">
      <p className="text-body text-[color:var(--color-text-tertiary)]">{t("held.kept")}</p>
      {underOneHeading(acts).map(({ first, files: taken }) => (
        <section key={first.putBack} aria-labelledby={`${id}-${first.putBack}`}>
          <h3 id={`${id}-${first.putBack}`} className="mt-2.5 flex h-6 items-center text-label text-[color:var(--color-text-secondary)]">
            {t(AT[first.act], { time: time(first.takenAt) })}
          </h3>
          <ul>
            {taken.map(({ act, file }) => (
              <li key={file.putBack}>
                <div className="flex h-7 items-center gap-3">
                  <HeldName path={file.path} kept={keptParts(file)} room={room} />
                  <span className="shrink-0">
                    <SentencePress
                      data-held-press=""
                      aria-label={`${t(file.wasDeleted ? "held.deleteAgain" : "discard.putBack")} ${nameOf(file.path)}`}
                      onClick={() => onPutBack(act, file)}
                    >
                      {t(file.wasDeleted ? "held.deleteAgain" : "discard.putBack")}
                    </SentencePress>
                  </span>
                </div>
                {said?.from === file.putBack ? (
                  <div role="alert" className="pt-0.5 pb-1.5">
                    <div ref={saidRef}>
                      <FileSentence vaultPath={vaultPath} said={said} presses={presses} />
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </RowDisclosure>
  );
  return (
    <section data-testid="git-held" className="contents">
      <div
        data-testid="git-held-line"
        data-closes-up=""
        style={column ? { bottom: column.foot } : undefined}
        className={cn("flex shrink-0 items-end", column ? "sticky z-1 mt-5 h-9 border-t border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)]" : "mt-3")}
      >
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={id}
          onClick={onPress}
          className="flex h-7 w-full items-center gap-2.5 rounded-chip text-left text-body text-[color:var(--color-text-secondary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
        >
          <span aria-hidden className="flex w-4 shrink-0 justify-center">
            <Chevron size={ICON_SIZE.sm} />
          </span>
          {t("held.count", { count: files.length })}
        </button>
      </div>
      {column ? <div ref={listRef} data-closes-up="">{list}</div> : <OwnScroller ref={listRef}>{list}</OwnScroller>}
    </section>
  );
}

function OwnScroller({ ref, children }: { ref: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const edges = useScrollEdges(ref);
  return (
    <div ref={ref} style={scrollEdgeMask(edges)} className="max-h-73 shrink-0 overflow-y-auto overscroll-contain [scrollbar-width:none]">
      {children}
    </div>
  );
}
