import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { documentDraftScope, holdEditorText } from "@/entities/docs-vault";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useUnsavedText } from "@/shared/lib/navigation/unsaved-text";

import { useSelectedDocumentLoss } from "./use-selected-document-loss";

/** The folder's own identity on this screen is a session's; its drafts are kept by its path. */
const SCOPE = documentDraftScope("/Users/me/shop");
const REFUND = {
  id: "capability:refund",
  kind: "capability",
  title: "Refund",
  evidenceIds: ["capabilities/refund"],
} as unknown as KnowledgeGraphNode;

function open(files: readonly string[] = []) {
  const show = vi.fn();
  const openDocument = vi.fn();
  const fileThere = (slug: string) => files.includes(slug);
  const t = ((key: string, values?: { name: string }) => `${key}:${values?.name}`) as never;
  const view = renderHook(
    ({ found, typing }: { found: KnowledgeGraphNode | null; typing: boolean }) => {
      useUnsavedText(typing);
      return useSelectedDocumentLoss({ selectedSlug: "capability:refund", found, folder: "local:shop#1", draftScope: SCOPE, ready: true, fileThere, openDocument, toast: { show } as never, t });
    },
    { initialProps: { found: REFUND as KnowledgeGraphNode | null, typing: false } },
  );
  return { view, show, openDocument };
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

  it("keeps the concept while an open editor holds words a draft already keeps", () => {
    const { view, show } = open();
    const release = holdEditorText(SCOPE, "capabilities/refund");
    view.rerender({ found: null, typing: false });
    expect(show.mock.calls).toEqual([["documentGoneWhileTyping:Refund", "warning"]]);
    expect(view.result.current).toMatchObject({ keptNode: REFUND, documentLost: true });
    act(release);
    expect(view.result.current).toMatchObject({ keptNode: null, documentLost: false });
  });

  it("says the file is there and opens it when it only stopped reading as a concept", () => {
    const { view, show, openDocument } = open(["capabilities/refund"]);
    view.rerender({ found: null, typing: false });
    expect(show).toHaveBeenCalledTimes(1);
    const [message, tone, action] = show.mock.calls[0]!;
    expect([message, tone]).toEqual(["documentUnreadable:Refund", "warning"]);
    action.onClick();
    expect(openDocument).toHaveBeenCalledWith("capabilities/refund");
  });

  it("says so too when other documents still name the concept, and while its panel holds text", () => {
    const { view, show } = open(["capabilities/refund"]);
    view.rerender({ found: REFUND, typing: true });
    view.rerender({ found: { ...REFUND, evidenceIds: ["capabilities/pay"], hasOwnDocument: false }, typing: true });
    expect(show.mock.calls[0]![0]).toBe("documentUnreadableWhileTyping:Refund");
    expect(view.result.current).toMatchObject({ keptNode: REFUND, documentLost: true });
  });

  it("says nothing about a document this app removed", () => {
    const { view, show } = open();
    view.result.current.expectRemoval("capabilities/refund");
    view.rerender({ found: null, typing: false });
    expect(show).not.toHaveBeenCalled();
  });
});
