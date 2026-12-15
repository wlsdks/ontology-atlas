import { act, renderHook } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { describe, expect, it, vi } from "vitest";

import type { VaultDoc } from "@/entities/docs-vault";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { buildProjectSourceReceipt, serializeProjectSourceState } from "@/shared/lib/project-source/project-source-receipt";
import { createMemoryProjectSourceStore } from "@/shared/lib/project-source/project-source-store.fixture";
import type { ProjectSourceInspection } from "@/shared/lib/vault-folder/native-vault/tauri-project-source";
import {
  readProjectSourceSnapshot,
  projectSlugForSource,
  projectSlugsOfDocs,
  useProjectSourceModel,
  type ProjectSourceRuntime,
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

function createFakeVaultHandle() {
  const files = new Map<string, string>();
  const directories = new Set<string>();
  const fileHandle = (path: string) => ({
    getFile: async () => {
      if (!files.has(path)) throw new DOMException("not found", "NotFoundError");
      return { text: async () => files.get(path)! };
    },
    createWritable: async () => {
      let text = "";
      return {
        write: async (chunk: string) => { text += chunk; },
        close: async () => { files.set(path, text); },
      };
    },
  });
  const handle = {
    getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
      if (!directories.has(name)) {
        if (!options?.create) throw new DOMException("not found", "NotFoundError");
        directories.add(name);
      }
      return {
        getFileHandle: async (name: string, options?: { create?: boolean }) => {
          const path = `.ontology-atlas/${name}`;
          if (!files.has(path) && !options?.create) {
            throw new DOMException("not found", "NotFoundError");
          }
          return fileHandle(path);
        },
      };
    },
  };
  return { handle: handle as unknown as FileSystemDirectoryHandle, files };
}

function runtime(overrides: Partial<ProjectSourceRuntime> = {}): ProjectSourceRuntime {
  return {
    pickRoot: async () => inspection.rootPath,
    inspect: async () => inspection,
    rootPathOf: () => null,
    now: () => "2026-08-02T12:00:00.000Z",
    restoreFocus: vi.fn(),
    ...overrides,
  };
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

  it("loads a missing sidecar as unmeasured rather than a failure or score", async () => {
    const snapshot = await readProjectSourceSnapshot({
      store: createMemoryProjectSourceStore(),
      projectSlug: "music",
      graphHash: "project-graph-v1:test",
    });

    expect(snapshot.view).toMatchObject({
      status: "not_measured",
      topGap: { id: "source_unbound" },
      nextAction: { id: "connect_source" },
      bindingCardinality: 0,
    });
    expect(JSON.stringify(snapshot.view)).not.toMatch(/percent|confidence|score/i);
  });

  // The folder is asked only when it can change the receipt; otherwise the probe walks the repo
  // for nothing.
  const { rootPath: _rootPath, ...probe } = inspection;
  const binding = {
    projectSlug: "music",
    sourceId: inspection.sourceId,
    rootPath: inspection.rootPath,
    kind: "git" as const,
    boundAt: "2026-08-02T12:00:00.000Z",
  };

  it("reads a bound folder with no receipt without walking it", async () => {
    const inspect = vi.fn(async () => inspection);
    const snapshot = await readProjectSourceSnapshot({
      store: createMemoryProjectSourceStore(serializeProjectSourceState({ bindings: [binding] })),
      projectSlug: "music",
      graphHash: "project-graph-v1:test",
      inspect,
    });

    expect(inspect).not.toHaveBeenCalled();
    expect(snapshot.view).toMatchObject({
      status: "needs_evidence",
      topGap: { id: "receipt_missing" },
      nextAction: { id: "measure_source" },
      bindingCardinality: 1,
    });
  });

  it("does not walk the folder for a receipt the ontology has already outdated", async () => {
    const inspect = vi.fn(async () => inspection);
    const receipt = buildProjectSourceReceipt({
      projectSlug: "music",
      graphHash: "project-graph-v1:before",
      probe,
      witnesses: [],
      measuredAt: "2026-08-02T12:00:00.000Z",
    });
    const snapshot = await readProjectSourceSnapshot({
      store: createMemoryProjectSourceStore(serializeProjectSourceState({ bindings: [{ ...binding, receipt }] })),
      projectSlug: "music",
      graphHash: "project-graph-v1:after",
      inspect,
    });

    expect(inspect).not.toHaveBeenCalled();
    expect(snapshot.view).toMatchObject({ topGap: { id: "ontology_changed" }, currentness: "stale" });
  });

  it("walks the folder once to settle a current receipt's currentness", async () => {
    const inspect = vi.fn(async () => inspection);
    const receipt = buildProjectSourceReceipt({
      projectSlug: "music",
      graphHash: "project-graph-v1:test",
      probe,
      witnesses: [],
      measuredAt: "2026-08-02T12:00:00.000Z",
    });
    const snapshot = await readProjectSourceSnapshot({
      store: createMemoryProjectSourceStore(serializeProjectSourceState({ bindings: [{ ...binding, receipt }] })),
      projectSlug: "music",
      graphHash: "project-graph-v1:test",
      inspect,
    });

    expect(inspect).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalledWith(inspection.rootPath);
    expect(snapshot.view.currentness).toBe("current");
  });

  // The inspector keeps the project layout while this is true.
  it("says the receipt is being read until it is, and never where no receipt can exist", async () => {
    const vault = createFakeVaultHandle();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const read = vault.handle.getDirectoryHandle.bind(vault.handle);
    const slowHandle = {
      getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
        await gate;
        return read(name, options);
      },
    } as unknown as FileSystemDirectoryHandle;
    // A fresh object each render would restart the read forever.
    const sourceRuntime = runtime();
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: slowHandle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));

    expect(result.current.loading).toBe(true);
    expect(result.current.view).toBeNull();
    await act(async () => { release(); });
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));
    expect(result.current.loading).toBe(false);

    const noFolder = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: null,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));
    expect(noFolder.result.current.loading).toBe(false);
    const notAProject = renderHook(() => useProjectSourceModel({
      projectSlug: null,
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));
    expect(notAProject.result.current.loading).toBe(false);
  });

  it("rechecks a changed repair claim and clears it on a project switch", async () => {
    const vault = createFakeVaultHandle();
    const inspect = vi.fn(async () => ({ ...inspection, files: [] }));
    const sourceRuntime = runtime({ inspect });
    const { result, rerender } = renderHook(({ projectSlug, currentDocs }) => useProjectSourceModel({
      projectSlug, vaultHandle: vault.handle, nodes, docs: currentDocs, runtime: sourceRuntime,
    }), { initialProps: { projectSlug: "music", currentDocs: docs } });
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));
    await act(async () => { await result.current.runNextAction(); });
    expect(result.current.repairTarget?.nodeId).toBe("capability:play");
    const changed = docs.map((doc) => doc.slug === "capabilities/play"
      ? { ...doc, frontmatter: { ...doc.frontmatter, path: "src/moved.ts" } } : doc);
    rerender({ projectSlug: "music", currentDocs: changed });
    expect(result.current.repairTarget).toBeNull();
    expect(result.current.view?.nextAction.id).toBe("remeasure_source");
    await act(async () => { await result.current.runNextAction(); });
    await waitFor(() => expect(result.current.repairTarget?.path).toBe("src/moved.ts"));
    expect(inspect).toHaveBeenCalledTimes(2);
    rerender({ projectSlug: "other", currentDocs: changed });
    expect(result.current.view).toBeNull();
    expect(result.current.repairTarget).toBeNull();
  });

  it("keeps cancellation silent, preserves the receipt view, and restores trigger focus", async () => {
    const vault = createFakeVaultHandle();
    const restoreFocus = vi.fn();
    const picker = vi.fn(async () => null);
    const sourceRuntime = runtime({ pickRoot: picker, restoreFocus });
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));
    const before = result.current.view;

    await act(async () => { await result.current.runNextAction(); });

    expect(picker).toHaveBeenCalledTimes(1);
    expect(result.current.view).toEqual(before);
    expect(result.current.error).toBeNull();
    expect(vault.files.has(".ontology-atlas/project-sources.json")).toBe(false);
    expect(restoreFocus).toHaveBeenCalledWith(trigger);
    trigger.remove();
  });

  it("writes only after inspection and exposes the verified receipt immediately", async () => {
    const vault = createFakeVaultHandle();
    const inspect = vi.fn(async () => inspection);
    const sourceRuntime = runtime({ inspect });
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));
    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));

    await act(async () => { await result.current.runNextAction(); });

    expect(inspect).toHaveBeenCalledWith(inspection.rootPath, null);
    expect(result.current.view).toMatchObject({
      status: "verified_current",
      currentness: "current",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
    });
    const raw = vault.files.get(".ontology-atlas/project-sources.json") ?? "";
    expect(raw).toContain(inspection.rootPath);
    expect(JSON.stringify(result.current.view)).not.toContain(inspection.rootPath);
  });

  /**
   * The contract: one measurement of the vault root and no folder walk; confirming skips the
   * picker; the evidence is measured; without a measurement only the plain picker shows.
   */
  const vaultRootPath = "/private/work/music/docs/ontology";

  it("proposes the enclosing repository from one vault-root probe", async () => {
    const vault = createFakeVaultHandle();
    const inspect = vi.fn(async () => inspection);
    const sourceRuntime = runtime({ inspect, rootPathOf: () => vaultRootPath });
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));

    await waitFor(() => expect(result.current.proposedRoot).not.toBeNull());
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalledWith(vaultRootPath, vaultRootPath);
    expect(result.current.proposedRoot).toEqual({
      rootPath: inspection.rootPath,
      marker: "enclosing_git_repository",
      confidence: "high",
      // Measured: 1 declared path was really there.
      witnessSummary: { total: 1, supported: 1, missing: 0 },
    });
  });

  it("confirms the proposed root without opening the picker", async () => {
    const vault = createFakeVaultHandle();
    const pickRoot = vi.fn(async () => inspection.rootPath);
    const sourceRuntime = runtime({ pickRoot, rootPathOf: () => vaultRootPath });
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));
    await waitFor(() => expect(result.current.proposedRoot).not.toBeNull());
    const proposed = result.current.proposedRoot!.rootPath;

    await act(async () => { await result.current.runNextAction({ rootPath: proposed }); });

    expect(pickRoot).not.toHaveBeenCalled();
    expect(result.current.view).toMatchObject({
      status: "verified_current",
      currentness: "current",
      bindingCardinality: 1,
    });
    expect(vault.files.get(".ontology-atlas/project-sources.json") ?? "").toContain(proposed);
    // Confirming removes the question.
    expect(result.current.proposedRoot).toBeNull();
  });

  it("holds the prescription until the inference settles", async () => {
    const vault = createFakeVaultHandle();
    let release: (() => void) | null = null;
    const inspect = vi.fn(
      () => new Promise<ProjectSourceInspection | null>((resolve) => {
        release = () => resolve(inspection);
      }),
    );
    const sourceRuntime = runtime({ inspect, rootPathOf: () => vaultRootPath });
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));

    await waitFor(() => expect(inspect).toHaveBeenCalled());
    // Unknown yet, so nothing draws, or the button swaps its label 300 ms later.
    expect(result.current.proposalSettled).toBe(false);

    await act(async () => { release?.(); });
    await waitFor(() => expect(result.current.proposalSettled).toBe(true));
    expect(result.current.proposedRoot?.rootPath).toBe(inspection.rootPath);
  });

  it("stays silent when the vault has no enclosing repository", async () => {
    const vault = createFakeVaultHandle();
    const inspect = vi.fn(async () => ({ ...inspection, kind: "folder" as const }));
    const sourceRuntime = runtime({ inspect, rootPathOf: () => vaultRootPath });
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));

    await waitFor(() => expect(inspect).toHaveBeenCalledWith(vaultRootPath, vaultRootPath));
    await waitFor(() => expect(result.current.canRunSourceAction).toBe(true));
    expect(result.current.proposedRoot).toBeNull();
  });

  it("stays silent when the declared paths do not land in the candidate", async () => {
    const vault = createFakeVaultHandle();
    const inspect = vi.fn(async () => ({ ...inspection, files: ["README.md"] }));
    const sourceRuntime = runtime({ inspect, rootPathOf: () => vaultRootPath });
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));

    await waitFor(() => expect(inspect).toHaveBeenCalledWith(vaultRootPath, vaultRootPath));
    await waitFor(() => expect(result.current.canRunSourceAction).toBe(true));
    // 0 of 1 declared path is low confidence, never sold as a confirm button.
    expect(result.current.proposedRoot).toBeNull();
  });

  it("stays unmeasured and settles with no proposal when the native side answers nothing", async () => {
    const vault = createFakeVaultHandle();
    const inspect = vi.fn(async () => null);
    const sourceRuntime = runtime({ inspect });
    const { result } = renderHook(() => useProjectSourceModel({
      projectSlug: "music",
      vaultHandle: vault.handle,
      nodes,
      docs,
      runtime: sourceRuntime,
    }));

    await waitFor(() => expect(result.current.view?.status).toBe("not_measured"));
    // A surface that cannot measure does not wait: the degraded notice shows on the first frame.
    expect(result.current.proposalSettled).toBe(true);
    expect(result.current.proposedRoot).toBeNull();
  });
});
