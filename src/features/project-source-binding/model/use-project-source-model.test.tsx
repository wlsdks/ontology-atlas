import { act, renderHook } from "@testing-library/react";
import { noteText, projectSourceProgram } from "@/tests/helpers/project-source-program";
import { waitFor } from "@/tests/helpers/wait-for";
import { describe, expect, it, vi } from "vitest";

import type { VaultDoc } from "@/entities/docs-vault";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { ProjectSourceRuntime } from "@/shared/lib/project-source/project-source-runtime";
import type { ProjectSourceInspection } from "@/shared/lib/vault-folder/native-vault/tauri-project-source";
import {
  projectSlugForSource,
  projectSlugsOfDocs,
  useProjectSourceModel,
} from "./use-project-source-model";

const nodes: KnowledgeGraphNode[] = [
  {
    id: "project:music",
    kind: "project",
    title: "Music",
    agentSlug: "music",
    projectIds: [],
    evidenceIds: ["music"],
    lastApprovedAt: new Date(0),
    lastApprovedBy: "test",
  },
  {
    id: "capability:play",
    kind: "capability",
    title: "Play",
    agentSlug: "capabilities/play",
    projectIds: ["music"],
    evidenceIds: ["capabilities/play"],
    lastApprovedAt: new Date(0),
    lastApprovedBy: "test",
  },
];

const docs: VaultDoc[] = [
  {
    slug: "music",
    path: "music.md",
    title: "Music",
    tags: [],
    frontmatter: { kind: "project", title: "Music", capabilities: ["capabilities/play"] },
    updatedAt: "2026-08-02",
    linksOut: [],
  },
  {
    slug: "capabilities/play",
    path: "capabilities/play.md",
    title: "Play",
    tags: [],
    frontmatter: { kind: "capability", title: "Play", path: "src/play.ts" },
    updatedAt: "2026-08-02",
    linksOut: [],
  },
];

const inspection: ProjectSourceInspection = {
  rootPath: "/private/work/music",
  sourceId: "source-music",
  kind: "git",
  revision: "abc123",
  fingerprint: "git:abc123:clean",
  dirty: false,
  truncated: false,
  files: ["src/play.ts"],
};

const VAULT_PATH = "/private/work/music/docs/ontology";
const vaultHandle = { name: "music" } as FileSystemDirectoryHandle;

/** The app's commands over the documents above, answered by the Rust the app runs. */
function setup(overrides: Partial<ProjectSourceRuntime> = {}, inspect = vi.fn(async (): Promise<ProjectSourceInspection | null> => inspection)) {
  const files = new Map(docs.map((doc) => [doc.path, noteText(doc.frontmatter)]));
  const gone: string[] = [];
  const program = projectSourceProgram({ files, inspect, gone });
  const runtime: ProjectSourceRuntime = {
    pickRoot: async () => inspection.rootPath,
    rootPathOf: () => VAULT_PATH,
    read: vi.fn(program.read),
    propose: vi.fn(program.propose),
    measure: vi.fn(program.measure),
    ...overrides,
  };
  return { files, gone, inspect, program, runtime };
}

function renderModel(runtime: ProjectSourceRuntime, initial: { projectSlug?: string | null; handle?: FileSystemDirectoryHandle | null; docs?: VaultDoc[] } = {}) {
  return renderHook(
    (props: { projectSlug: string | null; handle: FileSystemDirectoryHandle | null; docs: VaultDoc[] }) => useProjectSourceModel({
      projectSlug: props.projectSlug, vaultHandle: props.handle, nodes, docs: props.docs, runtime, pickerTitle: 'Choose the code folder',
    }),
    { initialProps: { projectSlug: "music", handle: vaultHandle, docs, ...initial } },
  );
}

describe("projectSlugsOfDocs", () => {
  it("names a project without a slug field by its file name, as the map does", () => {
    const doc = (slug: string, frontmatter: Record<string, unknown>) => ({ slug, frontmatter }) as unknown as VaultDoc;
    expect(projectSlugsOfDocs([
      doc("project", { kind: "project", title: "Hook probe" }),
      doc("projects/billing", { kind: "project", slug: "billing-core" }),
      doc("domains/cart", { kind: "domain" }),
    ])).toEqual(["project", "billing-core"]);
  });
});

describe("project source model", () => {
  it("uses the canonical agent slug for a project root", () => {
    expect(projectSlugForSource(nodes[0])).toBe("music");
    expect(projectSlugForSource(nodes[1])).toBeNull();
  });

  it("shows a folder with no binding as unmeasured rather than a failure or score", async () => {
    const { runtime } = setup();
    const { result } = renderModel(runtime);

    await waitFor(() => expect(result.current.view).not.toBeNull());
    expect(result.current.view).toMatchObject({
      status: "not_measured",
      topGap: { id: "source_unbound" },
      nextAction: { id: "connect_source" },
      bindingCardinality: 0,
    });
    expect(JSON.stringify(result.current.view)).not.toMatch(/percent|confidence|score/i);
  });

  it("says the binding file is damaged, and offers no press that would write over it", async () => {
    const { runtime, files } = setup();
    files.set(".ontology-atlas/project-sources.json", "{");
    const { result } = renderModel(runtime);

    await waitFor(() => expect(result.current.error).toBe("sidecar_malformed"));
    expect(result.current.view?.status).toBe("invalid");
    expect(result.current.canRunSourceAction).toBe(false);
  });

  // The inspector keeps the project layout while this is true.
  it("says the receipt is being read until it is, and never where no receipt can exist", async () => {
    const { runtime, program } = setup();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const slow = { ...runtime, read: async (question: Parameters<typeof program.read>[0]) => { await gate; return program.read(question); } };
    const { result } = renderModel(slow);

    expect(result.current.loading).toBe(true);
    expect(result.current.view).toBeNull();
    await act(async () => { release(); });
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));
    expect(result.current.loading).toBe(false);

    expect(renderModel(runtime, { handle: null }).result.current.loading).toBe(false);
    expect(renderModel(runtime, { projectSlug: null }).result.current.loading).toBe(false);
  });

  it("asks again when a field of the project changes, and not for a save that changes only a body", async () => {
    const { runtime } = setup();
    const { result, rerender } = renderModel(runtime);
    await waitFor(() => expect(result.current.view).not.toBeNull());
    const asked = (change: (doc: VaultDoc) => VaultDoc) => docs.map((doc) => doc.slug === "capabilities/play" ? change(doc) : doc);

    await act(async () => rerender({ projectSlug: "music", handle: vaultHandle, docs: asked((doc) => ({ ...doc, updatedAt: "2026-08-03" })) }));
    expect(runtime.read).toHaveBeenCalledTimes(1);
    await act(async () => rerender({ projectSlug: "music", handle: vaultHandle, docs: asked((doc) => ({ ...doc, frontmatter: { ...doc.frontmatter, title: "Playback" } })) }));
    expect(runtime.read).toHaveBeenCalledTimes(2);
  });

  it("rechecks a changed repair claim and clears it on a project switch", async () => {
    const inspect = vi.fn(async () => ({ ...inspection, files: [] }));
    const { runtime, files } = setup({}, inspect);
    const { result, rerender } = renderModel(runtime);
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));
    await act(async () => { await result.current.runNextAction(); });
    expect(result.current.repairTarget).toEqual({ nodeId: "capability:play", title: "Play", nodeSlug: "capabilities/play", path: "src/play.ts" });

    const changed = docs.map((doc) => doc.slug === "capabilities/play"
      ? { ...doc, frontmatter: { ...doc.frontmatter, path: "src/moved.ts" } } : doc);
    files.set("capabilities/play.md", noteText(changed[1]!.frontmatter));
    rerender({ projectSlug: "music", handle: vaultHandle, docs: changed });
    await waitFor(() => expect(result.current.view?.nextAction.id).toBe("remeasure_source"));
    expect(result.current.repairTarget).toBeNull();
    await act(async () => { await result.current.runNextAction(); });
    await waitFor(() => expect(result.current.repairTarget?.path).toBe("src/moved.ts"));

    rerender({ projectSlug: "other", handle: vaultHandle, docs: changed });
    expect(result.current.view).toBeNull();
    expect(result.current.repairTarget).toBeNull();
  });

  it("keeps cancellation silent, preserves the receipt view, and restores trigger focus", async () => {
    const trigger = document.createElement("button");
    // The busy trigger loses focus to the page while the picker is open.
    const picker = vi.fn(async () => { trigger.blur(); return null; });
    const { runtime, files } = setup({ pickRoot: picker });
    document.body.append(trigger);
    trigger.focus();
    const { result } = renderModel(runtime);
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));
    const before = result.current.view;

    await act(async () => { await result.current.runNextAction(); });

    expect(picker).toHaveBeenCalledTimes(1);
    expect(result.current.view).toEqual(before);
    expect(result.current.error).toBeNull();
    expect(files.has(".ontology-atlas/project-sources.json")).toBe(false);
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("connects the folder a person picked and shows the verified receipt without its path", async () => {
    const { runtime, files } = setup();
    const { result } = renderModel(runtime);
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));

    await act(async () => { await result.current.runNextAction(); });

    expect(runtime.measure).toHaveBeenCalledWith(expect.objectContaining({ vaultPath: VAULT_PATH, rootPath: inspection.rootPath }));
    expect(result.current.view).toMatchObject({
      status: "verified_current",
      currentness: "current",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
    });
    expect(files.get(".ontology-atlas/project-sources.json")).toContain(inspection.rootPath);
    expect(JSON.stringify(result.current.view)).not.toContain(inspection.rootPath);
  });

  it("says a folder could not be measured, and leaves the project as it was", async () => {
    const { runtime, files } = setup({ propose: async () => null }, vi.fn(async () => null));
    const { result } = renderModel(runtime);
    await waitFor(() => expect(result.current.canRunSourceAction).toBe(true));

    await act(async () => { await result.current.runNextAction(); });

    expect(result.current.error).toBe("measurement_failed");
    expect(result.current.busy).toBe(false);
    expect(result.current.view?.status).toBe("not_measured");
    expect(files.has(".ontology-atlas/project-sources.json")).toBe(false);
  });

  it("proposes the enclosing repository from one walk, and connects it without the picker", async () => {
    const pickRoot = vi.fn(async () => inspection.rootPath);
    const { runtime, inspect, files } = setup({ pickRoot });
    const { result } = renderModel(runtime);

    await waitFor(() => expect(result.current.proposedRoot).not.toBeNull());
    expect(inspect.mock.calls).toEqual([[VAULT_PATH]]);
    expect(result.current.proposedRoot).toEqual({
      rootPath: inspection.rootPath,
      confidence: "high",
      // Measured: 1 declared path was really there.
      witnessSummary: { total: 1, supported: 1, missing: 0 },
    });

    await act(async () => { await result.current.runNextAction({ rootPath: result.current.proposedRoot!.rootPath }); });

    expect(pickRoot).not.toHaveBeenCalled();
    expect(result.current.view).toMatchObject({ status: "verified_current", bindingCardinality: 1 });
    expect(files.get(".ontology-atlas/project-sources.json")).toContain(inspection.rootPath);
    // Confirming removes the question.
    expect(result.current.proposedRoot).toBeNull();
  });

  it("holds the prescription until the proposal settles", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const inspect = vi.fn(async () => { await gate; return inspection; });
    const { runtime } = setup({}, inspect);
    const { result } = renderModel(runtime);

    await waitFor(() => expect(inspect).toHaveBeenCalled());
    // Unknown yet, so nothing draws, or the button swaps its label 300 ms later.
    expect(result.current.proposalSettled).toBe(false);

    await act(async () => { release(); });
    await waitFor(() => expect(result.current.proposalSettled).toBe(true));
    expect(result.current.proposedRoot?.rootPath).toBe(inspection.rootPath);
  });

  it("offers the folder's own repository even when none of the declared paths is in it", async () => {
    const { runtime } = setup({}, vi.fn(async () => ({ ...inspection, files: ["README.md"] })));
    const { result } = renderModel(runtime);
    await waitFor(() => expect(result.current.proposedRoot?.rootPath).toBe(inspection.rootPath));
    expect(result.current.proposedRoot?.confidence).toBe("low");
  });

  it.each([
    ["no repository holds the folder", { ...inspection, kind: "folder" as const }],
    ["the folder cannot be walked", null],
  ])("settles with no proposal when %s", async (_why, answer) => {
    const { runtime } = setup({}, vi.fn(async () => answer));
    const { result } = renderModel(runtime);

    await waitFor(() => expect(result.current.canRunSourceAction && result.current.proposalSettled).toBe(true));
    expect(runtime.propose).toHaveBeenCalledTimes(1);
    expect(result.current.proposedRoot).toBeNull();
  });

  it("turns a check of a folder that has gone into the offer to connect one, not a failure to press again", async () => {
    const { runtime, files, gone } = setup();
    const { result } = renderModel(runtime);
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));
    await act(async () => { await result.current.runNextAction(); });
    const record = files.get(".ontology-atlas/project-sources.json");

    files.set("music.md", noteText({ kind: "project", title: "Music, renamed", capabilities: ["capabilities/play"] }));
    const later = renderModel(runtime);
    await waitFor(() => expect(later.result.current.view?.nextAction.id).toBe("remeasure_source"));
    gone.push(inspection.rootPath);
    await act(async () => { await later.result.current.runNextAction(); });

    expect(later.result.current.view).toMatchObject({ topGap: { id: "source_gone" }, nextAction: { id: "connect_source" }, bindingCardinality: 0 });
    expect(later.result.current.unreadFolder).toBe(inspection.rootPath);
    expect(later.result.current.error).toBeNull();
    expect(files.get(".ontology-atlas/project-sources.json")).toBe(record);
  });
});
