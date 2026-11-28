import { describe, expect, it } from "vitest";
import type { VaultDoc } from "../../model/vault-manifest";
import { ontologyAddressForDoc } from "./ontology-address-for-doc";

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

describe("ontologyAddressForDoc", () => {
  it("returns null without kind", () => {
    expect(ontologyAddressForDoc(makeDoc({ slug: "foo" }))).toBeNull();
    expect(
      ontologyAddressForDoc(
        makeDoc({ slug: "foo", frontmatter: { kind: "" } }),
      ),
    ).toBeNull();
  });

  it("builds the ontology id from kind and slug tail", () => {
    expect(
      ontologyAddressForDoc(
        makeDoc({
          slug: "domains/ontology-core",
          frontmatter: { kind: "domain" },
        }),
      ),
    ).toEqual({ to: "/$locale/ontology/", search: { node: "domain:ontology-core" } });
  });

  it("keeps the slug of a vault-root doc", () => {
    expect(
      ontologyAddressForDoc(
        makeDoc({
          slug: "project",
          frontmatter: { kind: "project" },
        }),
      ),
    ).toEqual({ to: "/$locale/ontology/", search: { node: "project:project" } });
  });
});
