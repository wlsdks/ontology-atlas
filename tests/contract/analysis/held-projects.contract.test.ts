import { describe, expect, it } from 'vitest';

import { folderOfDocs } from '@/tests/helpers/ontology-through-rust';

/** The projects of folders written out here, as the app's own Rust code holds them. */

type Note = { slug?: string; title?: string; frontmatter?: Record<string, unknown>; body?: string };

const heldProjects = async (docs: readonly Note[]) =>
  (await folderOfDocs(docs.map((doc) => ({ ...doc, slug: doc.slug ?? 'x', frontmatter: doc.frontmatter ?? {} })))).projects;

describe("a project row: recognition", () => {
  it("recognizes kind: project regardless of path", async () => {
    const projects = await heldProjects([
      {
        slug: "ontology/project",
        frontmatter: { kind: "project" },
      },
    ]);
    expect(projects).toHaveLength(1);
    expect(projects[0]!.slug).toBe("project");
  });

  it("recognizes a legacy projects/ path without frontmatter", async () => {
    const projects = await heldProjects([{ slug: "projects/legacy-app" }]);
    expect(projects).toHaveLength(1);
    expect(projects[0]!.slug).toBe("legacy-app");
  });

  it("excludes a doc with neither kind nor projects/ prefix", async () => {
    const projects = await heldProjects([
      { slug: "domains/foo", frontmatter: { kind: "domain" } },
      { slug: "random-doc" },
    ]);
    expect(projects).toEqual([]);
  });
});

describe("a project row: slug & name", () => {
  it("prefers fm.slug and falls back to the file name", async () => {
    const projects = await heldProjects([
      {
        slug: "projects/file-name",
        frontmatter: { kind: "project", slug: "custom-slug" },
      },
    ]);
    expect(projects[0]!.slug).toBe("custom-slug");
  });

  it("carries every display_<locale> key as displayNames, and none when the file has none", async () => {
    const [withDisplays] = await heldProjects([
      {
        slug: "projects/foo",
        frontmatter: { kind: "project", title: "Online Store", display_ko: "온라인 쇼핑몰", display_en: "Online Store" },
        title: "Online Store",
      },
    ]);
    expect(withDisplays!.name).toBe("Online Store");
    expect(withDisplays!.displayNames).toEqual({ ko: "온라인 쇼핑몰", en: "Online Store" });

    const [without] = await heldProjects(
      [{ slug: "projects/foo", frontmatter: { kind: "project" }, title: "Doc Title" }]
    );
    expect(without!.displayNames).toBeUndefined();
  });

  it("name fallback chain: fm.name > fm.title > doc.title > fileSlug", async () => {
    const projects = await heldProjects([
      {
        slug: "projects/foo",
        frontmatter: { kind: "project" },
        title: "Doc Title",
      },
    ]);
    expect(projects[0]!.name).toBe("Doc Title");

    const withFmName = await heldProjects([
      {
        slug: "projects/foo",
        frontmatter: { kind: "project", name: "FM Name" },
        title: "Doc Title",
      },
    ]);
    expect(withFmName[0]!.name).toBe("FM Name");
  });

  it("passes over a name or title YAML read as a number", async () => {
    const [project] = await heldProjects([
      {
        slug: "projects/puzzle",
        frontmatter: { kind: "project", name: 2048, title: 7 },
        title: "Puzzle",
      },
    ]);
    expect(project!.name).toBe("Puzzle");
  });
});

describe("a project row: array coerce", () => {
  it("keeps tags, stack and dependencies arrays", async () => {
    const projects = await heldProjects([
      {
        slug: "projects/foo",
        frontmatter: {
          kind: "project",
          tags: ["a", "b"],
          stack: ["nextjs"],
          dependencies: ["other-proj"],
        },
      },
    ]);
    expect(projects[0]!.tags).toEqual(["a", "b"]);
    expect(projects[0]!.stack).toEqual(["nextjs"]);
    expect(projects[0]!.dependencies).toEqual(["other-proj"]);
  });

  it("comma-separated string → split + trim", async () => {
    const projects = await heldProjects([
      {
        slug: "projects/foo",
        frontmatter: { kind: "project", tags: " a , b ,c" },
      },
    ]);
    expect(projects[0]!.tags).toEqual(["a", "b", "c"]);
  });

  it("drops empty array items", async () => {
    const projects = await heldProjects([
      {
        slug: "projects/foo",
        frontmatter: { kind: "project", tags: ["a", "", "b"] },
      },
    ]);
    expect(projects[0]!.tags).toEqual(["a", "b"]);
  });
});

describe("a project row: isHub", () => {
  it("isHub: true → boolean true", async () => {
    const projects = await heldProjects([
      {
        slug: "projects/foo",
        frontmatter: { kind: "project", isHub: true },
      },
    ]);
    expect(projects[0]!.isHub).toBe(true);
  });

  it("reads the string 'true' as isHub true", async () => {
    const projects = await heldProjects([
      {
        slug: "projects/foo",
        frontmatter: { kind: "project", isHub: "true" },
      },
    ]);
    expect(projects[0]!.isHub).toBe(true);
  });

  it("leaves isHub undefined when absent", async () => {
    const projects = await heldProjects([
      { slug: "projects/foo", frontmatter: { kind: "project" } },
    ]);
    expect(projects[0]!.isHub).toBeUndefined();
  });
});

describe("a project row: description fallback", () => {
  const project = async (extra: Partial<Note>) =>
    (await heldProjects([{ slug: "acme", frontmatter: { kind: "project" }, ...extra }]))[0];

  it("falls back to the opening paragraph with Markdown markup stripped", async () => {
    const preview = "**Acme** is a [storefront](../storefront.md) for `small` shops.";
    expect((await project({ body: preview }))!.description).toBe("Acme is a storefront for small shops.");
  });

  it("keeps a written description over the opening paragraph", async () => {
    expect(
      (await project({ frontmatter: { kind: "project", description: "Written." }, body: "Preview." }))!.description,
    ).toBe("Written.");
  });

  it("has an empty description when there is neither", async () => {
    expect((await project({}))!.description).toBe("");
  });
});
