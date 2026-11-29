import { describe, expect, it } from "vitest";
import type { VaultDoc, VaultManifest } from "../../model/vault-manifest";
import { deriveProjectsFromVault } from "./derive-projects-from-vault";

function makeDoc(partial: Partial<VaultDoc>): VaultDoc {
  return {
    slug: partial.slug ?? "x",
    path: partial.path ?? `${partial.slug ?? "x"}.md`,
    title: partial.title ?? "",
    description: partial.description,
    tags: partial.tags ?? [],
    frontmatter: partial.frontmatter ?? {},
    definitionPreview: partial.definitionPreview,
    updatedAt: partial.updatedAt ?? new Date(0).toISOString(),
    linksOut: partial.linksOut ?? [],
  };
}

function makeManifest(docs: VaultDoc[]): VaultManifest {
  return {
    version: "1",
    generatedAt: new Date().toISOString(),
    docs,
    backlinkSources: {},
    tags: {},
    tree: { name: "vault", path: "", type: "dir" },
  };
}

describe("deriveProjectsFromVault recognition", () => {
  it("recognizes kind: project regardless of path", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "ontology/project",
          frontmatter: { kind: "project" },
        }),
      ]),
    );
    expect(projects).toHaveLength(1);
    expect(projects[0]!.slug).toBe("project");
  });

  it("recognizes a legacy projects/ path without frontmatter", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([makeDoc({ slug: "projects/legacy-app" })]),
    );
    expect(projects).toHaveLength(1);
    expect(projects[0]!.slug).toBe("legacy-app");
  });

  it("excludes a doc with neither kind nor projects/ prefix", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({ slug: "domains/foo", frontmatter: { kind: "domain" } }),
        makeDoc({ slug: "random-doc" }),
      ]),
    );
    expect(projects).toEqual([]);
  });
});

describe("deriveProjectsFromVault — slug & name", () => {
  it("prefers fm.slug and falls back to computeProjectSlug", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/file-name",
          frontmatter: { kind: "project", slug: "custom-slug" },
        }),
      ]),
    );
    expect(projects[0]!.slug).toBe("custom-slug");
  });

  it("carries every display_<locale> key as displayNames, and none when the file has none", () => {
    const [withDisplays] = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/foo",
          frontmatter: { kind: "project", title: "Online Store", display_ko: "온라인 쇼핑몰", display_en: "Online Store" },
          title: "Online Store",
        }),
      ]),
    );
    expect(withDisplays!.name).toBe("Online Store");
    expect(withDisplays!.displayNames).toEqual({ ko: "온라인 쇼핑몰", en: "Online Store" });

    const [without] = deriveProjectsFromVault(
      makeManifest([makeDoc({ slug: "projects/foo", frontmatter: { kind: "project" }, title: "Doc Title" })]),
    );
    expect(without!.displayNames).toBeUndefined();
  });

  it("name fallback chain: fm.name > fm.title > doc.title > fileSlug", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/foo",
          frontmatter: { kind: "project" },
          title: "Doc Title",
        }),
      ]),
    );
    expect(projects[0]!.name).toBe("Doc Title");

    const withFmName = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/foo",
          frontmatter: { kind: "project", name: "FM Name" },
          title: "Doc Title",
        }),
      ]),
    );
    expect(withFmName[0]!.name).toBe("FM Name");
  });

  it("passes over a name or title YAML read as a number", () => {
    const [project] = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/puzzle",
          frontmatter: { kind: "project", name: 2048, title: 7 },
          title: "Puzzle",
        }),
      ]),
    );
    expect(project!.name).toBe("Puzzle");
  });
});

describe("deriveProjectsFromVault — array coerce", () => {
  it("keeps tags, stack and dependencies arrays", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/foo",
          frontmatter: {
            kind: "project",
            tags: ["a", "b"],
            stack: ["nextjs"],
            dependencies: ["other-proj"],
          },
        }),
      ]),
    );
    expect(projects[0]!.tags).toEqual(["a", "b"]);
    expect(projects[0]!.stack).toEqual(["nextjs"]);
    expect(projects[0]!.dependencies).toEqual(["other-proj"]);
  });

  it("comma-separated string → split + trim", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/foo",
          frontmatter: { kind: "project", tags: " a , b ,c" },
        }),
      ]),
    );
    expect(projects[0]!.tags).toEqual(["a", "b", "c"]);
  });

  it("drops empty and non-string array items", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/foo",
          frontmatter: { kind: "project", tags: ["a", "", null, 42, "b"] },
        }),
      ]),
    );
    expect(projects[0]!.tags).toEqual(["a", "b"]);
  });
});

describe("deriveProjectsFromVault — isHub", () => {
  it("isHub: true → boolean true", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/foo",
          frontmatter: { kind: "project", isHub: true },
        }),
      ]),
    );
    expect(projects[0]!.isHub).toBe(true);
  });

  it("reads the string 'true' as isHub true", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({
          slug: "projects/foo",
          frontmatter: { kind: "project", isHub: "true" },
        }),
      ]),
    );
    expect(projects[0]!.isHub).toBe(true);
  });

  it("leaves isHub undefined when absent", () => {
    const projects = deriveProjectsFromVault(
      makeManifest([
        makeDoc({ slug: "projects/foo", frontmatter: { kind: "project" } }),
      ]),
    );
    expect(projects[0]!.isHub).toBeUndefined();
  });
});

describe("deriveProjectsFromVault — description fallback", () => {
  const project = (extra: Partial<VaultDoc>) =>
    deriveProjectsFromVault(makeManifest([makeDoc({ slug: "acme", frontmatter: { kind: "project" }, ...extra })]))[0];

  it("falls back to the definition preview with Markdown markup stripped", () => {
    const preview = "**Acme** is a [storefront](../storefront.md) for `small` shops.";
    expect(project({ definitionPreview: preview })!.description).toBe("Acme is a storefront for small shops.");
  });

  it("keeps a written description over the definition preview", () => {
    expect(
      project({ frontmatter: { kind: "project", description: "Written." }, definitionPreview: "Preview." })!.description,
    ).toBe("Written.");
  });

  it("has an empty description when there is neither", () => {
    expect(project({})!.description).toBe("");
  });
});
