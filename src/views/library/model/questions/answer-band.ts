import type { AnswerReview } from "@/shared/lib/open-vault/library-protocol";
import { citedFileName } from "@/shared/lib/library/citation-words";
import type { AnswerRewrite } from "../../lib/questions/answer-rewrites";

/** What the band over a saved answer says; it is one at a time. */
export type AnswerBandState =
  | { kind: "asks"; asks: AnswerReview }
  | { kind: "ready"; ready: Extract<AnswerRewrite, { phase: "ready" }> }
  /** The older answer is open while the new one waits. */
  | { kind: "waits"; ready: Extract<AnswerRewrite, { phase: "ready" }> }
  | { kind: "writing"; asks: AnswerReview | null; startedAt: number }
  | { kind: "failed"; reason: string; detail: string | null }
  | { kind: "stopped" }
  /** Another answer took its place; `says` is that one's first sentence. */
  | { kind: "replaced"; slug: string; says: string };

export function answerBandState({ replacedBy, rewrite, asks, readsDraft, isUnplaced = false }: {
  replacedBy: { slug: string; says: string } | null;
  rewrite: AnswerRewrite | null;
  asks: AnswerReview | null;
  /** The reader shows the draft, not the saved answer. */
  readsDraft: boolean;
  /** The draft has just come and the page is about to say whether it is read; until then it is being written. */
  isUnplaced?: boolean;
}): AnswerBandState | null {
  if (replacedBy) return { kind: "replaced", ...replacedBy };
  switch (rewrite?.phase) {
    case "ready":
      if (isUnplaced) return { kind: "writing", asks: rewrite.asks, startedAt: rewrite.startedAt };
      return { kind: readsDraft ? "ready" : "waits", ready: rewrite };
    case "writing":
      return { kind: "writing", asks: rewrite.asks, startedAt: rewrite.startedAt };
    case "failed":
      return { kind: "failed", reason: rewrite.reason.sentence, detail: rewrite.reason.detail };
    case "stopped":
      return { kind: "stopped" };
    case undefined:
      return asks ? { kind: "asks", asks } : null;
  }
}

/** What moved since an answer was written, as one sentence names it, with the names it stands for. */
export interface AnswerNews {
  kind: "arrived" | "changed" | "missing" | "pages" | "mixed";
  names: string[];
}

export function answerNews(asks: AnswerReview, pageTitle: (slug: string) => string): AnswerNews {
  const names = {
    missing: asks.missing.map((path) => citedFileName(path, asks.missing)),
    changed: asks.changed.map((path) => citedFileName(path, asks.changed)),
    arrived: asks.arrived.map((path) => citedFileName(path, asks.arrived)),
    pages: asks.pages.map(pageTitle),
  };
  const moved = (["missing", "changed", "arrived", "pages"] as const).filter((kind) => names[kind].length > 0);
  return moved.length === 1
    ? { kind: moved[0]!, names: names[moved[0]!] }
    : { kind: "mixed", names: moved.flatMap((kind) => names[kind]) };
}

/** The one source a rewrite is named after: a new one before one that changed. */
export function newsSource(asks: AnswerReview | null): { kind: "arrived" | "changed"; name: string } | null {
  for (const kind of ["arrived", "changed"] as const) {
    const [first, ...others] = asks?.[kind] ?? [];
    if (first !== undefined && others.length === 0) return { kind, name: citedFileName(first, []) };
  }
  return null;
}
