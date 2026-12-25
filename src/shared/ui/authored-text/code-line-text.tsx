import { codeLinePieces } from "@/shared/lib/code-line-pieces";

/** A line's text with each control drawn as its code point, so the order shown is the order stored. */
export function CodeLineText({ line }: { line: string }) {
  return codeLinePieces(line).map((piece, index) =>
    piece.kind === "text" ? (
      piece.text
    ) : (
      <span
        key={index}
        data-testid="code-line-control"
        className="mx-px rounded-chip border border-[color:var(--color-status-warning)] px-0.5 text-label text-[color:var(--color-status-warning)]"
      >
        {piece.codePoint}
      </span>
    ),
  );
}
