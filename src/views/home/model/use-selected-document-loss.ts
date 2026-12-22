import type { useTopologyPreferences } from "./use-topology-preferences";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { resolveNodeDocument } from "@/entities/knowledge-graph";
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
  /** The folder is read, so a concept missing from it is gone rather than still to come. */
  ready: boolean;
  toast: ReturnType<typeof useToast>;
  t: ReturnType<typeof useTopologyPreferences>["t"];
}

const documentOf = (node: KnowledgeGraphNode | null) => (node ? resolveNodeDocument(node).ownSlug : null);

/**
 * The open concept's document leaving the folder while it is open. A person who did not remove it
 * is told so, and what they were typing in its panel stays: the concept is kept on screen until that
 * text is let go of.
 */
export function useSelectedDocumentLoss({ selectedSlug, found, folder, ready, toast, t }: Options) {
  const typing = useSyncExternalStore(subscribeUnsavedText, hasUnsavedText, () => false);
  const [shown, setShown] = useState<Shown | null>(null);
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
    if (own.current.delete(documentOf(before.node) ?? "")) return;
    const name = before.node.display ?? before.node.title;
    toast.show(t(typing ? "documentGoneWhileTyping" : "documentGone", { name }), "warning");
  }, [found, selectedSlug, folder, ready, typing, toast, t]);

  const kept = lost && typing;
  return { keptNode: kept ? shown.node : null, documentLost: kept, expectRemoval };
}
