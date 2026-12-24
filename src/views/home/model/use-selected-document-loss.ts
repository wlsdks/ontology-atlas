import type { useTopologyPreferences } from "./use-topology-preferences";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { resolveNodeDocument } from "@/entities/knowledge-graph";
import { isEditorHolding, movedDocument, subscribeEditorHolds, type VaultDoc } from "@/entities/docs-vault";
import { hasUnsavedText, subscribeUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import type { useToast } from "@/shared/ui";
import { documentNotice } from "@/shared/ui/toast/document-notice";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

interface Shown {
  slug: string;
  folder: string | null;
  node: KnowledgeGraphNode;
  doc: VaultDoc | undefined;
  /** What stood in the folder when this document was opened. */
  beside: readonly VaultDoc[];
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
   * What the folder holds, read with the concepts. A document still in it that no longer reads as a
   * concept, its top block unclosed for one, has not left the folder.
   */
  documents: readonly VaultDoc[];
  /** The concept whose own page is open: it stays, and says itself that the file is gone. */
  openPage: string | null;
  /** Selects the concept whose document stands at this slug; false when there is none. */
  follow: (slug: string) => boolean;
  openDocument: (slug: string) => void;
  toast: ReturnType<typeof useToast>;
  t: ReturnType<typeof useTopologyPreferences>["t"];
}

/** What `next` stood beside: as `before` has it while the same document stays open, else `documents`. */
const besideOf = (before: Shown | null, folder: string | null, doc: VaultDoc | undefined, documents: readonly VaultDoc[]) =>
  before && before.folder === folder && before.doc?.slug === doc?.slug ? before.beside : documents;

const documentOf = (node: KnowledgeGraphNode | null) => (node ? resolveNodeDocument(node).ownSlug : null);

/**
 * The open concept's document leaving the folder, or no longer reading as a concept, while it is
 * open. A document renamed or moved outside is followed to its new file. A person who did not remove one
 * is told which of the two, and what they were typing in its panel stays: the concept is kept on screen
 * until that text is let go of, and its own page until it is closed.
 */
export function useSelectedDocumentLoss({ selectedSlug, found, folder, draftScope, ready, documents, openPage, follow, openDocument, toast, t }: Options) {
  const [shown, setShown] = useState<Shown | null>(null);
  // Words a draft keeps are not asked about, yet with the file gone nothing would lead back to them.
  const shownDocument = documentOf(shown?.node ?? null);
  const heldInEditor = useSyncExternalStore(
    subscribeEditorHolds,
    () => shownDocument !== null && isEditorHolding(draftScope, shownDocument),
    () => false,
  );
  const docAt = useCallback((slug: string | null) => documents.find((doc) => doc.slug === slug), [documents]);
  /** The document the app is taking away itself: its page does not call it gone on the way out. */
  const [removing, setRemoving] = useState<string | null>(null);
  const typing = useSyncExternalStore(subscribeUnsavedText, hasUnsavedText, () => false) || heldInEditor;
  const sameConcept = shown !== null && shown.slug === selectedSlug && shown.folder === folder;
  const lost = sameConcept && ready && documentOf(found) === null;
  const moved = useMemo(() => (lost && shown.doc ? movedDocument(shown.doc, documents, shown.beside) : null), [documents, lost, shown]);
  const pageKept = lost && shown.node.id === openPage && !moved && removing !== shownDocument && docAt(shownDocument) === undefined;
  if (removing !== null && !sameConcept) setRemoving(null);
  // Adjusted during render, so no frame draws a panel without the text it held.
  if (found && selectedSlug && documentOf(found) !== null) {
    if (!sameConcept || shown.node !== found) {
      const doc = docAt(documentOf(found));
      setShown({ slug: selectedSlug, folder, node: found, doc, beside: besideOf(shown, folder, doc, documents) });
    }
  } else if (shown && (!sameConcept || (lost && !typing && !pageKept))) setShown(null);

  const own = useRef<Set<string>>(new Set());
  /** The app is about to remove this document itself; answers how to take that back if it cannot. */
  const expectRemoval = useCallback((slug: string) => {
    own.current.add(slug);
    setRemoving(slug);
    return () => {
      own.current.delete(slug);
      setRemoving(null);
    };
  }, []);
  const last = useRef<Shown | null>(null);
  useEffect(() => {
    if (found && selectedSlug && documentOf(found) !== null) {
      const doc = docAt(documentOf(found));
      last.current = { slug: selectedSlug, folder, node: found, doc, beside: besideOf(last.current, folder, doc, documents) };
      return;
    }
    const before = last.current;
    if (!before) return;
    if (before.slug !== selectedSlug || before.folder !== folder) {
      last.current = null;
      return;
    }
    if (!ready) return;
    const document = documentOf(before.node) ?? "";
    if (own.current.delete(document)) {
      last.current = null;
      return;
    }
    const at = before.doc && movedDocument(before.doc, documents, before.beside);
    // The words being typed keep their panel; it follows once they are saved or let go of.
    if (at && typing) return;
    last.current = null;
    if (at && follow(at.slug)) return;
    const about = { offer: documentNotice(document) };
    const name = before.node.display ?? before.node.title;
    if (docAt(document)) {
      toast.show(t(typing ? "documentUnreadableWhileTyping" : "documentUnreadable", { name }), "warning", {
        label: t("nodeDatasheet.actionDocument"),
        onClick: () => openDocument(document),
      }, about);
      return;
    }
    if (before.node.id === openPage && !typing) return;
    toast.show(t(typing ? "documentGoneWhileTyping" : "documentGone", { name }), "warning", undefined, about);
  }, [found, selectedSlug, folder, ready, documents, docAt, openPage, follow, openDocument, typing, toast, t]);

  // The panel's words are saved into the file under its new name; the body editor's draft is kept by the old one.
  const typedInto = lost && typing && moved && !heldInEditor ? moved.slug : null;
  const keptNode = useMemo(() => {
    if (!shown || !lost || !(typing || pageKept)) return null;
    return typedInto === null ? shown.node : { ...shown.node, evidenceIds: [typedInto, ...shown.node.evidenceIds.slice(1)] };
  }, [lost, pageKept, shown, typedInto, typing]);
  return {
    keptNode,
    documentLost: keptNode !== null && typedInto === null,
    /** Nothing is being typed, so the page shows what the file last said and that it is gone. */
    documentGone: keptNode !== null && !typing,
    expectRemoval,
  };
}
