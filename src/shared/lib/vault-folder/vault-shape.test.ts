import { describe, expect, it } from "vitest";

import { describeVaultShape, countVaultContents, isOrganizationFolder, type VaultShapeDoc } from "./vault-shape";

describe("describeVaultShape reads the folder, not a setting", () => {
  it("calls one project node a map, and the template alone a wiki", () => {
    expect(describeVaultShape([{ slug: "project", frontmatter: { kind: "project" } }])).toEqual({ map: true, wiki: false, organization: false, organizationDocuments: false });
    expect(describeVaultShape([{ slug: "wiki/_template", frontmatter: {} }])).toEqual({ map: false, wiki: true, organization: false, organizationDocuments: false });
  });

  it("does not count the vault README, a page's missing kind, or an empty folder", () => {
    const none = { map: false, wiki: false, organization: false, organizationDocuments: false };
    expect(describeVaultShape([{ slug: "README", frontmatter: { kind: "vault-readme" } }])).toEqual(none);
    expect(describeVaultShape([{ slug: "notes/todo", frontmatter: { title: "Todo" } }])).toEqual(none);
    expect(describeVaultShape([])).toEqual(none);
  });

  it("sees both when a wiki page and a domain share the folder", () => {
    expect(
      describeVaultShape([
        { slug: "wiki/charter", frontmatter: { title: "Charter" } },
        { slug: "domains/works", frontmatter: { kind: "domain" } },
      ]),
    ).toEqual({ map: true, wiki: true, organization: false, organizationDocuments: false });
  });

  it("calls anything under organization/ an organization, the template alone included, and only a real document something to draw", () => {
    const role = { slug: "organization/roles/claims-lead", frontmatter: { type: "role", title: "Claims lead" } };
    const template = { slug: "organization/_template", frontmatter: {} };
    const page = { slug: "wiki/notes", frontmatter: { title: "Notes" } };
    const concept = { slug: "domains/claims", frontmatter: { kind: "domain" } };
    expect(describeVaultShape([role])).toEqual({ map: false, wiki: false, organization: true, organizationDocuments: true });
    expect(describeVaultShape([template])).toEqual({ map: false, wiki: false, organization: true, organizationDocuments: false });
    expect(describeVaultShape([role, page])).toEqual({ map: false, wiki: true, organization: true, organizationDocuments: true });
    expect(describeVaultShape([role, concept])).toEqual({ map: true, wiki: false, organization: true, organizationDocuments: true });
    // A document the commands cannot type (no `type:`, or one outside the seven) gives the Map nothing to draw.
    const untyped = { slug: "organization/roles/no-type", frontmatter: { title: "No type" } };
    const misnamed = { slug: "organization/roles/misnamed", frontmatter: { type: "Role" } };
    expect(describeVaultShape([untyped, misnamed, template]).organizationDocuments).toBe(false);
    expect(describeVaultShape([untyped, role]).organizationDocuments).toBe(true);
    // A folder named like it elsewhere is not the organization folder.
    expect(describeVaultShape([{ slug: "organizations/acme", frontmatter: {} }]).organization).toBe(false);
  });

  it("counts no concept for an organization document", () => {
    const concept = { slug: "domains/claims", frontmatter: { kind: "domain" } };
    const role = { slug: "organization/roles/claims-lead", frontmatter: { type: "role" } };
    expect(countVaultContents([concept, role]).conceptCount).toBe(countVaultContents([concept]).conceptCount);
  });
});

/** The documents in order, counting how many the walk took. */
function recordingReads(docs: VaultShapeDoc[]) {
  const visited = { count: 0 };
  const iterable: Iterable<VaultShapeDoc> = {
    *[Symbol.iterator]() {
      for (const doc of docs) {
        visited.count += 1;
        yield doc;
      }
    },
  };
  return { iterable, visited };
}

describe("the walk stops as soon as its answer is known", () => {
  const many = (count: number) => Array.from({ length: count }, (_, index) => ({ slug: `domains/d-${index}`, frontmatter: { kind: "domain" } }));

  it("stops a codebase folder with a wiki at the first map document and wiki page, with no organization document", () => {
    const { iterable, visited } = recordingReads([{ slug: "wiki/notes", frontmatter: {} }, ...many(1000)]);
    expect(describeVaultShape(iterable)).toEqual({ map: true, wiki: true, organization: false, organizationDocuments: false });
    expect(visited.count).toBe(2);
  });

  it("calls a folder an organization folder only without a map, and stops at the first concept", () => {
    const template = { slug: "organization/_template", frontmatter: {} };
    expect(isOrganizationFolder([template, { slug: "sources/a", frontmatter: {} }])).toBe(true);
    expect(isOrganizationFolder([{ slug: "wiki/notes", frontmatter: {} }])).toBe(false);
    const { iterable, visited } = recordingReads([template, ...many(1000)]);
    expect(isOrganizationFolder(iterable)).toBe(false);
    expect(visited.count).toBe(2);
  });

  it("keeps an organization folder one when it holds a deliverable, which says type:, never kind:", () => {
    const template = { slug: "organization/_template", frontmatter: {} };
    const weekly = { slug: "deliverables/2026-12-04-weekly", frontmatter: { type: "weekly", title: "Week", written: "2026-12-04" } };
    expect(isOrganizationFolder([template, weekly])).toBe(true);
  });

  it("keeps an organization folder one when a deliverable is keyed kind: by mistake", () => {
    const template = { slug: "organization/_template", frontmatter: {} };
    const keyedKind = { slug: "deliverables/2026-12-04-weekly", frontmatter: { kind: "weekly", title: "Week", written: "2026-12-04" } };
    expect(isOrganizationFolder([template, keyedKind])).toBe(true);
    expect(describeVaultShape([template, keyedKind])).toEqual({ map: false, wiki: false, organization: true, organizationDocuments: false });
  });
});

describe("countVaultContents", () => {
  it("counts every parsed document, wiki pages included", () => {
    // `docCount` matches what the rest of the product already calls a document count - the
    // header chip reads `manifest.docs.length` - so a chooser row and the chip cannot
    // disagree about one folder.
    expect(
      countVaultContents([
        { slug: "project", frontmatter: { kind: "project" } },
        { slug: "wiki/notes", frontmatter: {} },
        { slug: "readme", frontmatter: { kind: "vault-readme" } },
      ]).docCount,
    ).toBe(3);
  });

  it("counts as concepts only the kinds the map draws, never a document", () => {
    const docs = [
      { slug: "project", frontmatter: { kind: "project" } },
      { slug: "domains/works", frontmatter: { kind: "domain" } },
      { slug: "history/retired", frontmatter: { kind: "document" } },
      // Not concepts: a wiki page, an untyped document, the vault README, and a blank kind.
      { slug: "wiki/notes", frontmatter: { kind: "wiki-page" } },
      { slug: "loose", frontmatter: {} },
      { slug: "readme", frontmatter: { kind: "vault-readme" } },
      { slug: "blank", frontmatter: { kind: "   " } },
    ];

    expect(countVaultContents(docs).conceptCount).toBe(2);
    expect(describeVaultShape(docs).map).toBe(true);
  });

  it("reports an empty folder as zero of both, with no kind", () => {
    expect(countVaultContents([])).toEqual({ docCount: 0, conceptCount: 0, folderKind: null });
  });

  it("names a folder of organization documents FDE and any other folder with documents Code", () => {
    const role = { slug: "organization/roles/claims-lead", frontmatter: { type: "role" } };
    const concept = { slug: "domains/claims", frontmatter: { kind: "domain" } };
    expect(countVaultContents([role]).folderKind).toBe("fde");
    expect(countVaultContents([concept]).folderKind).toBe("code");
    expect(countVaultContents([concept, role]).folderKind).toBe("code");
  });

  it("counts no concepts in a wiki-only folder", () => {
    const docs = [
      { slug: "wiki/one", frontmatter: { kind: "wiki-page" } },
      { slug: "wiki/two", frontmatter: { kind: "wiki-page" } },
    ];
    expect(countVaultContents(docs)).toEqual({ docCount: 2, conceptCount: 0, folderKind: "code" });
    expect(describeVaultShape(docs)).toEqual({ map: false, wiki: true, organization: false, organizationDocuments: false });
  });
});
