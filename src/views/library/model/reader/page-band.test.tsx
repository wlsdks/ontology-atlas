import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it } from "vitest";

import type { WikiTemplateProblem } from "@/features/library";

import ko from "../../../../../messages/ko.json";
import { pageBandContent, problemNote } from "./page-band";

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={ko}>{children}</IntlProvider>;
const t = () => renderHook(() => useTranslations("library"), { wrapper }).result.current;
const problem = (code: string, line?: number, values?: Record<string, string>, key = code): WikiTemplateProblem => ({ code, message: "", line, detail: { key, values } });

const UNCITED = problem("uncited-fact", 19);
const LINK = problem("dangling-wikilink", 15, { target: "wiki/nowhere" });
const CAPITALS = problem("bad-citation", 21, { text: "[[src:sources/a.md#L3]]", right: "[[src:sources/a.md#l3]]" }, "bad-citation-capitals");
const said = (changedSources: { path: string; name: string }[], problems: WikiTemplateProblem[]) => {
  const content = pageBandContent({ changedSources, problems, t: t() });
  return content && { rows: content.rows.map((row) => row.sentence), more: content.more };
};

describe("the band over an open page", () => {
  it("leads with the changed source, then goes down the page line by line", () => {
    expect(said([{ path: "sources/refund-policy.md", name: "refund-policy.md" }], [UNCITED, LINK])).toEqual({
      rows: [
        "이 문서를 쓴 뒤에 refund-policy.md가 바뀌었어요",
        "15행: nowhere 문서가 이 폴더에 없어요",
        "19행: 이 사실을 어느 자료에서 알았는지 적혀 있지 않아요",
      ],
      more: 0,
    });
  });

  it("says a mark written in capitals is written wrongly and how to write it", () => {
    expect(said([], [CAPITALS])?.rows).toEqual(["21행: 근거 표시는 #L3이 아니라 #l3처럼 소문자로 적어요"]);
    expect(problemNote(CAPITALS, t())).toContain("[[src:sources/a.md#l3]]처럼 소문자로 적으세요.");
  });

  it("says a mark is broken over two lines, and to write it on one", () => {
    const broken = problem("bad-citation", 21, { text: "[[src:sources/a.md #l3]]" }, "bad-citation-broken");
    expect(said([], [broken])?.rows).toEqual(["21행: 근거 표시가 두 줄로 나뉘어 있어 읽을 수 없어요"]);
    expect(problemNote(broken, t())).toContain("근거 표시 전체를 한 줄에 적으세요.");
  });

  it("counts what stands beyond three rows", () => {
    expect(said([], [UNCITED, LINK, CAPITALS, problem("missing-field", undefined, { field: "summary" })])).toMatchObject({ more: 1 });
  });

  it("carries no complaint about a page that only no other page links to", () => {
    expect(said([], [problem("orphan-page"), problem("shared-source-unlinked", undefined, { other: "wiki/b", sources: "sources/a.md" })])).toBeNull();
  });
});
