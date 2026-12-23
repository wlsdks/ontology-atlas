import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import en from "../../../../../messages/en.json";
import ko from "../../../../../messages/ko.json";
import type { DocumentProblems } from "@/shared/lib/open-vault/validation-protocol";
import { ValidationIssueRows, hasIssueRows, useMissingParts } from "./ValidationIssueRows";

const found = (problems: Partial<DocumentProblems>): DocumentProblems => ({ issues: [], dangling: [], misfiled: [], unreadLine: null, ...problems });
const warnings = (...codes: string[]) => found({ issues: codes.map((code) => ({ code, severity: "warning" as const })) });

function MissingParts({ problems }: { problems: DocumentProblems }) {
  return <p data-testid="missing">{useMissingParts(problems)}</p>;
}

function draw(problems: DocumentProblems, { locale = "en" as "en" | "ko", onMove, onGiveUid }: { locale?: "en" | "ko"; onMove?: (target: string) => void; onGiveUid?: () => void } = {}) {
  return render(
    <IntlProvider locale={locale} messages={locale === "en" ? en : ko}>
      <MissingParts problems={problems} />
      <ValidationIssueRows problems={problems} editing={false} kindFolderTarget={onMove ? "elements/pay" : null} onMoveToKindFolder={onMove} onGiveUid={onGiveUid} />
    </IntlProvider>,
  );
}
const rows = () => screen.queryAllByTestId("doc-frontmatter-issue");

it("names a reference the folder has no document for, and an entry listed under a list for another kind", () => {
  draw(found({ dangling: ["capabilities/gone"], misfiled: [{ token: "elements/memories", key: "capabilities", kind: "element" }] }));
  expect(rows().map((row) => row.dataset.issueCode).sort()).toEqual(["dangling-graph-reference", "kind-list-mismatch"]);
  expect(screen.getByText(/capabilities\/gone/)).toBeInTheDocument();
  expect(screen.getByText(/elements\/memories \(Component, in capabilities\)/)).toBeInTheDocument();
});

it("offers the move the folder warning asks for", () => {
  const onMove = vi.fn();
  draw(warnings("slug-outside-kind-folder"), { onMove });
  fireEvent.click(screen.getByTestId("doc-frontmatter-move-to-kind-folder"));
  expect(onMove).toHaveBeenCalledWith("elements/pay");
});

it("offers the id a document lacks where the folder takes a write, and nothing where it does not", () => {
  const onGiveUid = vi.fn();
  const { unmount } = draw(warnings("missing-uid", "invalid-uid"), { onGiveUid });
  fireEvent.click(screen.getByRole("button", { name: "Give it an id" }));
  expect(onGiveUid).toHaveBeenCalledTimes(1);
  unmount();
  draw(warnings("missing-uid"));
  expect(screen.queryByRole("button")).toBeNull();
});

it("gives every finding a document can have its own sentence, never its code", () => {
  const codes = [
    "missing-kind", "empty-kind", "unknown-kind", "missing-expected-field", "missing-uid", "invalid-uid", "duplicate-uid",
    "invalid-merged-uids", "non-canonical-merged-uids", "non-canonical-graph-array", "slug-outside-kind-folder", "duplicate-slug",
    "orphaned-relation-note", "swallowed-relation-note", "epistemic-exclusion", "malformed-frontmatter-line", "malformed-quoted-scalar",
  ];
  for (const locale of ["en", "ko"] as const) {
    const { unmount } = draw(warnings(...codes), { locale });
    expect(rows()).toHaveLength(codes.length);
    for (const row of rows()) for (const code of codes) expect(row.textContent, locale).not.toContain(code);
    unmount();
  }
});

it("says one sentence once and how many findings it stands for", () => {
  draw(warnings("duplicate-slug", "duplicate-slug", "missing-uid"));
  expect(rows().map((row) => [row.dataset.issueCode, /×\d+/.exec(row.textContent ?? "")?.[0]])).toEqual([["duplicate-slug", "×2"], ["missing-uid", undefined]]);
});

it("says what the text still lacks as one line, and never again as a finding", () => {
  const problems = warnings("uncertainty-missing", "boundary-missing", "boundary-missing", "definition-missing");
  draw(problems);
  expect(screen.getByTestId("missing")).toHaveTextContent("A sentence that says what it is, what it covers and leaves out, what is not yet verified");
  expect(rows()).toHaveLength(0);
  expect(hasIssueRows(problems)).toBe(false);
});

it("draws nothing for a document with nothing wrong", () => {
  draw(found({}));
  expect(rows()).toHaveLength(0);
  expect(screen.getByTestId("missing")).toBeEmptyDOMElement();
});
