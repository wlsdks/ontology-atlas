import { describe, expect, it } from "vitest";

import type { AnswerReview } from "@/shared/lib/open-vault/library-protocol";
import type { AnswerRewrite } from "../../lib/questions/answer-rewrites";
import { answerBandState, answerNews, newsSource } from "./answer-band";

const asks = (moved: Partial<AnswerReview>): AnswerReview => ({ slug: "wiki/answers/a", changed: [], missing: [], pages: [], arrived: [], ...moved });
const ready = { phase: "ready", asks: null } as AnswerRewrite;
const base = { replacedBy: null, rewrite: null, asks: null, readsDraft: false };

describe("answerBandState", () => {
  it("says nothing over an answer nothing moved under", () => {
    expect(answerBandState(base)).toBeNull();
  });

  it("puts what the person has under way before what moved", () => {
    const moved = asks({ arrived: ["sources/new.md"] });
    expect(answerBandState({ ...base, asks: moved })?.kind).toBe("asks");
    expect(answerBandState({ ...base, asks: moved, rewrite: { phase: "writing", asks: moved, startedAt: 1 } })?.kind).toBe("writing");
    expect(answerBandState({ ...base, asks: moved, rewrite: { phase: "stopped", asks: moved } })?.kind).toBe("stopped");
    expect(answerBandState({ ...base, asks: moved, rewrite: ready, readsDraft: true })?.kind).toBe("ready");
    expect(answerBandState({ ...base, asks: moved, rewrite: ready })?.kind).toBe("waits");
  });

  it("offers no rewrite of an answer another one already replaced", () => {
    const replacedBy = { slug: "wiki/answers/b", says: "Within 14 days." };
    expect(answerBandState({ ...base, replacedBy, asks: asks({ changed: ["a.md"] }), rewrite: ready })).toEqual({ kind: "replaced", ...replacedBy });
  });
});

describe("answerNews", () => {
  const title = (slug: string) => `The ${slug} page`;

  it("names the files or pages of the one thing that moved", () => {
    expect(answerNews(asks({ arrived: ["sources/b/new.md"] }), title)).toEqual([{ kind: "arrived", names: ["new"] }]);
    expect(answerNews(asks({ pages: ["wiki/refunds"] }), title)).toEqual([{ kind: "pages", names: ["The wiki/refunds page"] }]);
  });

  it("says of each thing how it moved, what is gone first", () => {
    expect(answerNews(asks({ arrived: ["new.md"], missing: ["gone.md"], changed: ["old.md"] }), title))
      .toEqual([{ kind: "missing", names: ["gone"] }, { kind: "changed", names: ["old"] }, { kind: "arrived", names: ["new"] }]);
  });
});

describe("newsSource", () => {
  it("names a rewrite after its one new source, and after none when there are several", () => {
    expect(newsSource(asks({ arrived: ["x/new.md"], changed: ["old.md"] }))).toEqual({ kind: "arrived", name: "new" });
    expect(newsSource(asks({ changed: ["old.md"] }))).toEqual({ kind: "changed", name: "old" });
    expect(newsSource(asks({ arrived: ["a.md", "b.md"] }))).toBeNull();
    expect(newsSource(null)).toBeNull();
  });
});
