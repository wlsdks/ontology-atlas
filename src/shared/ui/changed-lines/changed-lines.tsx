import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { lineReaderOf, runsOfPieces, type CodeInk, type InkedRun, type LineReader } from "@/shared/lib/code-ink/code-ink";

import { CodeLineText } from "../authored-text/code-line-text";
import { rootFontPx } from "../tokens/root-font-size";
import { linesHeight } from "./lines-height";

export interface ChangedLine {
  /** `gap` stands between two places of a file. */
  kind: "same" | "removed" | "added" | "gap";
  old: number | null;
  new: number | null;
  pieces: readonly { text: string; marked: boolean }[];
}

/** Lines drawn as one. A part is an empty box until it comes near the screen. */
const PART = 30;
/** How far outside the window a part is drawn: a fling's worth, so nobody meets the empty box. */
const NEAR = 1200;
/** `--leading-terminal`, in parts of the root's letters. */
const TERMINAL_LINE = 20 / 16;

const INK: Record<ChangedLine["kind"], string> = {
  same: "text-[color:var(--color-text-secondary)]",
  gap: "",
  added: "text-[color:var(--color-text-primary)]",
  removed: "text-[color:var(--color-text-tertiary)]",
};
const SYNTAX: Record<CodeInk, string> = {
  comment: "text-[color:var(--color-text-tertiary)]",
  string: "text-[color:var(--color-code-string)]",
  keyword: "text-[color:var(--color-code-keyword)]",
  number: "text-[color:var(--color-code-number)]",
};
const BAND = {
  added: "bg-[color:var(--git-code-now)]",
  removed: "bg-[color:var(--git-code-before)]",
} as const;
const MARK = {
  added: "rounded-micro bg-[color:var(--color-success-a35)] text-inherit",
  removed: "rounded-micro bg-[color:var(--color-danger-a32)] text-[color:var(--color-text-secondary)]",
} as const;
const SIGN = {
  added: { text: "+", ink: "text-[color:var(--color-status-success)]" },
  removed: { text: "−", ink: "text-[color:var(--color-danger-text)]" },
} as const;

/**
 * Changed code as Git has it: the old line, the new line, the unchanged ones around them, each with its
 * number and sign. The old line lies lower, in quiet letters without syntax, and the new one stands over it, a
 * little apart; marks tell words apart. A removed line has no number, so the numbers beside the code only run upward. A file that is all new or all gone has nothing to tell its
 * lines apart from: signs alone, and the numbers it had. Numbers, signs and the words only a screen reader
 * hears are left out of a copy.
 */
export const ChangedLines = memo(function ChangedLines({ lines, path, labels, columns, measured = false, besideTerminal = false }: {
  lines: readonly ChangedLine[];
  /** The file they are of: its name tells the language they are read in. */
  path?: string;
  /** Heard before a changed line's text. */
  labels: { added: string; removed: string };
  /** Letters a row holds, for the height of the parts not laid out yet. */
  columns: number;
  /** Wraps at a readable measure, for prose; the bands still run to the edge. */
  measured?: boolean;
  /** In the letters and rows of a terminal it stands over. */
  besideTerminal?: boolean;
}) {
  const parts = useMemo(() => {
    const cut: (readonly ChangedLine[])[] = [];
    for (let start = 0; start < lines.length; start += PART) cut.push(lines.slice(start, start + PART));
    return cut;
  }, [lines]);
  const reader = useMemo(() => (path === undefined ? null : lineReaderOf(path)), [path]);
  const isOneKind = lines.every((line) => line.kind === "added") || lines.every((line) => line.kind === "removed");
  return (
    <div data-testid="changed-lines" className={cn("[font-variant-ligatures:none] [tab-size:2]", besideTerminal ? "font-terminal text-terminal leading-terminal [--git-code-line-h:var(--leading-terminal)]" : "font-mono text-body leading-[var(--git-code-line-h)]")}>
      {parts.map((part, index) => {
        const rows = () => part.map((line, at) => <Line key={at} line={line} isAfterOld={line.kind === "added" && (part[at - 1] ?? parts[index - 1]?.at(-1))?.kind === "removed"} reader={reader} labels={labels} measured={measured} isOneKind={isOneKind} />);
        return parts.length === 1 ? rows() : (
          <Part key={index} height={linesHeight(part, columns, besideTerminal ? TERMINAL_LINE * rootFontPx() : undefined)}>
            {rows}
          </Part>
        );
      })}
    </div>
  );
});

/** Draws its lines once it is near the window and keeps them: away from it the browser skips them. */
function Part({ height, children }: { height: number; children: () => ReactNode }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [isDrawn, setIsDrawn] = useState(false);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (isDrawn || !box) return undefined;
    // Before the first paint, so a jump into the middle of a file never shows an empty box.
    const { top, bottom } = box.getBoundingClientRect();
    if (bottom > -NEAR && top < window.innerHeight + NEAR) {
      setIsDrawn(true);
      return undefined;
    }
    const observer = new IntersectionObserver((seen) => {
      if (seen.some((each) => each.isIntersecting)) setIsDrawn(true);
    }, { root: scrollerOf(box), rootMargin: `${NEAR}px 0px` });
    observer.observe(box);
    return () => observer.disconnect();
  }, [isDrawn]);
  const style: CSSProperties = isDrawn ? { contentVisibility: "auto", containIntrinsicBlockSize: `auto ${height}px` } : { height };
  return (
    <div ref={boxRef} style={style}>
      {isDrawn ? children() : null}
    </div>
  );
}

/** A margin reaches outside only the observer's own root, so that has to be the box that scrolls. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let at = element.parentElement; at; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

/** A piece's text by its syntax. A piece without any is one run. */
function InkedText({ runs }: { runs: readonly InkedRun[] }) {
  return runs.map((run, at) =>
    run.ink === null ? <CodeLineText key={at} line={run.text} /> : (
      <span key={at} className={SYNTAX[run.ink]}>
        <CodeLineText line={run.text} />
      </span>
    ),
  );
}

/** Letters of a line that is still read as code: a minified one would be an element for every few. */
const LONGEST_INKED = 2_000;

const Line = memo(function Line({ line, isAfterOld, reader, labels, measured, isOneKind }: { line: ChangedLine; /** The first new line under the old ones it replaces. */ isAfterOld: boolean; reader: LineReader | null; labels: { added: string; removed: string }; measured: boolean; isOneKind: boolean }) {
  if (line.kind === "gap") {
    return (
      <div aria-hidden className="flex h-(--git-code-line-h) items-center pl-(--git-code-gutter)">
        <span className="h-px w-full bg-[color:var(--color-divider)]" />
      </div>
    );
  }
  const kind = line.kind === "same" ? null : line.kind;
  const text = line.pieces.map((piece) => piece.text).join("");
  const read = reader && kind !== "removed" && text.length <= LONGEST_INKED ? runsOfPieces(reader(text), line.pieces) : null;
  return (
    <div data-line={line.kind} className={cn("flex pr-4", INK[line.kind], kind && !isOneKind && BAND[kind], isAfterOld && "mt-0.5")}>
      <span aria-hidden className="flex w-(--git-code-gutter) shrink-0 select-none">
        <span className={cn("min-w-0 flex-1 text-right text-label leading-[inherit]", kind ? "text-[color:var(--color-text-tertiary)]" : "text-[color:var(--color-text-quaternary)]")}>
          {line.new ?? (isOneKind ? line.old : null)}
        </span>
        <span className={cn("w-1/3 text-center", kind && SIGN[kind].ink)}>{kind && SIGN[kind].text}</span>
      </span>
      <span className={cn("min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]", measured && "max-w-[120ch]")}>
        {kind ? <span className="sr-only select-none">{labels[kind]} </span> : null}
        {line.pieces.map((piece, at) =>
          piece.marked && kind ? (
            <mark key={at} className={MARK[kind]}>
              <CodeLineText line={piece.text} />
            </mark>
          ) : (
            read ? <InkedText key={at} runs={read[at]!.runs} /> : <CodeLineText key={at} line={piece.text} />
          ),
        )}
        {/* An empty line still holds its row, and stays a line in a copy. */}
        {line.pieces.every((piece) => piece.text === "") ? <br /> : null}
      </span>
    </div>
  );
});
