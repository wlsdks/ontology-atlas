import { memo, useLayoutEffect, useRef, useState } from "react";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { cn } from "@/shared/lib/cn";
import { splitHighlightSegments } from "@/shared/lib/search-match/highlight-match";
import { RowButton } from "@/shared/ui";

import { cutFrontAt } from "../../lib/cut-front";
import { ListLine } from "../ListLine";

/** `text` with the words a search found on a ground of their own. */
function Found({ text, found }: { text: string; found: string | null }) {
  const segments = found ? splitHighlightSegments(text, found) : null;
  if (!segments) return text;
  return segments.map((segment, index) =>
    segment.match ? (
      <mark key={index} className="rounded-micro bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]">
        {segment.text}
      </mark>
    ) : (
      segment.text
    ),
  );
}

/** About how many letters of `text` the box holds: a tenth fewer, since they differ in width. */
const roomIn = (box: HTMLElement, text: string) => Math.floor((0.9 * box.clientWidth * text.length) / box.scrollWidth);

/** A subject on one line. Where a found word falls past its cut, the front is cut instead, so the word stays in sight. */
function Subject({ text, found, room, className }: { text: string; found: string | null; room: number; className: string }) {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const fits = `${text}|${found}|${room}`;
  const [cut, setCut] = useState({ fits, from: 0 });
  if (cut.fits !== fits) setCut({ fits, from: 0 });
  // Where the word falls is known only once it is laid out; the answer is drawn before anything is painted.
  /* eslint-disable react-hooks/set-state-in-effect */
  useLayoutEffect(() => {
    const box = boxRef.current;
    const mark = box?.querySelector("mark");
    if (!box || !mark || cut.from > 0) return;
    if (mark.getBoundingClientRect().right <= box.getBoundingClientRect().right) return;
    const first = splitHighlightSegments(text, found ?? "")?.[0];
    if (first && !first.match) setCut({ fits, from: cutFrontAt(text, first.text.length, roomIn(box, text)) });
  }, [fits, cut.from, text, found]);
  /* eslint-enable react-hooks/set-state-in-effect */
  return (
    <span ref={boxRef} title={text} className={cn("min-w-0 flex-1 truncate text-body", className)}>
      {cut.from > 0 ? (
        <>
          <span className="sr-only">{text.slice(0, cut.from)}</span>
          <span aria-hidden>…</span>
        </>
      ) : null}
      <Found text={text.slice(cut.from)} found={found} />
    </span>
  );
}

/** One past commit: its subject, its author where it is another person, and when it was made. */
export const CommitRow = memo(function CommitRow({ commit, index, top, height, when, author, found, room, isOpen, tabIndex, onOpen, onFocus }: {
  commit: GitPastCommit;
  index: number;
  top: number;
  height: number;
  when: string;
  author: string | null;
  found: string | null;
  /** The column's width: a change of it fits the subject again. */
  room: number;
  isOpen: boolean;
  tabIndex: number;
  onOpen: (hash: string) => void;
  onFocus: (index: number) => void;
}) {
  return (
    <ListLine
      top={top}
      height={height}
      data-testid="git-commit-row"
      className={cn(
        "-inset-x-3 rounded-chip hover:bg-[color:var(--color-overlay-1)]",
        isOpen && "bg-[color:var(--color-elevated)] hover:bg-[color:var(--color-elevated)]",
      )}
    >
      <RowButton
        size="sm"
        data-row-index={index}
        tabIndex={tabIndex}
        aria-current={isOpen ? "true" : undefined}
        onFocus={() => onFocus(index)}
        onClick={() => onOpen(commit.hash)}
        className="h-7 min-w-0 gap-4 px-3 py-0"
      >
        <Subject
          text={commit.subject}
          found={found}
          room={room}
          className={
            isOpen
              ? "text-[color:var(--color-text-primary)]"
              : commit.merge
                ? "text-[color:var(--color-text-quaternary)]"
                : "text-[color:var(--color-text-secondary)]"
          }
        />
        {author !== null ? (
          <span className="max-w-32 shrink-0 truncate text-label text-[color:var(--color-text-tertiary)]">
            <Found text={author} found={found} />
          </span>
        ) : null}
        <span className="shrink-0 text-label whitespace-nowrap text-[color:var(--color-text-tertiary)] tabular-nums">{when}</span>
      </RowButton>
    </ListLine>
  );
});
