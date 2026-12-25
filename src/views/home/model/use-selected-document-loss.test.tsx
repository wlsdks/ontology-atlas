import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { documentDraftScope, holdEditorText, type VaultDoc } from "@/entities/docs-vault";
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

const file = (slug: string, uid: string) => ({ slug, title: "Refund", mtime: 5, frontmatter: { uid } }) as unknown as VaultDoc;
const OWN = file("capabilities/refund", "u1");
const BEFORE = [OWN];
const ABOUT = { offer: "document:capabilities/refund" };
const RENAMED = file("capabilities/give-back", "u1");

/** The concept open on the map, or on its own page (`openPage`); `after` is what the folder holds once `found` is not. */
function open(after: readonly string[] | readonly VaultDoc[] = [], openPage: string | null = null, before = BEFORE) {
  const show = vi.fn();
  const openDocument = vi.fn();
  const follow = vi.fn(() => true);
  const left = after.map((doc) => (typeof doc === "string" ? file(doc, "u1") : doc));
  const t = ((key: string, values?: { name: string }) => `${key}:${values?.name}`) as never;
  const view = renderHook(
    ({ found, typing }: { found: KnowledgeGraphNode | null; typing: boolean }) => {
      useUnsavedText(typing);
      return useSelectedDocumentLoss({ selectedSlug: "capability:refund", found, folder: "local:shop#1", draftScope: SCOPE, ready: true, documents: found === REFUND ? before : left, openPage, follow, openDocument, toast: { show } as never, t });
    },
    { initialProps: { found: REFUND as KnowledgeGraphNode | null, typing: false } },
  );
  return { view, show, openDocument, follow };
}

describe("useSelectedDocumentLoss", () => {
  it("says the open concept's document is gone when something else removed it", () => {
    const { view, show } = open();
    view.rerender({ found: null, typing: false });
    expect(show.mock.calls).toEqual([["documentGone:Refund", "warning", undefined, ABOUT]]);
    expect(view.result.current.keptNode).toBeNull();
  });

  it("says it is gone when only a copy that stood beside it is left, and does not go there", () => {
    const copy = file("capabilities/payment", "u1");
    const { view, show, follow } = open([copy], null, [OWN, copy]);
    view.rerender({ found: null, typing: false });
    expect(follow).not.toHaveBeenCalled();
    expect(show.mock.calls).toEqual([["documentGone:Refund", "warning", undefined, ABOUT]]);
  });

  it("keeps the concept on screen while its panel holds unsaved text, and lets it go after", () => {
    const { view, show } = open();
    view.rerender({ found: REFUND, typing: true });
    view.rerender({ found: null, typing: true });
    expect(show.mock.calls).toEqual([["documentGoneWhileTyping:Refund", "warning", undefined, ABOUT]]);
    expect(view.result.current).toMatchObject({ keptNode: REFUND, documentLost: true });
    view.rerender({ found: null, typing: false });
    expect(view.result.current).toMatchObject({ keptNode: null, documentLost: false });
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("keeps the concept while an open editor holds words a draft already keeps", () => {
    const { view, show } = open();
    const release = holdEditorText(SCOPE, "capabilities/refund");
    view.rerender({ found: null, typing: false });
    expect(show.mock.calls).toEqual([["documentGoneWhileTyping:Refund", "warning", undefined, ABOUT]]);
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

  it("follows a document renamed outside instead of calling it gone", () => {
    const { view, show, follow } = open([RENAMED]);
    view.rerender({ found: null, typing: false });
    expect(follow.mock.calls).toEqual([["capabilities/give-back"]]);
    expect(show).not.toHaveBeenCalled();
  });

  it("saves words typed in the panel into the renamed file, and follows it once they are let go of", () => {
    const { view, show, follow } = open([RENAMED]);
    view.rerender({ found: REFUND, typing: true });
    view.rerender({ found: null, typing: true });
    expect(view.result.current).toMatchObject({ keptNode: { id: REFUND.id, evidenceIds: ["capabilities/give-back"] }, documentLost: false });
    expect(follow).not.toHaveBeenCalled();
    view.rerender({ found: null, typing: false });
    expect(follow).toHaveBeenCalledWith("capabilities/give-back");
    expect(show).not.toHaveBeenCalled();
  });

  it("keeps the concept's own page on what the file last said when it is deleted, and says it nowhere else", () => {
    const { view, show } = open([], REFUND.id);
    view.rerender({ found: { ...REFUND, title: "refund", evidenceIds: ["capabilities/pay"], hasOwnDocument: false }, typing: false });
    expect(view.result.current).toMatchObject({ keptNode: REFUND, documentLost: true, documentGone: true });
    expect(show).not.toHaveBeenCalled();
  });

  it("keeps the page of a document deleted outside after this app deleted it and undid that", () => {
    const { view } = open([], REFUND.id);
    act(() => void view.result.current.expectRemoval("capabilities/refund"));
    view.rerender({ found: null, typing: false });
    expect(view.result.current.keptNode).toBeNull();
    view.rerender({ found: REFUND, typing: false });
    view.rerender({ found: null, typing: false });
    expect(view.result.current).toMatchObject({ keptNode: REFUND, documentGone: true });
  });
});
