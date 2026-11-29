import { fireEvent, render, screen, within } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import type { LintFinding, LintNodeCandidate } from "@/features/library";
import { aggregateWikiFindings } from "@/shared/lib/library/wiki-report.mjs";
import { advisoryReportSlugs, findingKey, reportOutline } from "../../model/check-report/check-report-outline";
import { LibraryCheckReport } from "./LibraryCheckReport";

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
// With no router, no navigation can be leaving the stage's screen.
vi.mock("@/shared/lib/navigation/use-is-screen-on-show", () => ({ useIsScreenOnShow: () => () => true }));

/** One `PageDoors` per structural row, so its renders count the rows drawn. */
const pageDoorRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock("./PageDoors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./PageDoors")>();
  return {
    PageDoors: (props: Parameters<typeof actual.PageDoors>[0]) => {
      pageDoorRenders.count += 1;
      return <actual.PageDoors {...props} />;
    },
  };
});

const STRUCTURAL = aggregateWikiFindings({
  pages: [
    {
      path: "wiki/answers/how-long-do-we-keep-dispute-records.md",
      problems: [
        { code: "orphan-page", message: "No other page links here.", detail: { key: "orphan-page" } },
        {
          code: "shared-source-unlinked",
          message: "`wiki/disputes.md` also lists one source and neither links the other.",
          detail: { key: "shared-source-unlinked", values: { other: "wiki/disputes.md", sources: "`sources/a.md`" } },
        },
      ],
    },
    { path: "wiki/disputes.md", problems: [
      {
        code: "shared-source-unlinked",
        message: "The answer page also lists one source and neither links the other.",
        detail: { key: "shared-source-unlinked", values: { other: "wiki/answers/how-long-do-we-keep-dispute-records.md", sources: "`sources/a.md`" } },
      },
    ] },
    { path: "wiki/merchant-onboarding.md", problems: [
      { code: "uncited-fact", message: "Every bullet under `## Facts` ends in a citation.", line: 22, detail: { key: "uncited-fact" } },
      { code: "uncited-fact", message: "Every bullet under `## Facts` ends in a citation.", line: 23, detail: { key: "uncited-fact" } },
    ] },
    { path: "wiki/refund-timing.md", problems: [
      {
        code: "citation-target-missing",
        message: "`sources/refund-policy-2025.md` is cited but is not in this folder.",
        detail: { key: "citation-target-missing-folder", values: { path: "sources/refund-policy-2025.md" } },
      },
    ] },
    { path: "wiki/settlement.md", problems: [
      {
        code: "shared-source-unlinked",
        message: "`wiki/settlement-ko.md` also lists one source and neither links the other.",
        detail: { key: "shared-source-unlinked", values: { other: "wiki/settlement-ko.md", sources: "`sources/settlement-policy.md`" } },
      },
    ] },
    { path: "wiki/settlement-ko.md", problems: [
      { code: "orphan-page", message: "No other page links here.", detail: { key: "orphan-page" } },
      {
        code: "shared-source-unlinked",
        message: "`wiki/settlement.md` also lists one source and neither links the other.",
        detail: { key: "shared-source-unlinked", values: { other: "wiki/settlement.md", sources: "`sources/settlement-policy.md`" } },
      },
    ] },
  ],
});

const CANDIDATES: LintNodeCandidate[] = [
  { name: "Export Worker", kind: "element", pages: ["wiki/a", "wiki/b"], why: "named on three pages" },
  { name: "Teodor Vasquez", kind: "person", pages: ["wiki/a"], why: "" },
];

type Props = Partial<Parameters<typeof LibraryCheckReport>[0]>;

function Harness(props: Props) {
  const t = useTranslations("library");
  return (
    <LibraryCheckReport
      structural={null}
      findings={[]}
      candidates={[]}
      lastLint={{ at: "2026-09-07T06:10:32.356Z", summary: "disagreement 2 · superseded 2 · missing-link 2 · name-without-page 7" }}
      busy={false}
      onLint={null}
      onFix={null}
      onPropose={null}
      onOpenPage={() => {}}
      t={t}
      {...props}
    />
  );
}

function mount(node: React.ReactNode) {
  return render(<IntlProvider locale="en" messages={enMessages}>{node}</IntlProvider>);
}

function group(code: string) {
  return screen
    .getAllByTestId("library-structural-group")
    .find((node) => node.getAttribute("data-code") === code)!;
}

describe("the check's answer is a page in the pane", () => {
  it("heads with the app's own record of the last check", () => {
    mount(<Harness />);
    expect(screen.getByTestId("library-check-report-when").textContent).toContain("newer source differs 2");
  });

  it("does not call a reopened app clean: an empty page under a log that counts findings says they are gone", () => {
    mount(<Harness />);
    expect(screen.getByTestId("library-check-report").textContent).toContain("does not survive reopening");
    expect(screen.getByTestId("library-check-report").textContent).not.toContain("nothing to fix");
  });

  it("says the last check found nothing to fix only when its own counts are all zero", () => {
    mount(<Harness lastLint={{ at: "2026-09-07T06:10:32.356Z", summary: "disagreement 0 · superseded 0 · missing-link 0 · name-without-page 0" }} />);
    expect(screen.getByTestId("library-check-report").textContent).toContain("nothing to fix");
  });

  it("offers the check itself when the wiki was never checked, and says it writes nothing", () => {
    const onLint = vi.fn();
    mount(<Harness lastLint={null} onLint={onLint} />);
    expect(screen.getByTestId("library-check-report-when").textContent).toContain("has not read these pages yet");
    // The press stands in the report's head, above both ledgers, now that the index column has no doors.
    expect(screen.getByTestId("library-check-report").querySelector("header")!.contains(screen.getByTestId("library-check-report-lint"))).toBe(true);
    fireEvent.click(screen.getByTestId("library-check-report-lint"));
    expect(onLint).toHaveBeenCalledTimes(1);
  });

  it("groups findings by kind, keeps every summary whole, links the pages, and hands the finding to Fix", () => {
    const onFix = vi.fn();
    const onOpenPage = vi.fn();
    const findings: LintFinding[] = [
      { code: "disagreement", pages: ["wiki/a", "wiki/b"], summary: "Budget 240,000 vs 210,000." },
      { code: "missing-link", pages: ["wiki/a", "wiki/answers/x"], summary: "Both cite the charter and neither links the other." },
    ];
    mount(<Harness findings={findings} onFix={onFix} onOpenPage={onOpenPage} />);
    expect(screen.getByTestId("library-check-report-disagreement").textContent).toContain("Budget 240,000 vs 210,000.");
    expect(screen.getByTestId("library-check-report-missing-link").textContent).toContain("neither links the other");
    fireEvent.click(screen.getAllByTestId("library-finding-page")[1]!);
    expect(onOpenPage).toHaveBeenCalledWith("wiki/b");
    fireEvent.click(screen.getAllByTestId("library-finding-fix")[0]!);
    expect(onFix).toHaveBeenCalledWith(findings[0]);
  });

  it("marks a finding a Fix turn completed and takes its door away until the next check", () => {
    const findings: LintFinding[] = [
      { code: "disagreement", pages: ["wiki/a", "wiki/b"], summary: "Budget 240,000 vs 210,000." },
      { code: "superseded", pages: ["wiki/a"], summary: "Reopening moved." },
    ];
    mount(<Harness findings={findings} onFix={vi.fn()} fixedKeys={new Set([findingKey(findings[0]!)])} />);
    const rows = screen.getAllByTestId("library-finding");
    expect(rows[0]!.getAttribute("data-state")).toBe("fixed");
    expect(rows[0]!.textContent).toContain("Fixed");
    expect(rows[1]!.getAttribute("data-state")).toBeNull();
    expect(screen.getAllByTestId("library-finding-fix")).toHaveLength(1);
  });

  it("lists each name with its kind and page count, and a Propose chip only for a map kind", () => {
    const onPropose = vi.fn();
    mount(<Harness candidates={CANDIDATES} onPropose={onPropose} />);
    const rows = screen.getAllByTestId("library-candidate");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Export Worker");
    expect(rows[0]!.textContent).toContain("element");
    expect(rows[0]!.textContent).toContain("on 2 pages");
    expect(rows[1]!.textContent).toContain("stays in the wiki");
    expect(screen.getAllByTestId("library-candidate-propose")).toHaveLength(1);
    fireEvent.click(screen.getAllByTestId("library-candidate-propose")[0]!);
    expect(onPropose).toHaveBeenCalledWith(CANDIDATES[0]);
  });

  it("shows five names with the map kinds first and folds the rest behind a count", () => {
    const many: LintNodeCandidate[] = [
      { name: "Ines", kind: "person", pages: ["wiki/a"], why: "" },
      { name: "Halden", kind: "organisation", pages: ["wiki/a"], why: "" },
      { name: "Platform lift", kind: "element", pages: ["wiki/a"], why: "" },
      { name: "Callum", kind: "person", pages: ["wiki/a"], why: "" },
      { name: "Brightwater", kind: "organisation", pages: ["wiki/a"], why: "" },
      { name: "Fire letter", kind: "other", pages: ["wiki/a"], why: "" },
      { name: "Consent", kind: "other", pages: ["wiki/a"], why: "" },
    ];
    mount(<Harness candidates={many} />);
    expect(screen.getAllByTestId("library-candidate")).toHaveLength(5);
    expect(screen.getAllByTestId("library-candidate")[0]!.textContent).toContain("Platform lift");
    const fold = screen.getByTestId("library-candidates-fold");
    expect(fold.textContent).toContain("2 more names");
    fireEvent.click(fold);
    expect(screen.getAllByTestId("library-candidate")).toHaveLength(7);
  });

  it("keeps the names visible on the web, where the chip cannot be offered", () => {
    mount(<Harness candidates={CANDIDATES} />);
    expect(screen.getAllByTestId("library-candidate")).toHaveLength(2);
    expect(screen.queryByTestId("library-candidate-propose")).toBeNull();
  });
});

describe("the computed half is the app's own, and it is the half that leads", () => {
  it("lists every structural finding with no press, no agent and no remembered check", () => {
    mount(<Harness structural={STRUCTURAL} lastLint={null} onLint={null} />);
    /*
     * All nine planted findings are still on this page; what changed is how many rows of
     * ink they take. The two blocking kinds are open — and `merchant-onboarding`'s two
     * uncited bullets share a page and a sentence, so they are one row carrying `:22` and
     * `:23`. The six advisory findings are behind the closed fold, which counts them.
     * Nothing here came from an agent, and `lastLint` is null so nothing was remembered.
     */
    expect(screen.getAllByTestId("library-structural-finding")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("library-advisory-fold"));
    const rows = screen.getAllByTestId("library-structural-finding");
    expect(rows).toHaveLength(8);
    const head = screen.getByTestId("library-check-structural-head").textContent ?? "";
    // Both totals, each saying what it counts: `validate_wiki` calls all six pages
    // off-template because it counts advisory findings too, and a frame that showed two
    // bare numbers for one folder is what the licensing record's falsifier describes.
    expect(head).toContain("6 pages");
    expect(head).toContain("2 not following the template");
    expect(head).toContain("9 findings");
  });

  it("keeps the blocking kinds open and folds the advisory ones behind their own count", () => {
    mount(<Harness structural={STRUCTURAL} />);
    /*
     * Advisory rows are expected of a young wiki, so the fold is closed in every state; blocking kinds
     * are never collapsible.
     */
    expect(
      screen.getAllByTestId("library-structural-group").map((node) => node.getAttribute("data-code")),
    ).toEqual(["citation-target-missing", "uncited-fact"]);
    const fold = screen.getByTestId("library-advisory-fold");
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    // The count of what is inside, and the reason it is closed — on the control, not on a heading.
    expect(fold.textContent).toContain("6 advisory findings");
    expect(fold.textContent).toContain("Info");
    // The rail still lists the advisory codes, so their anchor has to resolve while closed.
    expect(document.getElementById("report-code-orphan-page")).not.toBeNull();
    fireEvent.click(fold);
    expect(
      screen.getAllByTestId("library-structural-group").map((node) => node.getAttribute("data-code")),
    ).toEqual(["citation-target-missing", "uncited-fact", "orphan-page", "shared-source-unlinked"]);
  });

  it("collapses two findings that share a page and a sentence into one row with both lines", () => {
    mount(<Harness structural={STRUCTURAL} />);
    const uncited = group("uncited-fact");
    expect(uncited.querySelectorAll('[data-testid="library-structural-finding"]')).toHaveLength(1);
    // The count on the heading still says two: one row of ink, two bullets to fix.
    expect(uncited.querySelector("h4")!.textContent).toContain("2");
    expect(uncited.querySelectorAll('[data-testid="library-finding-page"]')).toHaveLength(1);
  });

  /**
   * **A rule is a fact about the folder, and a fact is said once per screen.**
   *
   * Measured on the 300-source fixture (60 pages, 222 findings): every `uncited-fact` row
   * restated one sentence and one repair, as did all 60 `orphan-page` rows — ~670 lines of
   * prose for four rules. Sharing is measured, not assumed: `shared-source-unlinked` names
   * a different page on every row, so there the sentence stays on the row and only the
   * repair is hoisted.
   */
  it("prints a kind's sentence once per section and leaves the rows only what differs", () => {
    mount(<Harness structural={STRUCTURAL} />);
    fireEvent.click(screen.getByTestId("library-advisory-fold"));

    const orphan = group("orphan-page");
    expect(orphan.querySelector('[data-testid="library-structural-rule"]')!.textContent).toContain(
      "No other page points at this one yet",
    );
    const orphanRows = [...orphan.querySelectorAll('[data-testid="library-structural-finding"]')];
    expect(orphanRows).toHaveLength(2);
    for (const row of orphanRows) {
      expect(row.textContent).not.toContain("No other page points at this one yet");
      expect(row.textContent).not.toContain("Link it from the page");
    }

    // The sentence names a different page on each row, so it cannot be hoisted — but the
    // repair is one repair, and it is printed once.
    const shared = group("shared-source-unlinked");
    expect(shared.querySelector('[data-testid="library-structural-rule"]')).toBeNull();
    expect(shared.querySelector('[data-testid="library-structural-rule-action"]')!.textContent).toContain(
      "Link one of them to the other",
    );
    const sharedRows = [...shared.querySelectorAll('[data-testid="library-structural-finding"]')];
    expect(sharedRows).toHaveLength(4);
    expect(sharedRows[0]!.textContent).toContain("is written from the same source");
    for (const row of sharedRows) {
      expect(row.textContent).not.toContain("Link one of them to the other");
    }
  });

  it("heads each kind with a sentence and keeps the code the terminal prints one press away", () => {
    mount(<Harness structural={STRUCTURAL} />);
    const uncited = group("uncited-fact");
    // The heading a person reads is a sentence, not the validator's token.
    expect(uncited.querySelector("h4")!.textContent).toContain("No source backs this up");
    expect(uncited.querySelector("h4")!.textContent).not.toContain("uncited-fact");
    // Nothing is taken away: the code, its line anchor and the English message MCP
    // returns open in the same check codes dialog the wiki page beside it uses.
    expect(uncited.querySelector('[data-testid="library-structural-code"]')).toBeNull();
    fireEvent.click(screen.getByTestId("library-structural-technical-uncited-fact"));
    const dialog = screen.getByTestId("library-structural-technical-uncited-fact-dialog");
    const codes = [...dialog.querySelectorAll('[data-testid="library-structural-code"]')].map(
      (node) => node.textContent ?? "",
    );
    expect(codes).toHaveLength(2);
    expect(codes[0]).toContain("wiki/merchant-onboarding.md");
    expect(codes[0]).toContain("uncited-fact:22");
    expect(codes[1]).toContain("uncited-fact:23");
  });

  it("retells each finding in the reader's language and opens the page it names", () => {
    const onOpenPage = vi.fn();
    mount(<Harness structural={STRUCTURAL} onOpenPage={onOpenPage} />);
    const citation = group("citation-target-missing");
    expect(citation.textContent).toContain("is cited but that file is not in this folder");
    // The action is its own sentence, from the same describer.
    expect(citation.textContent).toContain("put the file in this folder, or fix the citation");
    expect(screen.getAllByTestId("library-structural-finding")[0]!.textContent).toContain("refund-timing");
    fireEvent.click(screen.getAllByTestId("library-finding-page")[0]!);
    expect(onOpenPage).toHaveBeenCalledWith("wiki/refund-timing");
  });

  it("says the place in the reader's words, not as the anchor the validator prints", () => {
    mount(<Harness structural={STRUCTURAL} />);
    const uncited = group("uncited-fact");
    const door = uncited.querySelector('[data-testid="library-structural-finding"]')!;
    expect(door.textContent).toContain("line 22");
    expect(door.textContent).toContain("line 23");
    // `:22` is the machine's anchor and it belongs under the technical disclosure.
    expect(door.textContent).not.toContain(":22");
  });

  it("never says 'not checked yet' above a live computed list", () => {
    mount(<Harness structural={STRUCTURAL} lastLint={null} />);
    const structuralText = screen.getByTestId("library-check-structural").textContent ?? "";
    expect(structuralText).not.toContain("has not read these pages yet");
    expect(structuralText).not.toContain("nothing to fix");
    // The agent's half may say it; the computed half above it may not.
    expect(screen.getByTestId("library-check-semantic").textContent).toContain("has not read these pages yet");
  });

  it("says how many pages it has not read yet instead of showing a short list as a complete one", () => {
    const partial = aggregateWikiFindings({
      pages: [{ path: "wiki/a.md", problems: [{ code: "uncited-fact", message: "x", detail: { key: "uncited-fact" } }] }],
      unmeasured: ["wiki/b.md", "wiki/c.md"],
    });
    mount(<Harness structural={partial} />);
    expect(screen.getByTestId("library-check-unmeasured").textContent).toContain("2 pages have not been read yet");
  });

  it("calls the folder clean only when it has read every page and found nothing", () => {
    const clean = aggregateWikiFindings({ pages: [{ path: "wiki/a.md", problems: [] }] });
    mount(<Harness structural={clean} />);
    expect(screen.getByTestId("library-check-structural").textContent).toContain("Every page fits the template");
    expect(screen.queryByTestId("library-check-unmeasured")).toBeNull();
  });

  it("gives a structural row one door and no write: no Fix, no Propose", () => {
    mount(<Harness structural={STRUCTURAL} onFix={vi.fn()} onPropose={vi.fn()} />);
    // Fix belongs to the agent's findings, and there are none here.
    expect(screen.queryByTestId("library-finding-fix")).toBeNull();
    expect(screen.queryByTestId("library-candidate-propose")).toBeNull();
  });

  it("draws the check disabled beside its reason where no agent can run it", () => {
    mount(<Harness structural={STRUCTURAL} onLint={null} lintBlockedReason="Needs a coding agent on this computer." />);
    const chip = screen.getByTestId("library-check-report-lint");
    expect(chip).toBeDisabled();
    expect(screen.getByTestId("library-check-report-lint-blocked").textContent).toContain("Needs a coding agent");
    expect(chip.getAttribute("aria-describedby")).toBe("library-check-report-lint-blocked");
  });

  it("draws the index's no-agent notice with its door instead of a dead check", () => {
    mount(
      <Harness
        structural={STRUCTURAL}
        onLint={null}
        lintBlockedReason="Needs a coding agent on this computer."
        agentMissing
      />,
    );
    const notice = screen.getByTestId("library-check-report-agent-missing");
    expect(notice).toHaveTextContent("check the wiki");
    expect(screen.getByTestId("library-check-report-agent-missing-door")).toHaveAttribute(
      "href",
      expect.stringContaining("agents"),
    );
    expect(screen.queryByTestId("library-check-report-lint")).toBeNull();
    // The notice is the reason; the caption does not stand under it as a second one.
    expect(screen.queryByTestId("library-check-report-lint-blocked")).toBeNull();
  });

  it("gives the rail one head per ledger so the agent's half is one press away", () => {
    const TestOutline = () => {
      const t = useTranslations("library");
      const headings = reportOutline(STRUCTURAL, [{ code: "disagreement", pages: ["wiki/a"], summary: "x" }], 1, t);
      return <pre data-testid="outline">{JSON.stringify(headings.map((h) => [h.depth, h.slug]))}</pre>;
    };
    mount(<TestOutline />);
    const parsed = JSON.parse(screen.getByTestId("outline").textContent!) as Array<[number, string]>;
    expect(parsed.filter(([depth]) => depth === 1).map(([, slug]) => slug)).toEqual([
      "report-structural",
      "report-semantic",
    ]);
    expect(parsed).toContainEqual([2, "report-code-uncited-fact"]);
    expect(parsed).toContainEqual([2, "report-names"]);
  });

  it("gives the rail the same sentence the heading carries, not the validator's token", () => {
    const TestOutline = () => {
      const t = useTranslations("library");
      return <pre data-testid="outline">{JSON.stringify(reportOutline(STRUCTURAL, [], 0, t).map((h) => h.text))}</pre>;
    };
    mount(<TestOutline />);
    const parsed = JSON.parse(screen.getByTestId("outline").textContent!) as string[];
    expect(parsed).toContain("A cited source is not here 1");
    expect(parsed).toContain("No other page points here 2");
    expect(parsed.some((text) => text.startsWith("orphan-page"))).toBe(false);
  });

  /**
   * The rail sits above this component and its sections are inside a fold that starts closed, so the
   * fold's state must be reachable from the rail.
   */
  it("names the advisory anchors so the rail can open the fold before it scrolls", () => {
    expect([...advisoryReportSlugs(STRUCTURAL)].sort()).toEqual([
      "report-code-orphan-page",
      "report-code-shared-source-unlinked",
    ]);
    expect(advisoryReportSlugs(null).size).toBe(0);
  });

  it("lets the caller own the fold, and shows the advisory sections when it says open", () => {
    const onAdvisoryOpenChange = vi.fn();
    const { rerender } = mount(
      <Harness structural={STRUCTURAL} advisoryOpen={false} onAdvisoryOpenChange={onAdvisoryOpenChange} />,
    );
    expect(screen.queryByTestId("library-structural-technical-orphan-page")).toBeNull();
    fireEvent.click(screen.getByTestId("library-advisory-fold"));
    // The chip reports; it does not decide. The caller does, because the rail shares it.
    expect(onAdvisoryOpenChange).toHaveBeenCalledWith(true);
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <Harness structural={STRUCTURAL} advisoryOpen onAdvisoryOpenChange={onAdvisoryOpenChange} />
      </IntlProvider>,
    );
    expect(document.getElementById("report-code-orphan-page")!.tagName).toBe("H4");
  });
});

describe("a long kind shows its first rows and the rest one press at a time", () => {
  const LONG_KIND_ROWS = 130;
  const LONG = aggregateWikiFindings({
    pages: [
      ...Array.from({ length: LONG_KIND_ROWS }, (_, index) => ({
        path: `wiki/page-${String(index).padStart(3, "0")}.md`,
        problems: [
          { code: "uncited-fact", message: "Every bullet under `## Facts` ends in a citation.", line: 9, detail: { key: "uncited-fact" } },
        ],
      })),
      { path: "wiki/refund-timing.md", problems: [
        {
          code: "citation-target-missing",
          message: "`sources/refund-policy-2025.md` is cited but is not in this folder.",
          detail: { key: "citation-target-missing-folder", values: { path: "sources/refund-policy-2025.md" } },
        },
      ] },
      { path: "wiki/settlement-ko.md", problems: [{ code: "orphan-page", message: "No other page links here.", detail: { key: "orphan-page" } }] },
    ],
  });
  const rowsOf = (code: string) => within(group(code)).getAllByTestId("library-structural-finding");

  it("draws twenty rows under a heading that still counts all of them, and adds a hundred per press", () => {
    mount(<Harness structural={LONG} />);
    const heading = document.getElementById("report-code-uncited-fact")!;
    expect(heading.textContent).toContain(String(LONG_KIND_ROWS));
    expect(rowsOf("uncited-fact")).toHaveLength(20);

    const more = within(group("uncited-fact")).getByTestId("library-structural-show-more");
    expect(more.textContent).toBe("Show 100 more");
    fireEvent.click(more);
    expect(rowsOf("uncited-fact")).toHaveLength(120);
    expect(more.textContent).toBe("Show 10 more");
    fireEvent.click(more);
    expect(rowsOf("uncited-fact")).toHaveLength(LONG_KIND_ROWS);
    expect(within(group("uncited-fact")).queryByTestId("library-structural-show-more")).toBeNull();
    expect(heading.textContent).toContain(String(LONG_KIND_ROWS));
  });

  it("appends after the rows already shown, keeps them, and moves focus to the first new row", () => {
    mount(<Harness structural={LONG} />);
    const before = rowsOf("uncited-fact");
    fireEvent.click(within(group("uncited-fact")).getByTestId("library-structural-show-more"));
    const after = rowsOf("uncited-fact");
    expect(after.slice(0, before.length)).toEqual(before);
    expect(document.activeElement).toBe(within(after[before.length]!).getByTestId("library-finding-page"));
    expect(document.activeElement!.textContent).toBe("page-020");
  });

  it("draws only the rows a press adds, not the rows already shown", () => {
    mount(<Harness structural={LONG} />);
    const more = within(group("uncited-fact")).getByTestId("library-structural-show-more");
    fireEvent.click(more);
    const drawn = pageDoorRenders.count;
    fireEvent.click(more);
    expect(pageDoorRenders.count - drawn).toBe(LONG_KIND_ROWS - 120);
  });

  it("leaves a short kind whole, with no press under it", () => {
    mount(<Harness structural={LONG} />);
    expect(rowsOf("citation-target-missing")).toHaveLength(1);
    expect(within(group("citation-target-missing")).queryByTestId("library-structural-show-more")).toBeNull();
  });

  /** No door into the report targets a single row: the rail and the jump chips land on a kind's heading. */
  it("keeps every place the rail jumps to drawn while a kind is cut short", () => {
    const Rail = () => {
      const t = useTranslations("library");
      return <pre data-testid="outline">{JSON.stringify(reportOutline(LONG, [], 0, t).map((h) => h.slug))}</pre>;
    };
    mount(<><Rail /><Harness structural={LONG} advisoryOpen /></>);
    const slugs = JSON.parse(screen.getByTestId("outline").textContent!) as string[];
    const kinds = slugs.filter((slug) => slug.startsWith("report-code-"));
    expect(kinds).toEqual(expect.arrayContaining(["report-code-uncited-fact", "report-code-citation-target-missing", "report-code-orphan-page"]));
    for (const slug of kinds) expect(document.getElementById(slug)?.tagName).toBe("H4");
  });
});

describe("a press elsewhere on the Library leaves the computed ledger alone", () => {
  it("draws no structural row again when the page re-renders it with new handlers", () => {
    const report = (props: Props) => (
      <IntlProvider locale="en" messages={enMessages}>
        <Harness structural={STRUCTURAL} advisoryOpen onOpenSource={() => {}} onJumpToSection={() => {}} {...props} />
      </IntlProvider>
    );
    const { rerender } = render(report({ conversationOpen: false }));
    const drawn = pageDoorRenders.count;
    expect(drawn).toBeGreaterThan(0);

    const onOpenPage = vi.fn();
    rerender(report({ conversationOpen: true, onOpenPage }));
    expect(pageDoorRenders.count).toBe(drawn);
    // The rows kept from the first render open pages through the handler the latest render passed.
    fireEvent.click(screen.getAllByTestId("library-finding-page")[0]!);
    expect(onOpenPage).toHaveBeenCalledTimes(1);
  });
});
