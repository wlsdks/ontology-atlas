import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { UseFullDetailModelArgs } from "./use-full-detail-model";

/**
 * Locks the traversal count, not milliseconds: "closed means zero" holds on every machine, and
 * removing the `open` gate fails it.
 */

const groupsSpy = vi.fn(() => ({
  contains: { rows: [], total: 0 },
  usedBy: { rows: [], total: 0 },
  dependsOn: { rows: [], total: 0 },
  belongsTo: { rows: [], total: 0 },
}));
/** What Rust is asked: a new question, or the same one for another language, is another input. */
const reachAsked = vi.fn((_input: string | null) => ({ value: null, waiting: _input !== null }));
const questions = () => [...new Set(reachAsked.mock.calls.map(([input]) => input))];
const codeLocationsSpy = vi.fn(() => [] as string[]);

vi.mock("./use-concept-code-reader", () => ({ useCodeEntry: () => null }));
vi.mock("@/widgets/full-detail", () => ({
  buildFullDetailGroups: (...args: unknown[]) => groupsSpy(...(args as [])),
}));

vi.mock("use-intl", () => ({ useLocale: () => "en" }));
vi.mock("@/features/vault-ontology", () => ({ useFolderAnswerState: (input: string | null) => reachAsked(input) }));

vi.mock("@/entities/knowledge-graph", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/knowledge-graph")>();
  return {
    ...actual,
    deriveCodeLocations: (...args: unknown[]) => codeLocationsSpy(...(args as [])),
  };
});

const { useFullDetailModel } = await import("./use-full-detail-model");

const stamp = new Date(0);

function node(id: string, extra: Partial<KnowledgeGraphNode> = {}): KnowledgeGraphNode {
  return {
    id,
    title: id,
    kind: "capability",
    projectIds: [],
    evidenceIds: [`${id}-doc`],
    lastApprovedAt: stamp,
    lastApprovedBy: "test",
    ...extra,
  };
}

const selected = node("capability:alpha");
const nodes: KnowledgeGraphNode[] = [selected, node("project:p", { kind: "project", title: "P" })];
const edges: KnowledgeGraphEdge[] = [];

const nodeFocus = {
  title: "alpha",
  displayTitle: "alpha",
  kind: "capability",
  sourceSlug: "capability-alpha",
  ownDocumentSlug: "capability-alpha",
  mentionedInSlug: null,
} as never;

// Stable references, as HomePage's real inputs are memoised.
const insight = { nodes, edges };
const changedSlugs: ReadonlySet<string> = new Set<string>();
const onSaveExplanation = () => undefined;

function render(open: boolean, conceptIndex: UseFullDetailModelArgs["conceptIndex"] = null) {
  return renderHook(() =>
    useFullDetailModel({
      open,
      nodeFocus,
      selectedOntologyNode: selected,
      insight,
      conceptIndex,
      changedSlugs,
      nodeBody: null,
      nodeEditTarget: null,
      vaultScope: "local:shop",
      documentLost: false, documentGone: false,
      bodyWritable: false,
      onSaveExplanation,
      datasheet: null,
    }),
  );
}

describe("useFullDetailModel: a closed surface does not traverse the graph", () => {
  beforeEach(() => {
    groupsSpy.mockClear();
    reachAsked.mockClear();
    codeLocationsSpy.mockClear();
  });

  it("hands Details the counts the concept list prints", () => {
    const ledger = { node: node("element:ledger", { kind: "element" }), depth: 2, children: [] };
    const refund = { node: node("capability:refund"), depth: 1, children: [ledger] };
    const pay = { node: node("domain:pay", { kind: "domain" }), depth: 0, children: [refund] };
    render(true, {
      rows: [pay, refund, ledger], roots: [pay], conceptCount: 3, relationCount: 2, domainCount: 1,
      census: new Map([["domain:pay", { domainCount: 0, capabilityCount: 1, elementCount: 1, total: 2 }]]),
    });
    const [, , , options] = groupsSpy.mock.calls.at(-1) as unknown as Parameters<typeof import("@/widgets/full-detail").buildFullDetailGroups>;
    expect(Object.fromEntries(options!.heldCounts!)).toEqual({ "domain:pay": 2, "capability:refund": 1, "element:ledger": 0 });
  });

  it("open=false gives a null model and zero graph traversals", () => {
    const { result } = render(false);
    expect(result.current).toBeNull();
    expect(groupsSpy).toHaveBeenCalledTimes(0);
    expect(questions()).toEqual([null]);
    expect(codeLocationsSpy).toHaveBeenCalledTimes(0);
  });

  it("open=true assembles the model from the same input with one traversal each", () => {
    const { result } = render(true);
    expect(result.current).not.toBeNull();
    expect(result.current?.node.id).toBe("capability:alpha");
    expect(groupsSpy).toHaveBeenCalledTimes(1);
    expect(questions()).toEqual(["outward en capability:alpha"]);
    expect(codeLocationsSpy).toHaveBeenCalledTimes(1);
  });

  it("rerendering the same selection adds no traversal (memo contract)", () => {
    const { result, rerender } = render(true);
    rerender();
    rerender();
    expect(result.current).not.toBeNull();
    expect(groupsSpy).toHaveBeenCalledTimes(1);
    expect(questions()).toEqual(["outward en capability:alpha"]);
    expect(codeLocationsSpy).toHaveBeenCalledTimes(1);
  });

  it("updates reader state without rebuilding unchanged graph facts", () => {
    const initial: UseFullDetailModelArgs = {
      open: true, nodeFocus, selectedOntologyNode: selected, insight, conceptIndex: null, changedSlugs,
      nodeBody: null, nodeEditTarget: null, vaultScope: "local:shop", documentLost: false, documentGone: false, bodyWritable: false, onSaveExplanation,
      datasheet: null,
    };
    const { result, rerender } = renderHook(useFullDetailModel, { initialProps: initial });
    const save = vi.fn();
    rerender({
      ...initial,
      nodeBody: { slug: "capability-alpha", raw: "Updated body", body: "Updated body" },
      nodeEditTarget: { vaultSlug: "capability-alpha" },
      vaultScope: "local:shop",
      documentLost: false, documentGone: false,
      bodyWritable: true,
      onSaveExplanation: save,
    });
    expect(result.current?.bodyMarkdown).toBe("Updated body");
    expect(result.current?.explanationEdit?.onSave).toBe(save);
    expect(groupsSpy).toHaveBeenCalledTimes(1);
    expect(questions()).toEqual(["outward en capability:alpha"]);
    expect(codeLocationsSpy).toHaveBeenCalledTimes(1);

    rerender({ ...initial, changedSlugs: new Set([selected.id]) });
    expect(result.current?.node.fresh).toBe(true);
    expect(groupsSpy).toHaveBeenCalledTimes(2);
    expect(questions()).toEqual(["outward en capability:alpha"]);
    expect(codeLocationsSpy).toHaveBeenCalledTimes(1);

    const nextNodes = [...nodes, node("element:new")];
    rerender({ ...initial, insight: { nodes: nextNodes, edges } });
    expect(questions()).toEqual(["outward en capability:alpha"]);
    expect(codeLocationsSpy).toHaveBeenCalledTimes(2);

    rerender({ ...initial, open: false });
    expect(result.current).toBeNull();
    expect(reachAsked).toHaveBeenLastCalledWith(null);
    expect(codeLocationsSpy).toHaveBeenCalledTimes(2);
  });
});

describe("useFullDetailModel: a domain's partners", () => {
  const domain = node("domain:meaning", { kind: "domain" });
  const domainUsage = {
    usedBy: [{ domainId: "domain:agent", label: "Agent", links: 2 }],
    needs: [{ domainId: "domain:code", label: "Code", links: 1 }],
  };
  const render = (datasheetNodeId: string) =>
    renderHook(() =>
      useFullDetailModel({
        open: true, nodeFocus, selectedOntologyNode: domain, insight: { nodes: [domain], edges: [] },
        conceptIndex: null,
        changedSlugs, nodeBody: null, nodeEditTarget: null, vaultScope: "local:shop", documentLost: false, documentGone: false, bodyWritable: false, onSaveExplanation,
        datasheet: { nodeId: datasheetNodeId, domainUsage } as unknown as UseFullDetailModelArgs["datasheet"],
      }),
    ).result.current;

  it("are the compact panel's, read once", () => {
    expect(render(domain.id)?.groups.domainLevel).toEqual({
      usedBy: [{ id: "domain:agent", title: "Agent", links: 2 }],
      needs: [{ id: "domain:code", title: "Code", links: 1 }],
    });
  });

  it("are not borrowed from another node's panel", () => {
    expect(render("domain:other")?.groups.domainLevel).toBeNull();
  });

  it("do not rebuild the groups when the panel rebuilds with the same partners", () => {
    groupsSpy.mockClear();
    const insight = { nodes: [domain], edges: [] };
    const args = (datasheet: object): UseFullDetailModelArgs => ({
      open: true, nodeFocus, selectedOntologyNode: domain, insight,
      conceptIndex: null,
      changedSlugs, nodeBody: null, nodeEditTarget: null, vaultScope: "local:shop", documentLost: false, documentGone: false, bodyWritable: false, onSaveExplanation,
      datasheet: datasheet as UseFullDetailModelArgs["datasheet"],
    });
    const { rerender } = renderHook((props: UseFullDetailModelArgs) => useFullDetailModel(props), {
      initialProps: args({ nodeId: domain.id, domainUsage }),
    });
    rerender(args({ nodeId: domain.id, domainUsage, lastEditSubject: null }));
    expect(groupsSpy).toHaveBeenCalledTimes(1);
  });
});
