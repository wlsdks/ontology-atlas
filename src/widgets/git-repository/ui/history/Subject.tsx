import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/shared/lib/cn";
import { splitHighlightSegments } from "@/shared/lib/search-match/highlight-match";

import { cutFrontAt } from "../../lib/cut-front";

/** `text` with the words a search found on a ground of their own. */
export function Found({ text, found }: { text: string; found: string | null }) {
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
export function Subject({ id, text, quiet = "", whole = text, found, room, className }: { id?: string; text: string; /** What `text` starts with that steps back. */ quiet?: string; /** What the hover says, where `text` leaves something out. */ whole?: string; found: string | null; room: number; className: string }) {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const fits = `${text}|${found}|${room}`;
  const [cut, setCut] = useState({ fits, from: 0 });
  if (cut.fits !== fits) setCut({ fits, from: 0 });
  // Where the word falls is known only once it is laid out; the answer is drawn before anything is painted.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const mark = box?.querySelector("mark");
    if (!box || !mark || cut.from > 0) return;
    if (mark.getBoundingClientRect().right <= box.getBoundingClientRect().right) return;
    const first = splitHighlightSegments(text, found ?? "")?.[0];
    if (first && !first.match) setCut({ fits, from: cutFrontAt(text, first.text.length, roomIn(box, text)) });
  }, [fits, cut.from, text, found]);
  return (
    <span ref={boxRef} id={id} title={whole} className={cn("min-w-0 flex-1 truncate text-body", className)}>
      {cut.from > 0 ? (
        <>
          <span className="sr-only">{text.slice(0, cut.from)}</span>
          <span aria-hidden>…</span>
        </>
      ) : null}
      {quiet !== "" && cut.from === 0 && found === null ? <span className="text-[color:var(--color-text-tertiary)]">{quiet}</span> : null}
      <Found text={text.slice(cut.from === 0 && found === null ? quiet.length : cut.from)} found={found} />
    </span>
  );
}
