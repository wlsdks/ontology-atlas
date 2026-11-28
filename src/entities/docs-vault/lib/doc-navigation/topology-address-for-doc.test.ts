import { describe, expect, it } from "vitest";
import type { VaultDoc } from "../../model/vault-manifest";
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
      ),
    ).toBeNull();
    expect(
      topologyAddressForDoc(
        makeDoc({ slug: "README", frontmatter: { kind: "vault-readme" } }),
      ),
    ).toBeNull();
    expect(topologyAddressForDoc(makeDoc({ slug: "y" }))).toBeNull();
  });

  it("links domain, capability and element to focus mode", () => {
    // Non-project nodes are focusable too.
    expect(
      topologyAddressForDoc(
        makeDoc({ slug: "domains/views", frontmatter: { kind: "domain" } }),
      ),
    ).toEqual({ to: "/$locale/topology/", search: { mode: "focus", p: "domains/views" } });
    expect(
      topologyAddressForDoc(
        makeDoc({
          slug: "capabilities/mcp-server",
          frontmatter: { kind: "capability" },
        }),
      ),
    ).toEqual({ to: "/$locale/topology/", search: { mode: "focus", p: "capabilities/mcp-server" } });
    expect(
      topologyAddressForDoc(
        makeDoc({ slug: "elements/foo", frontmatter: { kind: "element" } }),
      ),
    ).toEqual({ to: "/$locale/topology/", search: { mode: "focus", p: "elements/foo" } });
  });

  it("strips the projects/ prefix into ?p=", () => {
    expect(
      topologyAddressForDoc(
        makeDoc({
          slug: "projects/my-app",
          frontmatter: { kind: "project" },
        }),
      ),
    ).toEqual({ to: "/$locale/topology/", search: { p: "my-app" } });
  });

  it("prefers fm.slug", () => {
    expect(
      topologyAddressForDoc(
        makeDoc({
          slug: "projects/my-app",
          frontmatter: { kind: "project", slug: "custom-slug" },
        }),
      ),
    ).toEqual({ to: "/$locale/topology/", search: { p: "custom-slug" } });
  });

  it("uses the last segment for a vault-root doc", () => {
    expect(
      topologyAddressForDoc(
        makeDoc({
          slug: "ontology/project",
          frontmatter: { kind: "project" },
        }),
      ),
    ).toEqual({ to: "/$locale/topology/", search: { p: "project" } });
  });
});
