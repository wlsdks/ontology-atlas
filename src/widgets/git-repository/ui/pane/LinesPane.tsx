import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { measureElement, useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";

import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";

import { FILE_GAP, FILE_HEADING_HEIGHT, fileHeight } from "../../lib/pane-height";
import { isAwaited, isStale } from "../../model/file-lines";
import type { PaneFile } from "../../model/pane-file";
import type { FileLines } from "../../model/use-file-lines";
import type { RowWords } from "../files/use-row-words";
import { FileBody } from "./FileBody";
import { FileHeading } from "./FileHeading";
import { readingPlace, type ReadingPlace } from "./reading-place";

/** Files laid out above and below those on the screen, whose lines are asked for ahead of the reading. */
const FILES_AHEAD = 3;
/**
 * Whether a file's new height moves the scroll, so the lines being read stay under the eye: when it lies
 * above them, and when the reading goes up into it, for it then grows over the lines already read.
 */
const holdsReading: Virtualizer<HTMLDivElement, Element>["shouldAdjustScrollPositionOnItemSizeChange"] = (file, _, pane) => {
  const at = pane.scrollOffset ?? 0;
  return file.end <= at || (file.start < at && pane.scrollDirection === "backward");
};
/** A file's height as drawn; behind the list of a narrow page nothing has one, so the last known height stays. */
const heightOf: typeof measureElement = (file, entry, virtual) =>
  virtual.scrollElement?.clientHeight === 0
    ? (virtual.measurementsCache[virtual.indexFromElement(file)]?.size ?? 0)
    : measureElement(file, entry, virtual);
/** The narrowest page where the files of a commit stand beside their lines. */
const FILES_BESIDE_FROM = 1160;
/** JetBrains Mono's advance at `text-body`, and what a line has beside its text. */
const LETTER_WIDTH = 7.8;
/** The box's edges, the gutter and the room at the end of a line. */
const BESIDE_TEXT = 86;

export interface PaneHandle {
  /** Brings the file to the pane's top, at once: a roll through thousands of lines explains nothing. */
  jump: (path: string) => void;
  focusHeading: (path: string) => void;
  /** Moves the focus to the element of a file marked `data-focus`, once it is drawn; the reading stays where it is. */
  focusIn: (path: string, mark: string) => void;
  /** Jumps to a file only when its top is out of sight. */
  bringUp: (path: string) => void;
}

/** The files whose lines a person folded away, all of them at once. */
export interface FilesFolding {
  isAllAway: boolean;
  onAll: () => void;
}

/** One continuous read of `files` in the list's order, each under a heading that stays while it is read. */
export function LinesPane({ ref, vaultPath, commit, label, files, lines, top, chooser, titleOver, startAt, tickOf, wordsOf, onInView, onEditor, onEscape, acts }: {
  ref?: Ref<PaneHandle>;
  vaultPath: string;
  /** The commit these files are of; `null` for the uncommitted ones. */
  commit: string | null;
  label: string;
  files: readonly PaneFile[];
  lines: FileLines;
  /** What stands over the first file: the commit these files belong to. */
  top?: ReactNode;
  /** The files to choose from: beside the lines, where they stay while the lines are read, or over them in a narrow page. */
  chooser?: (isBeside: boolean, folding: FilesFolding) => ReactNode;
  /** A heading over the files from this one on. */
  titleOver?: (path: string) => string | null;
  /** The file at the pane's top when it is first drawn. */
  startAt: string | null;
  tickOf: (file: PaneFile) => { ticked: boolean; onTick: (path: string, on: boolean) => void } | null;
  wordsOf: (file: PaneFile) => RowWords;
  onInView: (path: string) => void;
  onEditor: (path: string) => void;
  onEscape: () => void;
  /** What can be done with a file here, and what came of it. */
  acts?: {
    /** The file a question is asked about: the others step back. */
    asked: string | null;
    press: (file: PaneFile) => ReactNode;
    under: (file: PaneFile) => ReactNode;
    /** What stands under a file in conflict that has no lines of its own. `columns` letters fit in a row. */
    body?: (file: PaneFile, columns: number) => ReactNode;
    /** What stands where a file stood. */
    instead: (file: PaneFile) => ReactNode;
    /** Its lines are said to be out of date by what stands under it. */
    saysStale: (file: PaneFile) => boolean;
  };
}) {
  const paneRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const besideRef = useRef<HTMLDivElement | null>(null);
  const [above, setAbove] = useState(0);
  const [columns, setColumns] = useState(80);
  const [paneHeight, setPaneHeight] = useState(0);
  const [isBeside, setBeside] = useState<boolean | null>(null);
  /** What stands over the files is still at the pane's top, and no file is. */
  const [isInWords, setInWords] = useState(top !== undefined);
  useLayoutEffect(() => {
    const pane = paneRef.current;
    const list = listRef.current;
    if (!pane || !list) return undefined;
    const observer = new ResizeObserver(() => {
      setAbove(list.offsetTop);
      setPaneHeight(pane.clientHeight);
      // Behind the list of a narrow page it has no width, and nothing is laid out anew.
      if (pane.clientWidth > 0) setBeside(pane.clientWidth >= FILES_BESIDE_FROM);
      setColumns(Math.max(20, Math.floor((list.clientWidth - BESIDE_TEXT) / LETTER_WIDTH)));
    });
    observer.observe(pane);
    observer.observe(list);
    for (const child of pane.children) observer.observe(child);
    return () => observer.disconnect();
  }, []);

  /** The chooser ends where the pane does, also while the commit's words still stand over it. */
  const fitChooser = useEffectEvent(() => {
    const [pane, beside] = [paneRef.current, besideRef.current];
    if (pane && beside && paneHeight > 0) beside.style.height = `${paneHeight - Math.max(0, above - pane.scrollTop)}px`;
  });
  useLayoutEffect(() => fitChooser(), [paneHeight, above, isBeside]);

  const { state } = lines;
  /** The files of which only the heading stands. */
  const [putAway, setPutAway] = useState<ReadonlySet<string>>(new Set());
  const isAllAway = files.length > 0 && files.every(({ path }) => putAway.has(path));
  const folding: FilesFolding = { isAllAway, onAll: () => setPutAway(isAllAway ? new Set() : new Set(files.map(({ path }) => path))) };
  const places = useMemo(() => new Map(files.map((file, index) => [file.path, index])), [files]);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual owns its measurements; no memoized child receives the virtualizer.
  const virtual = useVirtualizer({
    count: files.length,
    getScrollElement: () => paneRef.current,
    estimateSize: (index) => fileHeight(files[index]!, state, columns, putAway.has(files[index]!.path)),
    getItemKey: useCallback((index: number) => files[index]!.path, [files]),
    overscan: FILES_AHEAD,
    measureElement: heightOf,
    scrollMargin: above,
  });
  useLayoutEffect(() => {
    virtual.shouldAdjustScrollPositionOnItemSizeChange = holdsReading;
  }, [virtual]);
  const drawn = virtual.getVirtualItems();
  const { range, scrollToIndex } = virtual;

  /** The file a press brought up. It counts as the one in view until the person reads on by themselves. */
  const brought = useRef<string | null>(startAt);
  /** Where the person left off, held until they move the pane themselves: the files above it get their heights late. */
  const returning = useRef<ReadingPlace | null>(null);
  const jump = useCallback(
    (path: string) => {
      const index = places.get(path);
      if (index === undefined) return;
      returning.current = null;
      brought.current = path;
      scrollToIndex(index, { align: "start" });
      onInView(path);
    },
    [places, scrollToIndex, onInView],
  );
  const intent = useFocusIntent();
  /** One asked for by its name shows its lines. */
  const bringOut = useCallback((path: string) => setPutAway((away) => (away.has(path) ? new Set([...away].filter((each) => each !== path)) : away)), []);
  const toggleFile = (path: string) => {
    if (putAway.has(path)) return bringOut(path);
    setPutAway(new Set([...putAway, path]));
    // Its heading was held at the pane's top over lines that are gone now.
    const start = virtual.measurementsCache[places.get(path) ?? -1]?.start;
    if (start !== undefined && start < (virtual.scrollOffset ?? 0)) jump(path);
    return undefined;
  };
  useImperativeHandle(ref, () => ({
    jump: (path) => {
      bringOut(path);
      jump(path);
    },
    focusHeading: (path) => {
      bringOut(path);
      jump(path);
      intent.focus(() => {
        const pane = paneRef.current;
        const heading = pane?.querySelector<HTMLElement>(`[data-pane-file="${CSS.escape(path)}"] [data-file-heading]`);
        if (!pane || !heading) return null;
        // Drawn before the pane has scrolled to it, a heading is taken out again and the focus with it.
        const start = virtual.measurementsCache[places.get(path) ?? -1]?.start;
        return start !== undefined && Math.abs(pane.scrollTop - start) < 1 ? heading : null;
      }, { preventScroll: true });
    },
    focusIn: (path, mark) => {
      intent.focus(() => paneRef.current?.querySelector<HTMLElement>(`[data-pane-file="${CSS.escape(path)}"] [data-focus="${mark}"]`), { preventScroll: true });
    },
    bringUp: (path) => {
      const top = virtual.measurementsCache[places.get(path) ?? -1]?.start;
      const at = virtual.scrollOffset ?? 0;
      if (top !== undefined && (top < at || top > at + paneHeight - FILE_HEADING_HEIGHT)) jump(path);
    },
  }), [jump, bringOut, intent, virtual, places, paneHeight]);
  /** To the file before or after, with the focus on the same press there, or on the other at an end. */
  /** One that a person put away leaves a sentence in its place, and is no file to count or to step to. */
  const standing = files.filter((file) => !file.isGone);
  const stepFile = (index: number, by: 1 | -1) => {
    const next = standing[index + by];
    if (!next) return;
    jump(next.path);
    const isEnd = standing[index + 2 * by] === undefined;
    const press = by === 1 !== isEnd ? "next" : "previous";
    intent.focus(() => paneRef.current?.querySelector<HTMLElement>(`[data-pane-file="${CSS.escape(next.path)}"] [data-focus="${press}"]`), { preventScroll: true });
  };
  const readsOn = () => {
    brought.current = null;
    returning.current = null;
  };

  // Room for the last file to stand at the top too, or the heading there would be another file's than the one pressed.
  const lastHeight = virtual.measurementsCache.at(-1)?.size ?? 0;
  const under = Math.max(0, paneHeight - lastHeight);

  const hasFiles = files.length > 0;
  const place = useMemo(() => readingPlace(vaultPath, commit), [vaultPath, commit]);
  const begin = useEffectEvent(() => {
    const left = place.read();
    if (left && left.mark === startAt && (left.path === null || places.has(left.path))) {
      returning.current = left;
      return;
    }
    if (startAt !== null && startAt !== files[0]?.path) jump(startAt);
  });
  useLayoutEffect(() => {
    if (hasFiles) begin();
  }, [hasFiles]);
  /** A narrow page hides the lines behind the list, and an engine may drop a hidden box's scroll. */
  const wasHidden = useRef(false);
  const comeBack = useEffectEvent(() => {
    if (brought.current !== null) jump(brought.current);
    else returning.current = place.read();
  });
  useLayoutEffect(() => {
    if (paneHeight > 0 && wasHidden.current) comeBack();
    wasHidden.current = paneRef.current?.clientHeight === 0;
  }, [paneHeight]);
  // After every render: the file's place is told by the heights above it, which are corrected as their lines land.
  useLayoutEffect(() => {
    const pane = paneRef.current;
    const left = returning.current;
    if (!pane || !left || listRef.current?.offsetTop !== above) return;
    const start = left.path === null ? 0 : virtual.measurementsCache[places.get(left.path) ?? -1]?.start;
    if (start === undefined) returning.current = null;
    else if (Math.abs(pane.scrollTop - start - left.into) >= 1) virtual.scrollToOffset(start + left.into);
  });
  const readWords = useEffectEvent(() => {
    if (paneRef.current && listRef.current) setInWords(top !== undefined && paneRef.current.scrollTop < listRef.current.offsetTop);
  });
  const keepPlace = useEffectEvent(() => {
    const pane = paneRef.current;
    // Until the words above the files are measured, the pane's top reads as the first file's.
    const isMeasured = listRef.current?.offsetTop === above;
    if (!pane || paneHeight === 0 || returning.current || !hasFiles || !isMeasured) return;
    const top = virtual.getVirtualItemForOffset(pane.scrollTop);
    const isInFile = top !== undefined && top.start <= pane.scrollTop;
    place.keep({ mark: startAt, path: isInFile ? (files[top.index]?.path ?? null) : null, into: pane.scrollTop - (isInFile ? top.start : 0) });
  });
  useEffect(() => {
    const pane = paneRef.current;
    const keep = () => {
      readWords();
      fitChooser();
      keepPlace();
    };
    pane?.addEventListener("scroll", keep, { passive: true });
    return () => pane?.removeEventListener("scroll", keep);
  }, []);
  // The mark moves after the scroll that moved it.
  useEffect(() => keepPlace(), [startAt]);

  // The file whose lines cross the pane's top; a commit's own words are above every file.
  const atTop = range ? virtual.getVirtualItemForOffset((virtual.scrollOffset ?? 0) + 1) : undefined;
  const topPath = atTop ? (files[atTop.index]?.path ?? null) : null;
  const say = useEffectEvent((path: string) => {
    if (brought.current === null || !places.has(brought.current)) onInView(path);
  });
  useEffect(() => {
    if (topPath !== null) say(topPath);
  }, [topPath]);

  const from = drawn[0]?.index ?? 0;
  const to = drawn.at(-1)?.index ?? -1;
  const { askNear, markSeen } = lines;
  useEffect(() => {
    // The nearest first: from the screen's first file down, then those above it.
    const first = range?.startIndex ?? from;
    askNear([...files.slice(first, to + 1), ...files.slice(from, first)]);
  }, [files, from, to, range?.startIndex, askNear]);
  useEffect(() => {
    if (!range) return;
    const read = files.slice(range.startIndex, range.endIndex + 1).filter((file) => !putAway.has(file.path) && !file.conflict && state.held.get(file.path)?.answer.content.form === "lines");
    if (read.length > 0) markSeen(read.map((file) => file.path));
  }, [files, range, state.held, putAway, markSeen]);

  return (
    <div
      ref={paneRef}
      role="region"
      aria-label={label}
      tabIndex={0}
      data-testid="git-lines"
      onWheel={readsOn}
      onTouchMove={readsOn}
      onPointerDown={readsOn}
      onKeyDown={(event) => {
        if (event.key === "Escape") onEscape();
        else readsOn();
      }}
      className="relative min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [overflow-anchor:none] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset"
    >
      {top ? <div>{top}{isBeside === false ? chooser?.(false, folding) : null}</div> : null}
      {/* The first file's box stands free of the line over it; under the words the row of the files keeps them apart. */}
      <div className={cn("flex items-start", !(chooser && isBeside === false) && "pt-2")}>
        {chooser && isBeside ? <div ref={besideRef} className="sticky top-0 w-(--git-files-w) shrink-0">{chooser(true, folding)}</div> : null}
        <div ref={listRef} className="relative min-w-0 flex-1 transition-none" style={{ height: virtual.getTotalSize() + under }}>
          {drawn.map((item) => {
            const file = files[item.index]!;
            const stale = isStale(file, state);
            const isAway = putAway.has(file.path);
            const isWaiting = !isAway && isAwaited(file, state);
            const tick = tickOf(file);
            return (
              <section
                key={item.key}
                ref={virtual.measureElement}
                data-index={item.index}
                data-pane-file={file.path}
                aria-label={file.path}
                className={cn("absolute inset-x-0 transition-none", acts?.asked && acts.asked !== file.path && "opacity-(--opacity-stepped-back)", "px-2 @max-fold/page:px-[calc(var(--git-edge)-0.75rem)]", file.row ? "[--name-edge:59px]" : "[--name-edge:31px]")}
                // Not a transform: a sticky heading takes its place from the layout and would stand elsewhere.
                // Until its lines land a file keeps the room it was given, so those below it stay put.
                style={{ top: item.start - above, paddingBottom: FILE_GAP, minHeight: isWaiting ? item.size : undefined }}
              >
                {titleOver?.(file.path) ? (
                  <h2 className="px-3 pt-3 pb-2 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{titleOver(file.path)}</h2>
                ) : null}
                {file.isGone ? (
                  acts?.instead(file)
                ) : (
                  // Clipped, not hidden: a box that scrolls would keep its heading from staying at the pane's top.
                  <div className="overflow-clip rounded-card border border-[color:var(--color-border-soft)]">
                    <FileHeading
                      file={file}
                      words={wordsOf(file)}
                      isAway={isAway}
                      onToggle={() => toggleFile(file.path)}
                      tick={tick}
                      onRenew={stale && !acts?.saysStale(file) ? lines.renew : null}
                      press={acts?.press(file)}
                      place={standing.length > 1 ? { at: standing.indexOf(file) + 1, of: standing.length, isPinned: !isInWords && item.index === atTop?.index, onStep: (by) => stepFile(standing.indexOf(file), by) } : null}
                    >
                      {acts?.under(file)}
                    </FileHeading>
                    {isAway ? null : file.conflict && !file.hasLines ? acts?.body?.(file, columns) : (
                      <FileBody
                        file={file}
                        state={state}
                        stale={stale}
                        ticked={tick?.ticked ?? false}
                        columns={columns}
                        onOpen={lines.open}
                        onRenew={lines.renew}
                        onEditor={onEditor}
                      />
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
