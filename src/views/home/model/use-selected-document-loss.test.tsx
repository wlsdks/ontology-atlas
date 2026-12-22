import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useUnsavedText } from "@/shared/lib/navigation/unsaved-text";

import { useSelectedDocumentLoss } from "./use-selected-document-loss";

const REFUND = {
  id: "capability:refund",
  kind: "capability",
  title: "Refund",
  evidenceIds: ["capabilities/refund"],
} as unknown as KnowledgeGraphNode;

function open() {
  const show = vi.fn();
  const t = ((key: string, values?: { name: string }) => `${key}:${values?.name}`) as never;
  const view = renderHook(
    ({ found, typing }: { found: KnowledgeGraphNode | null; typing: boolean }) => {
      useUnsavedText(typing);
      return useSelectedDocumentLoss({ selectedSlug: "capability:refund", found, folder: "a", ready: true, toast: { show } as never, t });
    },
    { initialProps: { found: REFUND as KnowledgeGraphNode | null, typing: false } },
  );
  return { view, show };
}

describe("useSelectedDocumentLoss", () => {
  it("says the open concept's document is gone when something else removed it", () => {
    const { view, show } = open();
    view.rerender({ found: null, typing: false });
    expect(show.mock.calls).toEqual([["documentGone:Refund", "warning"]]);
    expect(view.result.current.keptNode).toBeNull();
  });

  it("keeps the concept on screen while its panel holds unsaved text, and lets it go after", () => {
    const { view, show } = open();
    view.rerender({ found: REFUND, typing: true });
    view.rerender({ found: null, typing: true });
    expect(show.mock.calls).toEqual([["documentGoneWhileTyping:Refund", "warning"]]);
    expect(view.result.current).toMatchObject({ keptNode: REFUND, documentLost: true });
    view.rerender({ found: null, typing: false });
    expect(view.result.current).toMatchObject({ keptNode: null, documentLost: false });
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("says nothing about a document this app removed", () => {
    const { view, show } = open();
    view.result.current.expectRemoval("capabilities/refund");
    view.rerender({ found: null, typing: false });
    expect(show).not.toHaveBeenCalled();
  });
});
