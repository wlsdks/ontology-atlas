import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectInput } from "@/entities/project";
import type { VaultManifest } from "@/entities/docs-vault";
import { buildMarkdown } from "../../../../scripts/lib/frontmatter-codec.mjs";
import { heldVaultThroughRust } from "@/tests/helpers/held-vault-through-rust";
import { useProjectMutations } from "./use-project-mutations";

const mocks = vi.hoisted(() => ({
  mode: "local" as "local" | "no-folder",
  vault: {
    example: false,
    manifest: null as VaultManifest | null,
    fileHandles: new Map<string, unknown>(),
    createDoc: vi.fn(),
    createNodeDoc: vi.fn(),
    updateFrontmatter: vi.fn(),
    saveDoc: vi.fn(),
    deleteDoc: vi.fn(),
  },
}));

vi.mock("@/entities/vault-session/model/vault-source/use-data-source-mode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session/model/vault-source/use-data-source-mode")>()),
  useDataSourceMode: () => mocks.mode,
}));
vi.mock("@/entities/vault-session/model/vault-provider/LocalVaultProvider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session/model/vault-provider/LocalVaultProvider")>()),
  useLocalVault: () => mocks.vault,
  useLocalVaultState: () => mocks.vault,
  useLocalVaultActions: () => mocks.vault,
}));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", async (importOriginal) =>
  (await import("@/tests/helpers/text-commands")).textCommandRuntime(importOriginal));

/** When `heldVaultThroughRust` saves its first file. */
const SEEN = 1_750_000_001_000;

/** A folder whose one note is a project, held as Rust answers it, saved at `SEEN`. */
async function makeManifest(docSlug: string, projectSlug: string, frontmatter: Record<string, string> = {}, body = ""): Promise<VaultManifest> {
  const text = buildMarkdown({ frontmatter: { kind: "project", slug: projectSlug, title: "My project", ...frontmatter }, body });
  return (await heldVaultThroughRust({ [`${docSlug}.md`]: text })).vault().manifest!;
}

function makeInput(slug = "project"): ProjectInput {
  return {
    slug,
    name: "Updated project",
    category: "uncategorized",
    status: "active",
    description: "Updated",
    tags: [],
    stack: [],
    dependencies: [],
    isHub: false,
    position: { x: 0, y: 0 },
  };
}

describe("useProjectMutations path-agnostic project source", () => {
  beforeEach(async () => {
    mocks.mode = "local";
    mocks.vault.example = false;
    mocks.vault.manifest = await makeManifest("project", "project");
    mocks.vault.fileHandles = new Map([["project", {}]]);
    mocks.vault.createDoc.mockReset();
    mocks.vault.createNodeDoc.mockReset();
    mocks.vault.updateFrontmatter.mockReset();
    mocks.vault.saveDoc.mockReset();
    mocks.vault.deleteDoc.mockReset();
  });

  it("preserves the source path and title key shape when updating the root project document", async () => {
    const { result } = renderHook(() => useProjectMutations());

    await act(() => result.current.updateProject(makeInput()));

    expect(mocks.vault.updateFrontmatter).toHaveBeenCalledWith(
      "project",
      expect.objectContaining({
        kind: "project",
        slug: "project",
        title: "Updated project",
      }),
      { expectedMtime: SEEN, heading: { previous: "My project", next: "Updated project" } },
    );
    expect(
      mocks.vault.updateFrontmatter.mock.calls[0]?.[1],
    ).not.toHaveProperty("name");
    expect(mocks.vault.createNodeDoc).not.toHaveBeenCalled();
  });

  it.each([
    ["a new one", "Acme Storefront", { display_en: "Acme Storefront" }],
    ["none", undefined, { display_en: null }],
  ])("writes %s typed as the English name to the key screens read", async (_, nameEn, written) => {
    mocks.vault.manifest = await makeManifest("project", "project", { display_en: "Acme" });
    const { result } = renderHook(() => useProjectMutations());

    await act(() => result.current.updateProject({ ...makeInput(), nameEn }));

    expect(mocks.vault.updateFrontmatter).toHaveBeenCalledWith("project", expect.objectContaining(written), { expectedMtime: SEEN, heading: { previous: "My project", next: "Updated project" } });
  });

  it("leaves an English name nobody changed out of the save", async () => {
    mocks.vault.manifest = await makeManifest("project", "project", { display_en: "Acme" });
    const { result } = renderHook(() => useProjectMutations());

    await act(() => result.current.updateProject({ ...makeInput(), nameEn: "Acme" }));

    expect(mocks.vault.updateFrontmatter.mock.calls[0]?.[1]).not.toHaveProperty("display_en");
  });

  it("a partial name patch changes only the existing title key", async () => {
    const { result } = renderHook(() => useProjectMutations());

    await act(() =>
      result.current.patchProject("project", {
        name: "Renamed project",
      }),
    );

    expect(mocks.vault.updateFrontmatter).toHaveBeenCalledWith(
      "project",
      { title: "Renamed project" },
      { expectedMtime: SEEN, heading: { previous: "My project", next: "Renamed project" } },
    );
  });

  it("hands back the exact text the save wrote, for its Undo", async () => {
    mocks.vault.updateFrontmatter.mockResolvedValue("written");
    const { result } = renderHook(() => useProjectMutations());
    expect(await act(() => result.current.patchProject("project", { owner: "Payments" }))).toBe("written");
  });

  it("renames starter default display_ko and display_en along with the name", async () => {
    mocks.vault.manifest = await makeManifest("project", "project", { display_ko: "내 프로젝트", display_en: "My project" });
    const { result } = renderHook(() => useProjectMutations());

    await act(() =>
      result.current.patchProject("project", { name: "아크메 콘솔" }),
    );

    expect(mocks.vault.updateFrontmatter).toHaveBeenCalledWith(
      "project",
      { title: "아크메 콘솔", display_ko: "아크메 콘솔", display_en: "아크메 콘솔" },
      { expectedMtime: SEEN, heading: { previous: "My project", next: "아크메 콘솔" } },
    );
  });

  it("a display-name patch writes only that locale's display key", async () => {
    mocks.vault.manifest = await makeManifest("project", "project", { display_ko: "커스텀 이름", display_en: "Custom name" });
    const { result } = renderHook(() => useProjectMutations());

    await act(() =>
      result.current.patchProject("project", { displayName: { locale: "ko", value: "새 이름" } }),
    );

    expect(mocks.vault.updateFrontmatter).toHaveBeenCalledWith(
      "project",
      { display_ko: "새 이름" },
      { expectedMtime: SEEN },
    );
  });

  it("keeps user-set display names on rename", async () => {
    mocks.vault.manifest = await makeManifest("project", "project", { display_ko: "커스텀 이름", display_en: "Custom name" });
    const { result } = renderHook(() => useProjectMutations());

    await act(() => result.current.patchProject("project", { name: "Renamed" }));

    expect(mocks.vault.updateFrontmatter).toHaveBeenCalledWith(
      "project",
      { title: "Renamed" },
      { expectedMtime: SEEN, heading: { previous: "My project", next: "Renamed" } },
    );
  });

  it("rejects creating a project with the root project slug", async () => {
    const { result } = renderHook(() => useProjectMutations());

    await expect(
      act(() => result.current.createProject(makeInput())),
    ).rejects.toThrow('Project slug already exists: "project"');
    expect(mocks.vault.createNodeDoc).not.toHaveBeenCalled();
  });

  it("asks Rust for a new project at the address the form chose, with the form's keys", async () => {
    mocks.vault.manifest = null;
    mocks.vault.fileHandles = new Map();
    const { result } = renderHook(() => useProjectMutations());

    await act(() => result.current.createProject(makeInput("fresh")));

    const [request] = mocks.vault.createNodeDoc.mock.calls[0]!;
    expect(request).toMatchObject({ kind: "project", slug: "fresh", createdBy: "human" });
    expect(request.keys).toContainEqual({ key: "slug", value: "fresh" });
    expect(request.keys.map((update: { key: string }) => update.key)).not.toContain("name");
  });

  it("does not write the body's opening as a description when a form left it alone", async () => {
    const opening = "A store that sells one thing.";
    mocks.vault.manifest = await makeManifest("project", "project", {}, `# My project\n\n${opening}\n`);
    const { result } = renderHook(() => useProjectMutations());

    await act(() => result.current.patchProject("project", { description: opening, tags: ["shop"] }));
    await act(() => result.current.updateProject({ ...makeInput(), description: opening }));
    for (const [, updates] of mocks.vault.updateFrontmatter.mock.calls) expect(updates).not.toHaveProperty("description");
    expect(mocks.vault.updateFrontmatter).toHaveBeenCalledTimes(2);

    await act(() => result.current.patchProject("project", { description: "Written by a person." }));
    expect(mocks.vault.updateFrontmatter.mock.calls.at(-1)![1]).toEqual({ description: "Written by a person." });
  });

  it("saves a written description as its key, checked by the time the person saw", async () => {
    const raw = "---\nkind: project\nslug: project\ntitle: My project\ndescription: Old words.\n---\n\n# My project\n";
    mocks.vault.fileHandles = new Map([["project", { getFile: async () => new File([raw], "project.md") }]]);
    const { result } = renderHook(() => useProjectMutations());

    await act(() => result.current.describeProject("project", "New words."));

    expect(mocks.vault.updateFrontmatter).not.toHaveBeenCalled();
    expect(mocks.vault.saveDoc.mock.calls).toEqual([
      ["project", raw.replace("Old words.", "New words."), { expectedMtime: SEEN, expectedText: raw }],
    ]);
  });

  it("deletes the root project by its source VaultDoc slug", async () => {
    const { result } = renderHook(() => useProjectMutations());

    await act(() => result.current.deleteProject("project"));

    expect(mocks.vault.deleteDoc).toHaveBeenCalledWith("project", { expectedMtime: SEEN });
  });

  it("offers no create, edit or delete while the read-only example is open", () => {
    mocks.vault.example = true;
    const { result } = renderHook(() => useProjectMutations());
    expect([result.current.canCreate, result.current.canEdit, result.current.canDelete]).toEqual([false, false, false]);
  });
});
