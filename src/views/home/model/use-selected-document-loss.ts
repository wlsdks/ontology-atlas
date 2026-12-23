import type { useTopologyPreferences } from "./use-topology-preferences";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { resolveNodeDocument } from "@/entities/knowledge-graph";
import { isEditorHolding, subscribeEditorHolds } from "@/entities/docs-vault";
import { hasUnsavedText, subscribeUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import type { useToast } from "@/shared/ui";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface Shown {
  slug: string;
  folder: string | null;
  node: KnowledgeGraphNode;
}

interface Options {
  selectedSlug: string | null;
  found: KnowledgeGraphNode | null;
  folder: string | null;
  /** Whose unsaved words the concept's editor keeps: `useDocumentDraftScope()`. */
  draftScope: string;
  /** The folder is read, so a concept missing from it is gone rather than still to come. */
  ready: boolean;
  /**
   * Whether the folder still holds a file at this slug: a document that no longer reads as a concept,
   * its top block unclosed for one, has not left the folder.
   */
  fileThere: (slug: string) => boolean;
  openDocument: (slug: string) => void;
  toast: ReturnType<typeof useToast>;
  t: ReturnType<typeof useTopologyPreferences>["t"];
}

const documentOf = (node: KnowledgeGraphNode | null) => (node ? resolveNodeDocument(node).ownSlug : null);

/**
 * The open concept's document leaving the folder, or no longer reading as a concept, while it is
 * open. A person who did not remove it is told which of the two, and what they were typing in its panel stays: the concept is kept on screen until that
 * text is let go of.
 */
export function useSelectedDocumentLoss({ selectedSlug, found, folder, draftScope, ready, fileThere, openDocument, toast, t }: Options) {
  const [shown, setShown] = useState<Shown | null>(null);
  // Words a draft keeps are not asked about, yet with the file gone nothing would lead back to them.
  const shownDocument = documentOf(shown?.node ?? null);
  const heldInEditor = useSyncExternalStore(
    subscribeEditorHolds,
    () => shownDocument !== null && isEditorHolding(draftScope, shownDocument),
    () => false,
  );
  const typing = useSyncExternalStore(subscribeUnsavedText, hasUnsavedText, () => false) || heldInEditor;
  const sameConcept = shown !== null && shown.slug === selectedSlug && shown.folder === folder;
  const lost = sameConcept && ready && documentOf(found) === null;
  // Adjusted during render, so no frame draws a panel without the text it held.
  if (found && selectedSlug && documentOf(found) !== null) {
    if (!sameConcept || shown.node !== found) setShown({ slug: selectedSlug, folder, node: found });
  } else if (shown && (!sameConcept || (lost && !typing))) setShown(null);

  const own = useRef<Set<string>>(new Set());
  /** The app is about to remove this document itself; answers how to take that back if it cannot. */
  const expectRemoval = useCallback((slug: string) => {
    own.current.add(slug);
    return () => void own.current.delete(slug);
  }, []);
  const last = useRef<Shown | null>(null);
  useEffect(() => {
    if (found && selectedSlug && documentOf(found) !== null) {
      last.current = { slug: selectedSlug, folder, node: found };
      return;
    }
    const before = last.current;
    if (!before) return;
    if (before.slug !== selectedSlug || before.folder !== folder) {
      last.current = null;
      return;
    }
    if (!ready) return;
    last.current = null;
    const document = documentOf(before.node) ?? "";
    if (own.current.delete(document)) return;
    const name = before.node.display ?? before.node.title;
    if (fileThere(document)) {
      toast.show(t(typing ? "documentUnreadableWhileTyping" : "documentUnreadable", { name }), "warning", {
        label: t("nodeDatasheet.actionDocument"),
        onClick: () => openDocument(document),
      });
      return;
    }
    toast.show(t(typing ? "documentGoneWhileTyping" : "documentGone", { name }), "warning");
  }, [found, selectedSlug, folder, ready, fileThere, openDocument, typing, toast, t]);

  const kept = lost && typing;
  return { keptNode: kept ? shown.node : null, documentLost: kept, expectRemoval };
}
