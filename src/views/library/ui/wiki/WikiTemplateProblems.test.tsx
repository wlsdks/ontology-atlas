import { fireEvent, render, screen, within } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import ko from "../../../../../messages/ko.json";
import en from "../../../../../messages/en.json";
import {
  WikiTemplateProblems,
  type WikiProblemDoors,
  type WikiProblemFix,
  type WikiTemplateProblem,
} from "./WikiTemplateProblems";

/** The panel takes `t` from its parent, so the harness is the only thing that calls the hook. */
function Harness({
  problems,
  doors,
  fix,
  file,
}: {
  problems: WikiTemplateProblem[];
  doors?: WikiProblemDoors;
  fix?: WikiProblemFix | null;
  file?: string;
}) {
  const t = useTranslations("library");
  return (
    <WikiTemplateProblems
      problems={problems}
      doors={doors}
      fix={fix}
      file={file}
      context={{ pageTitle: (slug) => (slug === "wiki/payments-01" ? "Payments, January" : undefined) }}
      t={t}
    />
  );
}

/** What a finding nothing has words for yet reads as. */
const GENERAL = ko.library.wiki.problem["page-not-in-format"].what;

function renderPanel(
  problems: WikiTemplateProblem[],
  locale: "ko" | "en" = "ko",
  extra: { doors?: WikiProblemDoors; fix?: WikiProblemFix | null; file?: string } = {},
) {
  return render(
    <IntlProvider locale={locale} messages={locale === "ko" ? ko : en}>
      <Harness problems={problems} doors={extra.doors} fix={extra.fix} file={extra.file} />
    </IntlProvider>,
  );
}

const TEMPLATE_PROBLEM: WikiTemplateProblem = {
  code: "missing-field:title",
  message: "`title:` is missing. The page name a person reads.",
  detail: { key: "missing-field", values: { field: "title" } },
};

const LINK_PROBLEM: WikiTemplateProblem = {
  code: "dangling-wikilink",
  message: "`[[wiki/gone]]` names a page that is not in this folder.",
  line: 15,
  detail: { key: "dangling-wikilink", values: { target: "wiki/gone" } },
};

const UNCITED: WikiTemplateProblem = {
  code: "uncited-fact",
  message: "Every bullet under `## Facts` ends in at least one citation.",
  line: 31,
  detail: { key: "uncited-fact" },
};

const SHARED_SOURCE: WikiTemplateProblem = {
  code: "shared-source-unlinked",
  message: "`wiki/payments-01.md` also lists `sources/payments-ledger-01.html`.",
  detail: {
    key: "shared-source-unlinked",
    values: { other: "wiki/payments-01.md", sources: "`sources/payments-ledger-01.html`" },
  },
};

/** Opens one card's check codes dialog and returns it. */
function openTechnical(card: "library-wiki-problems" | "library-wiki-link-findings" = "library-wiki-link-findings") {
  fireEvent.click(screen.getByTestId(`${card}-technical`));
  return screen.getByTestId(`${card}-technical-dialog`);
}

describe("WikiTemplateProblems — a folder finding is not an off-template verdict", () => {
  it("a page whose only finding is a link keeps the off-template heading off the screen", () => {
    renderPanel([LINK_PROBLEM]);
    expect(screen.queryByTestId("library-wiki-problems")).toBeNull();
    expect(screen.getByTestId("library-wiki-link-findings")).toBeInTheDocument();
  });

  it("a page whose only finding is its own shape keeps the link heading off the screen", () => {
    renderPanel([TEMPLATE_PROBLEM]);
    expect(screen.getByTestId("library-wiki-problems")).toBeInTheDocument();
    expect(screen.queryByTestId("library-wiki-link-findings")).toBeNull();
  });

  it("a page carrying both gets both headings, each with its own findings' codes", () => {
    renderPanel([TEMPLATE_PROBLEM, LINK_PROBLEM]);
    const shape = openTechnical("library-wiki-problems");
    expect(shape.textContent).toContain("missing-field:title");
    expect(shape.textContent).not.toContain("dangling-wikilink");
    fireEvent.keyDown(shape, { key: "Escape" });
    const folder = openTechnical("library-wiki-link-findings");
    expect(folder.textContent).toContain("dangling-wikilink");
    expect(folder.textContent).not.toContain("missing-field:title");
  });

  it("renders nothing at all when the page is clean", () => {
    const { container } = renderPanel([]);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("WikiTemplateProblems — the card title counts, in words", () => {
  it("says how many there are and what kind they are, without a code", () => {
    renderPanel([UNCITED, LINK_PROBLEM]);
    /* The Korean counter word keeps the number from reading as an ordinal. */
    expect(screen.getByTestId("library-wiki-problems").textContent).toContain("고칠 곳 1개 · 서식");
    expect(screen.getByTestId("library-wiki-link-findings").textContent).toContain("확인할 연결 1개");
  });

  it("counts each card's own findings, not the page's total", () => {
    renderPanel([UNCITED, TEMPLATE_PROBLEM, LINK_PROBLEM]);
    expect(screen.getByTestId("library-wiki-problems").textContent).toContain("고칠 곳 2개");
    expect(screen.getByTestId("library-wiki-link-findings").textContent).toContain("확인할 연결 1개");
  });
});

describe("WikiTemplateProblems — the sentence is in the reader's language", () => {
  it("retells a finding from its detail rather than shipping the validator's English", () => {
    renderPanel([LINK_PROBLEM]);
    const row = screen.getByTestId("library-wiki-problem");
    expect(row.textContent).toContain("이 폴더에 그 문서가 없어요");
    expect(row.textContent).not.toContain("names a page that is not in this folder");
  });

  it("names the link as a page name, not as link syntax", () => {
    renderPanel([LINK_PROBLEM]);
    const row = screen.getByTestId("library-wiki-problem");
    expect(row.textContent).toContain("gone");
    expect(row.textContent).not.toContain("[[");
  });

  it("says where the claim is and what to do about it", () => {
    renderPanel([UNCITED]);
    const row = screen.getByTestId("library-wiki-problem");
    expect(row.textContent).toContain("Facts의 31번째 줄에 근거가 없어요.");
    /*
     * All three walkers asked what "Not in sources" was — a section, a tag, a file?
     * It is a section the template always carries, so the sentence says where it is;
     * translating the heading would send them to a section their file does not have.
     */
    expect(row.textContent).toContain(
      "자료 한 곳을 달거나, 확인할 수 없으면 문서 끝에 있는 Not in sources 구획으로 옮기세요.",
    );
  });

  it("carries no backtick, no finding code and no tool name in the finding itself", () => {
    renderPanel([UNCITED, SHARED_SOURCE, TEMPLATE_PROBLEM]);
    for (const row of screen.getAllByTestId("library-wiki-problem")) {
      const text = row.textContent ?? "";
      expect(text).not.toContain("`");
      expect(text).not.toContain("uncited-fact");
      expect(text).not.toContain("shared-source-unlinked");
      expect(text).not.toContain("validate_wiki");
    }
  });

  it("names another page by its title and its original by its file name", () => {
    renderPanel([SHARED_SOURCE]);
    const row = screen.getByTestId("library-wiki-problem");
    expect(row.textContent).toContain("Payments, January");
    expect(row.textContent).toContain("payments-ledger-01.html");
    // Neither an address nor a folder path reaches the sentence.
    expect(row.textContent).not.toContain("wiki/payments-01.md");
    expect(row.textContent).not.toContain("sources/payments-ledger-01.html");
  });

  it("English reads the same finding from the same detail", () => {
    renderPanel([UNCITED], "en");
    const row = screen.getByTestId("library-wiki-problem");
    expect(row.textContent).toContain("line 31 under Facts");
    expect(row.textContent).toContain("move it into the Not in sources section at the end of the page");
  });

  /*
   * A finding the validator grows before this file learns about it must degrade to a general
   * sentence in the reader's language, never to the English message or a raw `library.wiki.problem.…` lookup path on screen.
   */
  it("says a finding with no retelling in general words, and keeps the validator's message in the technical information", () => {
    renderPanel([
      { code: "future-code", message: "Something new the validator found.", detail: { key: "not-translated-yet" } },
    ]);
    const row = screen.getByTestId("library-wiki-problem");
    expect(row.textContent).toContain(GENERAL);
    expect(row.textContent).not.toContain("Something new");
    expect(row.textContent).not.toContain("wiki.problem");
    expect(openTechnical("library-wiki-problems").textContent).toContain("Something new the validator found.");
  });

  it("does the same for a finding that carries no detail at all", () => {
    renderPanel([{ code: "legacy", message: "An older finding with no pieces." }]);
    expect(screen.getByTestId("library-wiki-problem").textContent).toContain(GENERAL);
  });
});

describe("WikiTemplateProblems — every name in the sentence is a door", () => {
  it("opens the page a finding names", () => {
    const onOpenPage = vi.fn();
    renderPanel([SHARED_SOURCE], "ko", { doors: { onOpenPage } });
    const door = screen
      .getAllByTestId("library-wiki-problem-target")
      .find((node) => node.getAttribute("data-target-kind") === "page")!;
    fireEvent.click(door);
    expect(onOpenPage).toHaveBeenCalledWith("wiki/payments-01");
  });

  it("opens the original a finding names", () => {
    const onOpenSource = vi.fn();
    renderPanel([SHARED_SOURCE], "ko", { doors: { onOpenSource } });
    const door = screen
      .getAllByTestId("library-wiki-problem-target")
      .find((node) => node.getAttribute("data-target-kind") === "source")!;
    fireEvent.click(door);
    expect(onOpenSource).toHaveBeenCalledWith("sources/payments-ledger-01.html");
  });

  it("travels to the section a finding names", () => {
    const onOpenPlace = vi.fn();
    renderPanel([UNCITED], "ko", { doors: { onOpenPlace } });
    fireEvent.click(screen.getByTestId("library-wiki-problem-place"));
    expect(onOpenPlace).toHaveBeenCalledWith(
      expect.objectContaining({ section: "Facts", line: 31 }),
    );
  });

  /*
   * A name with nowhere to go is words. This is the whole degradation story on the web,
   * where there is no absolute path and no local agent — the card still reads correctly.
   */
  it("leaves a name as plain words when this surface cannot open it", () => {
    renderPanel([SHARED_SOURCE]);
    expect(screen.queryByTestId("library-wiki-problem-target")).toBeNull();
    expect(screen.getByTestId("library-wiki-problem").textContent).toContain("Payments, January");
  });

  /** A page that does not exist is not a thing, so it never becomes a press. */
  it("never makes a door out of a page nobody wrote", () => {
    const onOpenPage = vi.fn();
    renderPanel([LINK_PROBLEM], "ko", { doors: { onOpenPage } });
    expect(screen.queryByTestId("library-wiki-problem-target")).toBeNull();
  });

  /** A line alone is not a destination on a rendered page; only a section is. */
  it("never makes a door out of a bare line number", () => {
    const onOpenPlace = vi.fn();
    renderPanel([LINK_PROBLEM], "ko", { doors: { onOpenPlace } });
    expect(screen.queryByTestId("library-wiki-problem-place")).toBeNull();
    expect(screen.getByTestId("library-wiki-problem").textContent).toContain("15번째 줄");
  });
});

describe("WikiTemplateProblems — one action per card, or none", () => {
  it("offers the agent the repair when one is connected", () => {
    const onPress = vi.fn();
    renderPanel([UNCITED], "ko", { fix: { mode: "agent", onPress } });
    const button = screen.getByTestId("library-wiki-fix");
    expect(button.textContent).toContain(ko.library.wiki.fixWithAgent);
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("offers the person the file when no agent is connected", () => {
    renderPanel([UNCITED], "ko", { fix: { mode: "self", onPress: vi.fn() } });
    expect(screen.getByTestId("library-wiki-fix").textContent).toContain(ko.library.wiki.fixMyself);
  });

  /*
   * On the web there is neither a local agent nor an absolute path to reveal. A control
   * that cannot act teaches people to stop pressing controls, so there is none — and the
   * findings still name their own places.
   */
  it("draws no control at all where nothing can act", () => {
    renderPanel([UNCITED], "ko", { fix: null });
    expect(screen.queryByTestId("library-wiki-fix")).toBeNull();
  });

  it("gives the action to the card about this page's own bytes, and to that card only", () => {
    renderPanel([UNCITED, TEMPLATE_PROBLEM, LINK_PROBLEM], "ko", {
      fix: { mode: "agent", onPress: vi.fn() },
    });
    /*
     * The folder card has no action: its findings are fixed by editing another page, which the repair
     * brief's single-file constraint forbids.
     */
    const buttons = screen.getAllByTestId("library-wiki-fix");
    expect(buttons).toHaveLength(1);
    expect(
      screen.getByTestId("library-wiki-problems").contains(buttons[0]!),
    ).toBe(true);
    expect(
      screen.getByTestId("library-wiki-link-findings").contains(buttons[0]!),
    ).toBe(false);
  });

  /*
   * A control may not promise a permission card the default `auto` write mode removes,
   * nor deny one when the person switched `ask` on.
   */
  it("promises a permission card only where every write gets one", () => {
    const { unmount } = renderPanel([UNCITED], "en", {
      fix: { mode: "agent", onPress: vi.fn(), askEveryWrite: true },
    });
    expect(en.library.wiki.fixWithAgentTooltipAsk).toContain("Each write asks for your permission");
    unmount();
    renderPanel([UNCITED], "en", { fix: { mode: "agent", onPress: vi.fn() } });
    expect(en.library.wiki.fixWithAgentTooltip).not.toContain("Each write asks for your permission");
    expect(en.library.wiki.fixWithAgentTooltip).toContain("is saved as it is");
  });
});

describe("WikiTemplateProblems — the machine's vocabulary is one press away, not deleted", () => {
  it("keeps every code, its line and the validator's own sentence in the check codes dialog", () => {
    renderPanel([LINK_PROBLEM]);
    const technical = screen.getByTestId("library-wiki-link-findings-technical");
    expect(technical.textContent).toContain(ko.library.wiki.technicalOpen);
    const dialog = openTechnical();
    expect(dialog.textContent).toContain(ko.library.wiki.technical);
    const codes = within(dialog).getAllByTestId("library-wiki-problem-code");
    expect(codes[0]!.textContent).toContain("dangling-wikilink:15");
    expect(codes[0]!.textContent).toContain("names a page that is not in this folder");
  });

  it("says there that the tool reports the same codes, and only there", () => {
    renderPanel([LINK_PROBLEM]);
    expect(screen.getByTestId("library-wiki-link-findings").textContent).not.toContain("validate_wiki");
    const dialog = openTechnical();
    expect(dialog.textContent).toContain("validate_wiki");
  });

  /* Some codes' messages omit the path, so the card must name the file on disk. */
  it("names the file on disk the findings are about", () => {
    renderPanel([UNCITED], "ko", { file: "wiki/merchant-onboarding.md" });
    openTechnical("library-wiki-problems");
    expect(screen.getByTestId("library-wiki-problems-file").textContent).toContain(
      "wiki/merchant-onboarding.md",
    );
  });

  it("draws no codes on the card itself, only a button that opens them", () => {
    renderPanel([LINK_PROBLEM]);
    const button = screen.getByTestId("library-wiki-link-findings-technical");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(screen.queryAllByTestId("library-wiki-problem-code")).toHaveLength(0);
  });
});

describe("WikiTemplateProblems — a folder finding on an open page is one line", () => {
  const ORPHAN: WikiTemplateProblem = {
    code: "orphan-page",
    message: "No other page links here.",
    detail: { key: "orphan-page" },
  };

  it("names both pages and what to do, with no explanation paragraph above", () => {
    renderPanel([ORPHAN, SHARED_SOURCE], "ko", { file: "wiki/payments-02.md" });
    const card = screen.getByTestId("library-wiki-link-findings");
    const rows = within(card).getAllByTestId("library-wiki-problem");
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.querySelectorAll("p")).toHaveLength(1);
    expect(rows[0]!.textContent).toBe("payments-02에 연결한 문서가 아직 없어요 · 같은 주제를 다루는 문서에서 연결하세요");
    expect(rows[1]!.textContent).toContain("payments-02, Payments, January");
    expect(rows[1]!.textContent).toContain("한쪽에서 다른 쪽을 연결하세요");
    expect(card.querySelectorAll("p")).toHaveLength(3);
  });
});
