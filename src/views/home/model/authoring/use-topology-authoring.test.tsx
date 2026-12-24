import { act, renderHook } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { useLayoutEffect, type ReactNode } from "react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";

// Pins the sentence the body editor's conflict raises and the `domain:` a "create under this
// domain" node gets.
// Heavy collaborators are stubbed.
vi.mock("../agent/use-agent-connect-model", () => ({ useAgentConnectModel: () => ({}) }));
vi.mock("./use-topology-edge-interactions", () => ({
  useTopologyEdgeInteractions: () => ({
    selectedEdge: null,
    setSelectedEdge: vi.fn(),
    edgePanelModel: null,
    edgePanelOpen: false,
    heldEdgePanelModel: null,
    setHoverEdge: vi.fn(),
    handleHoverEdge: vi.fn(),
    hoverEdgeCardModel: null,
    handleHoverCluster: vi.fn(),
    clusterHoverCardModel: null,
  }),
}));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-edit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/vault-folder/native-vault/tauri-vault-edit")>()),
  editorSlug: async () => "capabilities/billing",
}));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", async (importOriginal) =>
  (await import("@/tests/helpers/text-commands")).textCommandRuntime(importOriginal));
vi.mock("@/entities/vault-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session")>()),
  useAgentServer: () => ({ status: "unavailable" }),
}));

import { VaultConflictError } from "@/entities/vault-session";
import failures from "@/messages/en/failures.json";
import { useTopologyAuthoring } from "./use-topology-authoring";

const RAW = "---\nslug: capabilities/doctor\nkind: capability\ntitle: Doctor\n---\n\nOld body.\n";

function node(overrides: Partial<KnowledgeGraphNode>): KnowledgeGraphNode {
  return {
    id: "capability:doctor",
    kind: "capability",
    title: "Doctor",
    evidenceIds: ["capabilities/doctor"],
    ...overrides,
  } as KnowledgeGraphNode;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <IntlProvider locale="en" messages={{ failures }}>{children}</IntlProvider>
);

type Write = (...args: unknown[]) => Promise<unknown>;

function renderAuthoring(
  writes: { readDoc?: () => Promise<File>; saveDoc?: Write; saveDocBody?: Write; updateFrontmatter?: Write; createNodeDoc?: Write; deleteDoc?: Write } = {},
  ask: { meaningEditorIntent: boolean; meaningEditParam: string | null; seen?: unknown[] } = { meaningEditorIntent: false, meaningEditParam: null },
  selected?: KnowledgeGraphNode,
) {
  const toast = { show: vi.fn(), dismiss: vi.fn() };
  const fileHandle = {
    getFile: writes.readDoc ?? (async () => ({
      text: async () => RAW,
      arrayBuffer: async () => new TextEncoder().encode(RAW).buffer,
      lastModified: 1000,
    })),
  } as unknown as FileSystemFileHandle;
  const manifest = {
    version: "1",
    generatedAt: "",
    docs: [{ slug: "capabilities/doctor", mtime: 1000, frontmatter: { kind: "capability", domain: "domains/agent-access" } }],
    backlinksDetail: {},
    tags: {},
    tree: { name: "root", path: "", type: "dir" as const },
  };
  const doctor = node({});
  const domainNode = node({
    id: "domain:agent-access",
    kind: "domain",
    title: "Agent access",
    evidenceIds: ["domains/agent-access"],
  });
  // Built once, since the hook's effects key on these identities.
  const options = {
    setRouteState: vi.fn(),
    selectedSlug: null,
    meaningEditorIntent: ask.meaningEditorIntent,
    meaningEditParam: ask.meaningEditParam,
    toast,
    topologyPreferences: {
      reducedMotion: true,
      t: ((key: string) => key) as never,
      tMeaningEditor: ((key: string) => key) as never,
      relationVocabulary: (() => "") as never,
      relationRegister: "plain" as never,
      activeLocale: "en",
    },
    topologyVaultReadModel: {
      selectedOntologyNode: selected ?? doctor,
      vault: {
        manifest,
        fileHandles: new Map([["capabilities/doctor", fileHandle]]),
        saveDoc: writes.saveDoc ?? vi.fn(async () => "saved"),
        saveDocBody: writes.saveDocBody ?? vi.fn(async () => "saved"),
        updateFrontmatter: writes.updateFrontmatter ?? vi.fn(async () => "linked"),
        deleteDoc: writes.deleteDoc ?? vi.fn(async () => {}),
        createNodeDoc: writes.createNodeDoc ?? vi.fn(async () => ({ slug: "capabilities/billing", text: "" })),
        status: "loaded",
        agentActivityStatus: null,
      } as never,
      ontologyInsight: { nodes: [doctor, domainNode], edges: [] } as never,
      setNeedsVaultReason: vi.fn(),
      recentChanges: { recentNodeIds: new Set<string>() } as never,
      docFreshnessIndex: new Map(),
      updatedAgoNowMs: 0,
      documentLost: false,
      expectRemoval: () => () => undefined,
      expectMade: vi.fn(),
      vaultIdentity: "local:fixture" as const,
      placeRoot: null,
    },
  };
  const hook = renderHook(() => {
    const authoring = useTopologyAuthoring(options);
    useLayoutEffect(() => {
      ask.seen?.push(authoring.meaningEditorState);
    });
    return authoring;
  }, { wrapper });
  return { ...hook, toast };
}

describe("useTopologyAuthoring — a concept only other documents name", () => {
  const unwritten = node({
    id: "domain:billing", kind: "domain", title: "billing",
    evidenceIds: ["capabilities/doctor"], hasOwnDocument: false, ref: "domains/billing",
  });

  it("makes its document from the first description and leaves the naming document alone", async () => {
    const saveDoc = vi.fn(async () => "saved");
    const createNodeDoc = vi.fn(async () => ({ slug: "domains/billing", text: "" }));
    const { result } = renderAuthoring({ saveDoc, createNodeDoc }, undefined, unwritten);
    expect(result.current.nodeEditTarget).toBeNull();
    expect(result.current.conceptUnwritten).toBe(true);

    await act(async () => {
      await result.current.saveConceptDescription("Takes money.");
    });

    expect(saveDoc).not.toHaveBeenCalled();
    expect(createNodeDoc).toHaveBeenCalledWith({
      kind: "domain", title: "billing", displayNames: [], createdBy: "human", description: "Takes money.", slug: "billing",
    });
  });

  it("names the file standing at its address, and offers no new one, when that file does not read as a concept", () => {
    const broken = node({ ...unwritten, id: "capability:doctor", kind: "capability", evidenceIds: ["domains/agent-access"], ref: "capabilities/doctor" });
    const { result } = renderAuthoring({}, undefined, broken);
    expect(result.current.unreadableDocument).toBe("capabilities/doctor");
    expect(result.current.conceptUnwritten).toBe(false);
    expect(renderAuthoring({}, undefined, unwritten).result.current.unreadableDocument).toBeNull();
  });

  it("deletes nothing", async () => {
    const deleteDoc = vi.fn(async () => {});
    const { result } = renderAuthoring({ deleteDoc }, undefined, unwritten);
    await act(async () => {
      await result.current.deleteConcept();
    });
    expect(deleteDoc).not.toHaveBeenCalled();
  });

  it("offers no document for a name a new one would not answer to", () => {
    const path = node({ ...unwritten, id: "element:src/cart.js", kind: "element", ref: "src/cart.js" });
    expect(renderAuthoring({}, undefined, path).result.current.conceptUnwritten).toBe(false);
  });
});

describe("useTopologyAuthoring — the body editor's refusal (D3)", () => {
  const NAMED = { offer: "document:capabilities/doctor", description: "capabilities/doctor.md" };

  it("names a conflict as a conflict and rejects, so the editor keeps the draft", async () => {
    const saveDocBody = vi.fn(async () => {
      throw new VaultConflictError("capabilities/doctor", 1000, 2000);
    });
    const { result, toast } = renderAuthoring({ saveDocBody });
    await waitFor(() => expect(result.current.nodeBody?.slug).toBe("capabilities/doctor"));

    await expect(
      act(async () => {
        await result.current.saveNodeExplanation("My draft.");
      }),
    ).rejects.toBeInstanceOf(VaultConflictError);
    expect(toast.show).toHaveBeenCalledWith("explanationEdit.conflict", "error", undefined, NAMED);
    expect(toast.show).not.toHaveBeenCalledWith("explanationEdit.error", "error", undefined, NAMED);
  });

  it("saves the explanation and a concept edit checked against the text each was made from", async () => {
    const saveDoc = vi.fn(async () => "saved");
    const saveDocBody = vi.fn(async () => "saved");
    const { result, toast } = renderAuthoring({ saveDoc, saveDocBody });
    await waitFor(() => expect(result.current.nodeBody?.slug).toBe("capabilities/doctor"));

    await act(async () => {
      await result.current.saveNodeExplanation("New body.");
    });
    await act(async () => {
      await result.current.saveConceptDescription("A doctor.");
    });

    expect(saveDocBody.mock.calls).toEqual([["capabilities/doctor", "New body.\n", { expectedText: RAW }]]);
    expect(toast.show).toHaveBeenCalledWith("explanationEdit.saved", "success", expect.objectContaining({ label: "manualWrite.undo" }), { offer: "document:capabilities/doctor" });
    expect(saveDoc.mock.calls.map((call) => (call as unknown[])[2])).toEqual([{ expectedMtime: 1000, expectedText: RAW }]);
  });

  it("rejects and says so when the text it was made from could not be read", async () => {
    const saveDocBody = vi.fn(async () => "saved");
    const { result, toast } = renderAuthoring({ saveDocBody });
    expect(result.current.nodeBody).toBeNull();
    await expect(result.current.saveNodeExplanation("My draft.")).rejects.toThrow("document-unread");
    expect(saveDocBody).not.toHaveBeenCalled();
    expect(toast.show).toHaveBeenCalledWith("explanationEdit.error", "error", undefined, NAMED);
    await waitFor(() => expect(result.current.nodeBody?.slug).toBe("capabilities/doctor"));
  });

  it("rejects, says so and names the file when a concept edit cannot read its document", async () => {
    const saveDoc = vi.fn(async () => "saved");
    const readDoc = async () => { throw new Error("No such file or directory (os error 2)"); };
    const { result, toast } = renderAuthoring({ saveDoc, readDoc });
    await expect(result.current.saveConceptDescription("A doctor.")).rejects.toThrow("No such file");
    await expect(result.current.renameConcept("Doctor")).rejects.toThrow("No such file");
    expect(saveDoc).not.toHaveBeenCalled();
    expect(toast.show.mock.calls.map((call) => [call[1], call[3]])).toEqual([["error", NAMED], ["error", NAMED]]);
  });

  it("keeps the generic sentence for a failure that is not a conflict", async () => {
    const saveDocBody = vi.fn(async () => {
      throw new Error("disk full");
    });
    const { result, toast } = renderAuthoring({ saveDocBody });
    await waitFor(() => expect(result.current.nodeBody?.slug).toBe("capabilities/doctor"));

    await expect(
      act(async () => {
        await result.current.saveNodeExplanation("My draft.");
      }),
    ).rejects.toThrow("disk full");
    expect(toast.show).toHaveBeenCalledWith("explanationEdit.error", "error", undefined, NAMED);
  });

  it("says why when the computer gave a reason", async () => {
    const saveDocBody = vi.fn(async () => {
      throw new Error("Permission denied (os error 13)");
    });
    const { result, toast } = renderAuthoring({ saveDocBody });
    await waitFor(() => expect(result.current.nodeBody?.slug).toBe("capabilities/doctor"));
    await expect(act(async () => {
      await result.current.saveNodeExplanation("My draft.");
    })).rejects.toThrow();
    expect(toast.show).toHaveBeenCalledWith(failures["permission-denied"], "error", undefined, NAMED);
  });
});

describe("useTopologyAuthoring — the domain a new concept is filed under (D10)", () => {
  it("offers each domain by its own address, the spelling every agent-written node uses", () => {
    const { result } = renderAuthoring();
    expect(result.current.createNodePlaces.filter((place) => place.kind === "domain")).toMatchObject([
      { value: "domains/agent-access", label: "Agent access" },
    ]);
  });

  it("writes a concept created on screen at once, stamped as written by a person", async () => {
    const createNodeDoc = vi.fn(async () => ({ slug: "capabilities/billing", text: "" }));
    const { result } = renderAuthoring({ createNodeDoc });
    await act(async () => {
      await result.current.createNode({ title: "Billing", kind: "capability", description: "Charges customers." });
    });
    expect(createNodeDoc.mock.calls).toEqual([
      [{ kind: "capability", title: "Billing", displayNames: [], createdBy: "human", description: "Charges customers." }],
    ]);
  });
});

describe("useTopologyAuthoring — a domain made inside a project", () => {
  const project = node({ id: "project:shop", kind: "project", title: "Shop", evidenceIds: ["capabilities/doctor"] });

  it("is written into the project's own list, checked against the text that was read", async () => {
    const updateFrontmatter = vi.fn(async () => "linked");
    const createNodeDoc = vi.fn(async () => ({ slug: "domains/billing", text: "made" }));
    const { result } = renderAuthoring({ createNodeDoc, updateFrontmatter });
    await act(async () => void (await result.current.addConceptInGroup(project, "domain", "Billing")));
    expect(updateFrontmatter.mock.calls).toEqual([
      ["capabilities/doctor", {}, { expectedMtime: 1000, relation: { to: { relation: "contains", target: "domains/billing", targetKind: "domain" } } }],
    ]);
  });

  it("is kept, and said to be unconnected, when the project will not take the line", async () => {
    const deleteDoc = vi.fn(async () => {});
    const { result, toast } = renderAuthoring({
      createNodeDoc: async () => ({ slug: "domains/billing", text: "made" }),
      updateFrontmatter: async () => { throw new VaultConflictError("capabilities/doctor", 1000, 2000); },
      deleteDoc,
    });
    await act(async () => void (await result.current.addConceptInGroup(project, "domain", "Billing")));
    expect(deleteDoc).not.toHaveBeenCalled();
    expect(toast.show).toHaveBeenLastCalledWith("createNode.toastUnlinked", "success", expect.anything(), { offer: "document:capabilities/billing" });
  });
});

describe("useTopologyAuthoring — a component made inside a capability", () => {
  const relation = { to: { relation: "contains", target: "elements/token-signer", targetKind: "element" } };
  const made = () => vi.fn(async (..._: unknown[]) => ({ slug: "elements/token-signer", text: "made" }));

  it("goes into the capability's own list from its row, and keeps the capability's domain", async () => {
    const updateFrontmatter = vi.fn(async () => "linked");
    const createNodeDoc = made();
    const { result } = renderAuthoring({ createNodeDoc, updateFrontmatter });
    await act(async () => void (await result.current.addConceptInGroup(node({}), "element", "Token signer")));
    expect(createNodeDoc.mock.calls[0]?.[0]).toMatchObject({ kind: "element", domain: "domains/agent-access" });
    expect(updateFrontmatter.mock.calls).toEqual([["capabilities/doctor", {}, { expectedMtime: 1000, relation }]]);
  });

  it("goes there from the card too, when the card says that capability", async () => {
    const updateFrontmatter = vi.fn(async () => "linked");
    const createNodeDoc = made();
    const { result } = renderAuthoring({ createNodeDoc, updateFrontmatter });
    await act(async () => void (await result.current.createNode({ title: "Token signer", kind: "element", domain: "capabilities/doctor" })));
    expect(createNodeDoc.mock.calls[0]?.[0]).toMatchObject({ domain: "domains/agent-access" });
    expect(updateFrontmatter.mock.calls).toEqual([["capabilities/doctor", {}, { expectedMtime: 1000, relation }]]);
  });
});

describe("useTopologyAuthoring — the address's edit intent", () => {
  it("opens the meaning editor the address asks for in the first commit, with the relation it names", () => {
    const seen: unknown[] = [];
    renderAuthoring({}, { meaningEditorIntent: true, meaningEditParam: "dependsOn:domain:agent-access", seen });
    expect(seen[0]).toMatchObject({ sourceId: "capability:doctor", initialRelation: "dependsOn", initialTargetId: "domain:agent-access" });
  });
});
