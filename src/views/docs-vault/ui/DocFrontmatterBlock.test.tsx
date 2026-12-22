import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../messages/en.json";
import koMessages from "../../../../messages/ko.json";
import type { VaultDoc } from "@/entities/docs-vault";
import type { AgentActivityStatus } from "@/entities/vault-session";
import type { DocumentProblems } from "@/shared/lib/open-vault/validation-protocol";
import type { NewNodeRequest } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";
import { DocFrontmatterBlock } from "./DocFrontmatterBlock";

// The example is the file Rust's editor would create; this stands in for its answer.
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-edit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/vault-folder/native-vault/tauri-vault-edit")>()),
  previewNodeFile: async (node: NewNodeRequest) => ({
    slug: "example",
    text: `---\nkind: ${node.kind}\n${node.domain ? `domain: ${node.domain}\n` : ""}title: ${node.title}\n---\n`,
  }),
}));

/** What Rust finds in the document drawn (`tests/contract/vault-format` proves the findings themselves). */
const judged = vi.hoisted(() => ({ problems: null as DocumentProblems | null, ask: vi.fn() }));
vi.mock("@/features/vault-ontology", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/vault-ontology")>()),
  useDocumentProblems: (...asked: unknown[]) => {
    judged.ask(...asked);
    return judged.problems;
  },
}));
const found = (problems: Partial<DocumentProblems>) => {
  judged.problems = { issues: [], dangling: [], misfiled: [], ...problems };
};
beforeEach(() => {
  judged.problems = null;
  judged.ask.mockClear();
});

const doc: VaultDoc = {
  slug: "capabilities/cli-developer-entry",
  path: "docs/ontology/capabilities/cli-developer-entry.md",
  title: "CLI Developer Entry",
  tags: [],
  frontmatter: {
    kind: "capability",
    slug: "capabilities/cli-developer-entry",
    title: "CLI Developer Entry",
    domain: "developer-experience",
    // The uid makes this fixture really clean.
    uid: "0f0e5f1a-6c53-4a1b-9c2f-2f0f7b6a1d34",
    status: "active",
    depends_on: ["mcp-server"],
  },
  updatedAt: "2026-05-04T00:00:00.000Z",
  linksOut: [],
};

function renderBlock(locale: "en" | "ko" = "ko", override: Partial<VaultDoc> = {}) {
  const messages = locale === "ko" ? koMessages : enMessages;
  return render(
    <IntlProvider locale={locale} messages={messages}>
      <DocFrontmatterBlock doc={{ ...doc, ...override }} />
    </IntlProvider>,
  );
}

describe("DocFrontmatterBlock", () => {
  it("starts as one summary row of the kind and the field count, with the fields closed", () => {
    renderBlock();
    expect(screen.getByTestId("doc-frontmatter-summary")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("doc-frontmatter-dialog")).not.toBeInTheDocument();

    // Kind in the tree's word; the slug stays with the header path.
    const summary = screen.getByTestId("doc-frontmatter-summary");
    expect(within(summary).getByTestId("doc-frontmatter-summary-kind")).toHaveAttribute("data-kind", "capability");
    expect(within(summary).queryByText("capabilities/cli-developer-entry")).toBeNull();
    expect(within(summary).getByText("속성 6개")).toBeInTheDocument();
  });

  /** A teaching line that never varies per document lives with the fields, not on the reading screen. */
  it("keeps the spec example toggle off the reading screen until the fields open", async () => {
    renderBlock();
    expect(screen.queryByTestId("doc-frontmatter-example-toggle")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    const toggle = await screen.findByTestId("doc-frontmatter-example-toggle");
    expect(toggle, "this fixture has no spec example, so the test would pass idly").not.toBeNull();
    expect(screen.getByTestId("doc-frontmatter-dialog")).toContainElement(toggle);
  });

  it("opens the fields in a centred sheet and closes it from its close button", () => {
    renderBlock();
    const summary = screen.getByTestId("doc-frontmatter-summary");
    fireEvent.click(summary);

    const sheet = screen.getByTestId("doc-frontmatter-dialog");
    expect(summary).toHaveAttribute("aria-expanded", "true");
    // Located by position, not wording (`.claude/rules/documentation.md`, `docs/GLOSSARY.md`).
    const note = within(sheet).getByTestId("doc-frontmatter-note");
    expect((note.textContent ?? "").trim().length).toBeGreaterThan(0);

    fireEvent.click(within(sheet).getByRole("button", { name: koMessages.docsVault.frontmatterBlock.close }));
    expect(summary).toHaveAttribute("aria-expanded", "false");
  });

  it("lists every graph-source field once the fields open", () => {
    renderBlock();
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.getByText("developer-experience")).toBeInTheDocument();
    expect(screen.getByText("active")).toBeInTheDocument();
  });

  it("renders the English collapsed summary copy", () => {
    renderBlock("en");
    const summary = within(screen.getByTestId("doc-frontmatter-summary"));
    expect(summary.getByText("6 fields")).toBeInTheDocument();
  });

  it("says under relation fields what reads them, and nothing without one", () => {
    const help = enMessages.docsVault.frontmatterBlock.relationsConsumerHelp;
    renderBlock("en");
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.getByTestId("doc-frontmatter-relations-help")).toHaveTextContent(help);
    cleanup();
    renderBlock("en", { frontmatter: { kind: "capability", title: "CLI Developer Entry" } });
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.queryByText(help)).not.toBeInTheDocument();
  });

  it("linkifies resolvable reference slugs and navigates on click, leaving unresolved ones plain", () => {
    const onNavigate = vi.fn();
    const resolveRef = (token: string) =>
      token === "developer-experience"
        ? "domains/developer-experience"
        : token === "mcp-server"
          ? "capabilities/mcp-server"
          : null;
    const docWithGhost: VaultDoc = {
      ...doc,
      frontmatter: { ...doc.frontmatter, depends_on: ["mcp-server", "ghost-ref"] },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={docWithGhost} onNavigate={onNavigate} resolveRef={resolveRef} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));

    const domainRef = screen.getByTestId("doc-frontmatter-ref-developer-experience");
    expect(domainRef.tagName).toBe("BUTTON");
    fireEvent.click(domainRef);
    expect(onNavigate).toHaveBeenCalledWith("domains/developer-experience");

    fireEvent.click(screen.getByTestId("doc-frontmatter-ref-mcp-server"));
    expect(onNavigate).toHaveBeenCalledWith("capabilities/mcp-server");

    expect(screen.queryByTestId("doc-frontmatter-ref-ghost-ref")).not.toBeInTheDocument();
    expect(screen.getByText("ghost-ref")).toBeInTheDocument();
  });

  it("keeps reference fields plain text when no resolveRef/onNavigate is supplied", () => {
    renderBlock();
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.queryByTestId("doc-frontmatter-ref-developer-experience")).not.toBeInTheDocument();
    expect(screen.getByText("developer-experience")).toBeInTheDocument();
  });

  it("hides the quick-patch action when canEdit/onPatch are not supplied (read-only default)", () => {
    renderBlock();
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.queryByText("종류 / 도메인 / 제목 / 이름 수정")).not.toBeInTheDocument();
  });

  it("shows a quick-patch action for a writable local vault and saves kind/domain/title edits", async () => {
    const onPatch = vi.fn().mockResolvedValue(undefined);
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock
          doc={doc}
          canEdit
          domainOptions={[
            { slug: "developer-experience", title: "Developer Experience" },
            { slug: "graph-quality", title: "Graph Quality" },
          ]}
          onPatch={onPatch}
        />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    fireEvent.click(screen.getByText("종류 / 도메인 / 제목 / 이름 수정"));

    fireEvent.click(screen.getByLabelText("도메인", { exact: false }));
    fireEvent.click(screen.getByRole("option", { name: "Graph Quality" }));
    fireEvent.click(screen.getByText("저장"));

    await vi.waitFor(() => {
      expect(onPatch).toHaveBeenCalledWith({ domain: "graph-quality" });
    });
  });

  it("lists the per-language names beside the title and edits them in the quick patch", async () => {
    const onPatch = vi.fn().mockResolvedValue(undefined);
    const named: VaultDoc = {
      ...doc,
      frontmatter: { ...doc.frontmatter, display_ko: "CLI 개발자 입구", display_en: "CLI developer entry" },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={named} canEdit onPatch={onPatch} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.getByText("display_ko:")).toBeInTheDocument();
    expect(screen.getByText("CLI 개발자 입구")).toBeInTheDocument();
    expect(screen.getByText("display_en:")).toBeInTheDocument();

    fireEvent.click(screen.getByText("종류 / 도메인 / 제목 / 이름 수정"));
    // Reader's language first.
    const koField = screen.getByTestId("doc-frontmatter-display-name-ko");
    const enField = screen.getByTestId("doc-frontmatter-display-name-en");
    expect(koField).toHaveValue("CLI 개발자 입구");
    expect(koField.compareDocumentPosition(enField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.change(koField, { target: { value: "CLI 입구" } });
    fireEvent.change(enField, { target: { value: "  " } });
    fireEvent.click(screen.getByText("저장"));
    await vi.waitFor(() => {
      expect(onPatch).toHaveBeenCalledWith({ display_ko: "CLI 입구", display_en: null });
    });
  });

  it("says a refused save in the reader's language and keeps the thrown English off the page", async () => {
    const { VaultConflictError } = await import("@/entities/vault-session");
    const onPatch = vi
      .fn()
      .mockRejectedValueOnce(new VaultConflictError(doc.slug, 1000, 2000))
      .mockRejectedValueOnce(new Error("EIO: i/o error, write"));
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={doc} canEdit onPatch={onPatch} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    fireEvent.click(screen.getByText("종류 / 도메인 / 제목 / 이름 수정"));
    fireEvent.change(screen.getByDisplayValue("CLI Developer Entry"), { target: { value: "CLI entry" } });

    fireEvent.click(screen.getByText("저장"));
    const conflict = await screen.findByTestId("doc-frontmatter-save-error");
    expect(conflict).toHaveTextContent(koMessages.docsVault.frontmatterBlock.saveConflict);
    expect(conflict.textContent).not.toMatch(/Vault conflict|modified externally/);
    expect(screen.getByDisplayValue("CLI entry")).toBeInTheDocument();

    fireEvent.click(screen.getByText("저장"));
    await vi.waitFor(() =>
      expect(screen.getByTestId("doc-frontmatter-save-error")).toHaveTextContent(
        koMessages.docsVault.frontmatterBlock.saveFailed,
      ),
    );
    const failed = screen.getByTestId("doc-frontmatter-save-error");
    expect(failed.textContent).not.toContain("EIO");
    expect(failed).toHaveAttribute("data-failure-detail", "EIO: i/o error, write");
  });

  it("flags a reference the folder has no document for, on the referrer's own page", () => {
    found({ dangling: ["capabilities/qa-probe-delete-me"] });
    renderBlock("ko", { frontmatter: { ...doc.frontmatter, dependencies: ["capabilities/mcp-server", "capabilities/qa-probe-delete-me"] } });
    const row = screen
      .getAllByTestId("doc-frontmatter-issue")
      .find((element) => element.getAttribute("data-issue-code") === "dangling-graph-reference");
    expect(row).toHaveAttribute("data-severity", "warning");
    expect(row).toHaveTextContent("capabilities/qa-probe-delete-me");
    expect(row?.textContent).not.toContain("capabilities/mcp-server");
  });

  it("accuses nothing until the folder is judged", () => {
    renderBlock();
    expect(screen.queryByTestId("doc-frontmatter-validator-warnings")).not.toBeInTheDocument();
  });

  it("asks what a kind change would be told once typing settles, and about the saved document again once it is undone", async () => {
    vi.useFakeTimers();
    try {
      render(
        <IntlProvider locale="ko" messages={koMessages}>
          <DocFrontmatterBlock doc={doc} canEdit onPatch={vi.fn()} />
        </IntlProvider>,
      );
      act(() => void vi.advanceTimersByTime(400));
      expect(judged.ask).toHaveBeenLastCalledWith(doc.slug, null);
      fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
      fireEvent.click(screen.getByText("종류 / 도메인 / 제목 / 이름 수정"));
      fireEvent.click(screen.getByTestId("doc-frontmatter-kind-select"));
      fireEvent.click(screen.getByRole("option", { name: "컴포넌트" }));
      expect(judged.ask).toHaveBeenLastCalledWith(doc.slug, null);
      act(() => void vi.advanceTimersByTime(400));
      expect(judged.ask).toHaveBeenLastCalledWith(doc.slug, {
        kind: "element", domain: "developer-experience", movesTo: "elements/cli-developer-entry",
      });
      fireEvent.click(screen.getByTestId("doc-frontmatter-kind-select"));
      fireEvent.click(screen.getByRole("option", { name: "기능" }));
      act(() => void vi.advanceTimersByTime(400));
      expect(judged.ask).toHaveBeenLastCalledWith(doc.slug, null);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says before Save that a kind change files the document under its new kind", async () => {
    const onPatch = vi.fn().mockResolvedValue(undefined);
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={doc} canEdit onPatch={onPatch} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    fireEvent.click(screen.getByText("종류 / 도메인 / 제목 / 이름 수정"));
    expect(screen.queryByTestId("doc-frontmatter-move-hint")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("doc-frontmatter-kind-select"));
    fireEvent.click(screen.getByRole("option", { name: "컴포넌트" }));
    expect(screen.getByTestId("doc-frontmatter-move-hint")).toHaveTextContent(
      "elements/cli-developer-entry.md",
    );
    fireEvent.click(screen.getByText("저장"));
    await vi.waitFor(() => expect(onPatch).toHaveBeenCalledWith({ kind: "element" }));
  });

  // A misfiled entry resolves, so only this check can see it.
  it("flags an entry listed under a list for another kind, which the dangling warning cannot see", () => {
    found({ misfiled: [{ token: "elements/companion-memories", key: "capabilities", kind: "element" }] });
    renderBlock("en");
    const rows = screen.getAllByTestId("doc-frontmatter-issue");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAttribute("data-issue-code", "kind-list-mismatch");
    expect(rows[0]).toHaveAttribute("data-severity", "warning");
    expect(rows[0]).toHaveTextContent("elements/companion-memories (Component, in capabilities)");
  });

  it("names, before Save, each document whose list a kind change moves or leaves", async () => {
    const kindChangeReferrers = vi.fn(async (newKind: string, newSlug: string) =>
      newKind === "element"
        ? [
            {
              slug: "domains/developer-experience",
              name: "Developer experience",
              moved: [{ ref: newSlug, from: "capabilities" as const, to: "elements" as const }],
              kept: [],
            },
            {
              // A document keeps no list of elements, so its entry stays (spec §5).
              slug: "cli-decision-record",
              name: "CLI decision record",
              moved: [],
              kept: [{ ref: newSlug, key: "capabilities" as const }],
            },
          ]
        : [],
    );
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={doc} canEdit onPatch={vi.fn()} kindChangeReferrers={kindChangeReferrers} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    fireEvent.click(screen.getByText("종류 / 도메인 / 제목 / 이름 수정"));
    expect(screen.queryByTestId("doc-frontmatter-kind-referrers")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("doc-frontmatter-kind-select"));
    fireEvent.click(screen.getByRole("option", { name: "컴포넌트" }));
    // Asked about the future address.
    expect(kindChangeReferrers).toHaveBeenLastCalledWith("element", "elements/cli-developer-entry");
    const lines = await screen.findAllByTestId("doc-frontmatter-kind-referrer");
    expect(lines.map((line) => line.getAttribute("data-outcome"))).toEqual(["moved", "kept"]);
    expect(lines[0]).toHaveTextContent("Developer experience: 기능 목록에 있는 이 문서를 저장하면 컴포넌트 목록으로 옮겨요.");
    expect(lines[1]).toHaveTextContent(
      "CLI decision record: 기능 목록에 그대로 남아요. CLI decision record에는 컴포넌트 목록을 둘 수 없어서",
    );
    expect(screen.getByTestId("doc-frontmatter-kind-select").getAttribute("aria-describedby")).toContain(
      "doc-frontmatter-kind-referrers-capabilities/cli-developer-entry",
    );
  });

  it("offers the move the folder warning asks for", () => {
    const onMoveToKindFolder = vi.fn();
    found({ issues: [{ code: "slug-outside-kind-folder", severity: "warning" }] });
    const misfiled: VaultDoc = {
      ...doc,
      frontmatter: { ...doc.frontmatter, kind: "element" },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={misfiled} canEdit onPatch={vi.fn()} onMoveToKindFolder={onMoveToKindFolder} />
      </IntlProvider>,
    );
    const move = screen.getByTestId("doc-frontmatter-move-to-kind-folder");
    expect(move).toHaveTextContent("elements/");
    fireEvent.click(move);
    expect(onMoveToKindFolder).toHaveBeenCalledWith("elements/cli-developer-entry");
  });

  it("does not offer the quick-patch action for a non-editable sentinel kind", () => {
    const readmeDoc: VaultDoc = {
      ...doc,
      frontmatter: { ...doc.frontmatter, kind: "vault-readme" },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={readmeDoc} canEdit onPatch={vi.fn()} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.queryByText("종류 / 도메인 / 제목 / 이름 수정")).not.toBeInTheDocument();
  });

  // Fails if a filter that hides errors returns.
  it("surfaces validator ERRORS beside the file, not only warnings", () => {
    found({ issues: [{ code: "missing-uid", severity: "error" }] });
    const noUidDoc: VaultDoc = {
      ...doc,
      frontmatter: { kind: "capability", slug: doc.slug, title: doc.title, domain: "x" },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={noUidDoc} />
      </IntlProvider>,
    );
    const rows = screen.getAllByTestId("doc-frontmatter-issue");
    expect(rows.map((row) => row.getAttribute("data-severity"))).toContain("error");
    expect(within(rows[0]).getByText(/uid/)).toBeInTheDocument();
  });

  // A kind-less node candidate gets a compact diagnostic; a plain guide document shows nothing.
  it("renders a compact diagnostic for a kind-less node candidate, and nothing for a plain doc", () => {
    found({ issues: [{ code: "missing-kind", severity: "warning" }] });
    const kindless: VaultDoc = {
      ...doc,
      frontmatter: { slug: doc.slug, title: doc.title, domain: "developer-experience" },
    };
    const { unmount } = render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={kindless} />
      </IntlProvider>,
    );
    expect(screen.getByTestId("doc-frontmatter-block")).toHaveAttribute(
      "data-variant",
      "diagnostic",
    );
    expect(screen.getAllByTestId("doc-frontmatter-issue").length).toBeGreaterThan(0);
    unmount();

    // What it names is counted against it too, so a document with nothing else wrong still says so.
    found({ dangling: ["capabilities/gone"] });
    const referring = render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={kindless} />
      </IntlProvider>,
    );
    expect(screen.getByTestId("doc-frontmatter-issue")).toHaveTextContent("capabilities/gone");
    referring.unmount();

    found({});
    const plainDoc: VaultDoc = { ...doc, frontmatter: { title: doc.title } };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={plainDoc} />
      </IntlProvider>,
    );
    expect(screen.queryByTestId("doc-frontmatter-block")).toBeNull();
  });

  it("opens the kind form when the line above the text asks for it, even with nothing else to report", () => {
    found({});
    const onKindChosen = vi.fn();
    const plainDoc: VaultDoc = { ...doc, frontmatter: { title: doc.title } };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={plainDoc} canEdit onPatch={vi.fn()} choosingKind onKindChosen={onKindChosen} />
      </IntlProvider>,
    );
    expect(screen.getByTestId("doc-frontmatter-kind-select")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: koMessages.docsVault.frontmatterBlock.editCancel }));
    expect(onKindChosen).toHaveBeenCalledOnce();
  });

  it("surfaces a plain-language validator warning for a capability missing domain — no raw code exposed", () => {
    found({ issues: [{ code: "missing-expected-field", severity: "warning" }] });
    const noDomainDoc: VaultDoc = {
      ...doc,
      frontmatter: { kind: "capability", slug: doc.slug, title: doc.title },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={noDomainDoc} />
      </IntlProvider>,
    );
    const warnings = screen.getByTestId("doc-frontmatter-validator-warnings");
    expect(within(warnings).getByText(/domain/)).toBeInTheDocument();
    expect(within(warnings).queryByText("missing-expected-field")).not.toBeInTheDocument();
  });

  it("offers a collapsed spec-example disclosure for a known kind, derived from the shared new-doc starter", async () => {
    renderBlock();
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.queryByTestId("doc-frontmatter-example")).not.toBeInTheDocument();

    const toggle = await screen.findByTestId("doc-frontmatter-example-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const example = screen.getByTestId("doc-frontmatter-example");
    expect(within(example).getByText(/kind: capability/)).toBeInTheDocument();
    expect(within(example).getByText(/domain: example-domain/)).toBeInTheDocument();
  });

  it("surfaces the definition frontmatter as an always-visible read-mode lede", () => {
    const docWithDefinition: VaultDoc = {
      ...doc,
      frontmatter: { ...doc.frontmatter, definition: "문의를 접수하고 답변하는 역량." },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={docWithDefinition} />
      </IntlProvider>,
    );
    const lede = screen.getByTestId("doc-frontmatter-definition");
    expect(lede).toBeInTheDocument();
    expect(within(lede).getByText("문의를 접수하고 답변하는 역량.")).toBeInTheDocument();
    expect(within(lede).getByText("정의")).toBeInTheDocument();
    expect(screen.queryByTestId("doc-frontmatter-dialog")).not.toBeInTheDocument();
  });

  it("omits the definition lede when no definition frontmatter exists", () => {
    renderBlock();
    expect(screen.queryByTestId("doc-frontmatter-definition")).not.toBeInTheDocument();
  });

  it("hides the spec-example disclosure when the document has no recognizable kind", () => {
    const noKindDoc: VaultDoc = {
      ...doc,
      frontmatter: { status: "draft", slug: doc.slug, title: doc.title },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={noKindDoc} />
      </IntlProvider>,
    );
    expect(screen.queryByTestId("doc-frontmatter-example-toggle")).not.toBeInTheDocument();
    expect(screen.queryByTestId("doc-frontmatter-validator-warnings")).not.toBeInTheDocument();
  });
});

describe("DocFrontmatterBlock code location section", () => {
  const docWithElements: VaultDoc = {
    ...doc,
    frontmatter: {
      ...doc.frontmatter,
      elements: ["mcp/src/index.js", "mcp/src/verify.mjs"],
    },
  };

  it("expanding the block reveals a code-location row for each frontmatter `elements` path", () => {
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={docWithElements} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    const section = screen.getByTestId("doc-frontmatter-code-locations");
    expect(within(section).getByText("mcp/src/index.js")).toBeInTheDocument();
    expect(within(section).getByText("mcp/src/verify.mjs")).toBeInTheDocument();
    expect(section).toHaveTextContent(koMessages.docsVault.frontmatterBlock.codeLocationsConsumerHelp);
  });

  it("omits the section when the document has no `elements` frontmatter", () => {
    renderBlock();
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    expect(screen.queryByTestId("doc-frontmatter-code-locations")).not.toBeInTheDocument();
  });

  it("excludes `elements` entries that don't look like code paths (e.g. a stray vault-node ref)", () => {
    const mixedDoc: VaultDoc = {
      ...doc,
      frontmatter: {
        ...doc.frontmatter,
        elements: ["mcp/src/index.js", "capabilities/mcp-server"],
      },
    };
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={mixedDoc} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    const section = screen.getByTestId("doc-frontmatter-code-locations");
    expect(within(section).getByText("mcp/src/index.js")).toBeInTheDocument();
    expect(within(section).queryByText("capabilities/mcp-server")).not.toBeInTheDocument();
  });

  it("copies the path when the row's copy button is clicked", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={docWithElements} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByTestId("doc-frontmatter-summary"));
    const copyButtons = screen.getAllByTestId("doc-frontmatter-code-location-copy");
    fireEvent.click(copyButtons[0]);
    expect(writeText).toHaveBeenCalledWith("mcp/src/index.js");
  });
});

describe("DocFrontmatterBlock — last-edit provenance", () => {
  function emptyAgentActivityStatus(): AgentActivityStatus {
    return {
      sourcePath: ".ontology-atlas/agent-activity.json",
      exists: false,
      valid: false,
      stale: false,
      ageMs: null,
      heartbeat: null,
      reviewMode: "none",
      reviewTarget: { kind: "none", ontologySlug: null, files: [], label: "none" },
      proof: { count: 0, sources: { mcp: 0, source: 0, verification: 0 }, label: "" },
      refreshRequest: {
        required: false,
        reason: null,
        previousAgent: null,
        previousState: null,
        previousFocus: null,
        previousOntologySlug: null,
        previousFiles: [],
        previousAgeMs: null,
        message: null,
      },
      errorMessage: null,
    };
  }

  function freshHeartbeatStatus(): AgentActivityStatus {
    return {
      ...emptyAgentActivityStatus(),
      exists: true,
      valid: true,
      stale: false,
      ageMs: 1000,
      heartbeat: {
        agent: "claude-code",
        state: "editing",
        focus: {
          summary: "working",
          ontologySlug: "capabilities/cli-developer-entry",
          files: [],
        },
        plan: [],
        evidence: { mcp: [], source: [], codegraph: [], verification: [] },
        updatedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
      },
    };
  }

  it("renders no subject row when neither a heartbeat nor a self-edit record exists (no fabrication)", () => {
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={doc} />
      </IntlProvider>,
    );
    expect(screen.queryByTestId("last-edit-subject-row")).not.toBeInTheDocument();
  });

  it("renders the AI agent subject when a fresh heartbeat names this doc", () => {
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={doc} agentActivityStatus={freshHeartbeatStatus()} />
      </IntlProvider>,
    );
    const row = screen.getByTestId("last-edit-subject-row");
    expect(row).toHaveAttribute("data-edit-subject-kind", "agent");
    expect(row).toHaveTextContent("AI 에이전트");
  });

  it("renders the human subject when this session self-wrote this exact doc", () => {
    const selfEditTimestamps = new Map([[doc.slug, Date.now() - 60_000]]);
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock
          doc={doc}
          agentActivityStatus={emptyAgentActivityStatus()}
          selfEditTimestamps={selfEditTimestamps}
        />
      </IntlProvider>,
    );
    const row = screen.getByTestId("last-edit-subject-row");
    expect(row).toHaveAttribute("data-edit-subject-kind", "human");
    expect(row).toHaveTextContent("나");
  });

  it("renders no conflict badge when the doc's mtime has not changed since it was opened", () => {
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={{ ...doc, mtime: 1000 }} agentActivityStatus={emptyAgentActivityStatus()} />
      </IntlProvider>,
    );
    expect(screen.queryByTestId("mtime-conflict-badge")).not.toBeInTheDocument();
  });

  it("renders the conflict badge when the doc's mtime changes externally after it was opened", () => {
    const changingDoc = { ...doc, mtime: 1000 };
    const { rerender } = render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={changingDoc} agentActivityStatus={emptyAgentActivityStatus()} />
      </IntlProvider>,
    );
    expect(screen.queryByTestId("mtime-conflict-badge")).not.toBeInTheDocument();

    // Simulates the poller picking up an external edit while the panel stays mounted.
    rerender(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock doc={{ ...changingDoc, mtime: 2000 }} agentActivityStatus={emptyAgentActivityStatus()} />
      </IntlProvider>,
    );
    expect(screen.getByTestId("mtime-conflict-badge")).toBeInTheDocument();
  });

  it("does not flag a conflict when the mtime change is explained by this session's own save", () => {
    const changingDoc = { ...doc, mtime: 1000 };
    const selfEditTimestamps = new Map([[doc.slug, Date.now() + 10_000]]);
    const { rerender } = render(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock
          doc={changingDoc}
          agentActivityStatus={emptyAgentActivityStatus()}
          selfEditTimestamps={new Map()}
        />
      </IntlProvider>,
    );
    rerender(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocFrontmatterBlock
          doc={{ ...changingDoc, mtime: 2000 }}
          agentActivityStatus={emptyAgentActivityStatus()}
          selfEditTimestamps={selfEditTimestamps}
        />
      </IntlProvider>,
    );
    expect(screen.queryByTestId("mtime-conflict-badge")).not.toBeInTheDocument();
  });
});

// A line the reader could not read must reach the person editing the document.
describe("DocFrontmatterBlock unreadable parser lines", () => {
  it("explains unreadable lines and unclosed quotes in plain words", () => {
    found({
      issues: [
        { code: "malformed-frontmatter-line", severity: "error" },
        { code: "malformed-quoted-scalar", severity: "error" },
      ],
    });
    renderBlock("ko");

    const rows = screen.getAllByTestId("doc-frontmatter-issue");
    const text = rows.map((row) => row.textContent ?? "").join("\n");
    expect(text).toContain("frontmatter의 한 줄을 읽지 못했어요");
    expect(text).toContain("따옴표로 연 값이 닫히지 않았어요");
    // An unknown code would fall back to the code string, so this also proves both entries exist.
    expect(text).not.toContain("malformed-frontmatter-line");
    expect(text).not.toContain("malformed-quoted-scalar");
    for (const row of rows) expect(row).toHaveAttribute("data-severity", "error");
  });

  it("gives every finding a document can have its own sentence", () => {
    const codes = [
      "missing-kind", "empty-kind", "unknown-kind", "missing-expected-field", "missing-uid", "invalid-uid", "duplicate-uid",
      "invalid-merged-uids", "non-canonical-merged-uids", "non-canonical-graph-array", "slug-outside-kind-folder", "duplicate-slug",
      "orphaned-relation-note", "swallowed-relation-note", "definition-missing", "boundary-missing", "epistemic-exclusion", "uncertainty-missing",
    ];
    for (const locale of ["en", "ko"] as const) {
      found({ issues: codes.map((code) => ({ code, severity: "warning" as const })) });
      const { unmount } = renderBlock(locale);
      const rows = screen.getAllByTestId("doc-frontmatter-issue");
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) for (const code of codes) expect(row.textContent, locale).not.toContain(code);
      unmount();
    }
  });

  it("says one sentence once and how many findings it stands for", () => {
    found({
      issues: [
        { code: "boundary-missing", severity: "warning" },
        { code: "boundary-missing", severity: "warning" },
        { code: "uncertainty-missing", severity: "warning" },
      ],
    });
    renderBlock("en");
    const rows = screen.getAllByTestId("doc-frontmatter-issue");
    expect(rows.map((row) => [row.dataset.issueCode, /×\d+/.exec(row.textContent ?? "")?.[0]])).toEqual([
      ["boundary-missing", "×2"],
      ["uncertainty-missing", undefined],
    ]);
  });

  it("renders no issue rows for a document with nothing wrong", () => {
    found({});
    renderBlock("ko");
    expect(screen.queryByTestId("doc-frontmatter-issue")).not.toBeInTheDocument();
  });
});

describe('recorded canonical graph declarations', () => {
  it.each(['domains', 'capabilities', 'elements', 'dependencies', 'relates', 'describes', 'broader'])('shows the stored %s key and exact target', key => {
    renderBlock('en', { frontmatter: { kind: 'capability', slug: 'capabilities/order-cancel', title: 'Order Cancellation', [key]: ['capabilities/stock-tracking'] } });
    fireEvent.click(screen.getByTestId('doc-frontmatter-summary'));
    const field = screen.getByTestId(`doc-frontmatter-field-${key}`);
    expect(field).toHaveTextContent(`${key}:`);
    expect(field).toHaveTextContent('capabilities/stock-tracking');
  });

  it('uses the existing resolver for canonical dependencies and keeps unresolved targets plain', () => {
    const onNavigate = vi.fn();
    const resolveRef = (ref: string) => ref === 'capabilities/stock-tracking' ? ref : null;
    render(<IntlProvider locale="en" messages={enMessages}><DocFrontmatterBlock doc={{ ...doc, frontmatter: { kind: 'capability', dependencies: ['capabilities/payment-cancel', 'capabilities/stock-tracking'] } }} resolveRef={resolveRef} onNavigate={onNavigate} /></IntlProvider>);
    fireEvent.click(screen.getByTestId('doc-frontmatter-summary'));
    const field = screen.getByTestId('doc-frontmatter-field-dependencies');
    expect(field).toHaveTextContent('capabilities/payment-cancel');
    expect(within(field).queryByTestId('doc-frontmatter-ref-capabilities/payment-cancel')).toBeNull();
    fireEvent.click(within(field).getByTestId('doc-frontmatter-ref-capabilities/stock-tracking'));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('capabilities/stock-tracking');
  });

  it('keeps mixed element code paths out of node navigation and exposes stored relation notes', () => {
    const onNavigate = vi.fn();
    render(<IntlProvider locale="en" messages={enMessages}><DocFrontmatterBlock doc={{ ...doc, frontmatter: { kind: 'capability', elements: ['elements/reservation', 'src/reservation.ts'], relation_notes: { 'elements/reservation': 'Preserves held stock until the order commits.' } } }} resolveRef={ref => ref} onNavigate={onNavigate} /></IntlProvider>);
    fireEvent.click(screen.getByTestId('doc-frontmatter-summary'));
    const field = screen.getByTestId('doc-frontmatter-field-elements');
    expect(field).toHaveTextContent('src/reservation.ts');
    expect(within(field).queryByRole('button', { name: 'src/reservation.ts' })).toBeNull();
    expect(within(field).getByTestId('doc-frontmatter-ref-elements/reservation')).toBeInTheDocument();
    const notes = screen.getByTestId('doc-frontmatter-field-relation_notes');
    expect(notes).toHaveTextContent('elements/reservation');
    expect(notes).toHaveTextContent('Preserves held stock until the order commits.');
    expect(notes).not.toHaveTextContent('[object Object]');
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
