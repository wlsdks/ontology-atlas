import { describe, expect, it } from "vitest";
import type { VaultDoc } from "@/entities/docs-vault";
import { topologyAddressForDoc } from "./topology-address-for-doc";

function makeDoc(partial: Partial<VaultDoc>): VaultDoc {
  return {
    slug: partial.slug ?? "x",
    path: partial.path ?? `${partial.slug ?? "x"}.md`,
    title: partial.title ?? "",
    description: partial.description,
    tags: partial.tags ?? [],
    frontmatter: partial.frontmatter ?? {},
    updatedAt: partial.updatedAt ?? new Date(0).toISOString(),
    linksOut: partial.linksOut ?? [],
  };
}

describe("topologyAddressForDoc", () => {
  it("returns null for non-graph kinds and missing kind", () => {
    expect(
      topologyAddressForDoc(
        makeDoc({ slug: "docs/x", frontmatter: { kind: "document" } }),
        [],
      ),
    ).toBeNull();
    expect(
      topologyAddressForDoc(
        makeDoc({ slug: "README", frontmatter: { kind: "vault-readme" } }),
        [],
      ),
    ).toBeNull();
    expect(topologyAddressForDoc(makeDoc({ slug: "y" }), [])).toBeNull();
  });

  it("links domain, capability and element to focus mode", () => {
    // Non-project nodes are focusable too.
    expect(
      topologyAddressForDoc(
        makeDoc({ slug: "domains/views", frontmatter: { kind: "domain" } }),
        [],
      ),
    ).toEqual({ to: "/$locale/topology/", search: { mode: "focus", p: "domains/views" } });
    expect(
      topologyAddressForDoc(
        makeDoc({
          slug: "capabilities/mcp-server",
          frontmatter: { kind: "capability" },
        }),
        [],
      ),
    ).toEqual({ to: "/$locale/topology/", search: { mode: "focus", p: "capabilities/mcp-server" } });
    expect(
      topologyAddressForDoc(
        makeDoc({ slug: "elements/foo", frontmatter: { kind: "element" } }),
        [],
      ),
    ).toEqual({ to: "/$locale/topology/", search: { mode: "focus", p: "elements/foo" } });
  });

  it("opens a project under the slug the folder gives its note, and nowhere when the folder names none", () => {
    const note = makeDoc({ slug: "projects/my-app", frontmatter: { kind: "project" } });
    expect(topologyAddressForDoc(note, [{ slug: "other", noteSlug: "project" }, { slug: "my-app", noteSlug: "projects/my-app" }])).toEqual({
      to: "/$locale/topology/",
      search: { p: "my-app" },
    });
    expect(topologyAddressForDoc(note, [])).toBeNull();
  });
});
