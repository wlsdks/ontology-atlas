import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";
import enMessages from "../../../../messages/en.json";
import type { VaultDoc } from "@/entities/docs-vault";
import { FixedLocalVault } from "@/tests/helpers/fixed-local-vault";

const answered = vi.hoisted(() => ({ index: new Map<string, string>(), reading: false }));
vi.mock("@/features/vault-ontology", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/vault-ontology")>()),
  useVaultDocDates: () => answered,
}));
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

const { DocMetaBar } = await import("./DocMetaBar");

const doc: VaultDoc = {
  slug: "capabilities/a", path: "capabilities/a.md", title: "A", tags: [], linksOut: [],
  updatedAt: "2026-12-22T12:00:00.000Z", frontmatter: { kind: "capability" },
};
const bar = () => (
  <IntlProvider locale="en" messages={enMessages}>
    <FixedLocalVault vault={{ manifest: null }}><DocMetaBar projects={[]} doc={doc} /></FixedLocalVault>
  </IntlProvider>
);

it("shows the day Git gives the document, no day while Git is asked, and the file's own day without Git", () => {
  answered.reading = true;
  const { rerender } = render(bar());
  expect(screen.queryByTestId("doc-record-time")).not.toBeInTheDocument();

  answered.reading = false;
  answered.index = new Map([[doc.slug, "2026-03-04T12:00:00.000Z"]]);
  rerender(bar());
  expect(screen.getByTestId("doc-record-time")).toHaveTextContent("03/04/2026");

  answered.index = new Map();
  rerender(bar());
  expect(screen.getByTestId("doc-record-time")).toHaveTextContent("12/22/2026");
});
