import { cleanup, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../messages/en.json";
import type { VaultDoc } from "@/entities/docs-vault";
import { FixedLocalVault } from "@/tests/helpers/fixed-local-vault";
import { DocMetaBar } from "./DocMetaBar";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

/** Runs in a process of its own (`forkedDomFiles`), where a changed time zone reaches the dates. */
describe("the day a document was checked", () => {
  const before = process.env.TZ;
  afterEach(() => {
    cleanup();
    process.env.TZ = before;
  });

  function checkedOn(reviewed_at: string, zone: string) {
    process.env.TZ = zone;
    const doc: VaultDoc = {
      slug: "capabilities/a", path: "capabilities/a.md", title: "A", tags: [], linksOut: [],
      updatedAt: "2026-06-05T12:00:00.000Z", frontmatter: { kind: "capability", reviewed_at },
    };
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <FixedLocalVault vault={{ manifest: null }}><DocMetaBar projects={[]} doc={doc} /></FixedLocalVault>
      </IntlProvider>,
    );
    return screen.getByText(/^checked /).textContent;
  }

  it.each(["America/Los_Angeles", "UTC", "Asia/Seoul"])("is the written day in %s", (zone) => {
    expect(checkedOn("2026-12-19", zone)).toBe("checked 12/19/2026");
  });

  it("is the person's own day when a time was written", () => {
    expect(checkedOn("2026-12-19T22:00:00Z", "Asia/Seoul")).toBe("checked 12/20/2026");
  });
});
