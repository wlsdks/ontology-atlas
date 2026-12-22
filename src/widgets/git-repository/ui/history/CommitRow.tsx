import { memo } from "react";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { cn } from "@/shared/lib/cn";
import { splitHighlightSegments } from "@/shared/lib/search-match/highlight-match";
import { RowButton } from "@/shared/ui";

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

/** One past commit: its subject, its author where it is another person, and when it was made. */
export const CommitRow = memo(function CommitRow({ commit, index, top, height, when, author, found, isOpen, tabIndex, onOpen, onFocus }: {
  commit: GitPastCommit;
  index: number;
  top: number;
  height: number;
  when: string;
  author: string | null;
  found: string | null;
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
        <span
          title={commit.subject}
          className={cn(
            "min-w-0 flex-1 truncate text-body",
            isOpen
              ? "text-[color:var(--color-text-primary)]"
              : commit.merge
                ? "text-[color:var(--color-text-quaternary)]"
                : "text-[color:var(--color-text-secondary)]",
          )}
        >
          <Found text={commit.subject} found={found} />
        </span>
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
