import { leftWithoutAParent } from "../../lib/authoring/left-without-a-parent";
import type { useTopologyPreferences } from "../use-topology-preferences";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { domainAround, edgeAuthoredByFromNode, holderByConcept, type KnowledgeGraphNode, type MeaningEditRelation, meaningEditRelationForEdgeType, parseOntologyMeaningEditParam, resolveNodeDocument } from "@/entities/knowledge-graph";
import { freshHeartbeat, useAgentServer, VaultConflictError } from "@/entities/vault-session";
import type { TalkTurnActivity } from "@/features/agent-talk";
import { trackHandEdit, useManualWriteUndo, type ChosenConcept } from "@/features/manual-write-undo";
import { type MeaningEditorPreview, type MeaningEditorRelationRow, type MeaningEditorWrite } from "@/features/ontology-meaning-editor";
import { readNoteText } from "@/shared/lib/vault-folder/native-vault/tauri-note-texts";
import { editDescription } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";
import { editorSlug, type RelationRequest } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { nameOrder } from "@/shared/lib/locale-text/text-order";
import { useToast } from "@/shared/ui";
import { documentNotice } from "@/shared/ui/toast/document-notice";
import { type TalkOntologyRelationPreview } from "@/widgets/agent-talk-panel";
import { type IndexAddConcept } from "@/widgets/topology-index-panel";
import { useCallback, useEffect, useMemo, useState } from "react";
import { resolveAgentFocusNodeId, resolveOntologyRelationPreview } from "../../lib/agent/resolve-agent-focus-node";
import { resolveNodeVaultRef, resolveTopologyNodeEditTarget, resolveUnreadableDocument, resolveUnwrittenNodeSlug, type TopologyNodeEditTarget } from "../../lib/authoring/topology-node-edit";
import { type CreateNodeInput, type CreatePlace } from "../../ui/create/CreateNodeForm";
import { type CreateSelection, firstKindToMake, newNodeRequestOf } from "./create-defaults";
import { selectTopologyNodeRouteState } from "../route-state/url-state";
import { useAgentConnectModel } from "../agent/use-agent-connect-model";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";
import { useTopologyEdgeInteractions } from "./use-topology-edge-interactions";

/** A concept's document as the edit read it. */
interface ConceptEdit {
  target: { vaultSlug: string; mtime?: number };
  node: { display?: string; title: string };
  raw: string;
}

const nameOf = (node: ConceptEdit["node"]) => node.display ?? node.title;

interface Options {
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  selectedSlug: string | null;
  meaningEditorIntent: boolean;
  meaningEditParam: string | null;
  toast: ReturnType<typeof useToast>;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "tMeaningEditor" | "t" | "relationVocabulary" | "relationRegister" | "activeLocale">;
  topologyVaultReadModel: Pick<
    ReturnType<typeof useTopologyVaultReadModel>,
    | "selectedOntologyNode"
    | "vault"
    | "ontologyInsight"
    | "setNeedsVaultReason"
    | "recentChanges"
    | "docFreshnessIndex"
    | "updatedAgoNowMs"
    | "vaultIdentity"
    | "documentLost"
    | "expectRemoval"
    | "expectMade"
    | "placeRoot"
  >;
}
export function useTopologyAuthoring({ setRouteState, selectedSlug, meaningEditorIntent, meaningEditParam, toast, topologyVaultReadModel, topologyPreferences }: Options) {
  const { selectedOntologyNode, vault, ontologyInsight, setNeedsVaultReason, recentChanges, docFreshnessIndex, updatedAgoNowMs, vaultIdentity, documentLost, expectRemoval, expectMade, placeRoot } = topologyVaultReadModel;
  const { tMeaningEditor, t, relationVocabulary, relationRegister, activeLocale } = topologyPreferences;
  const chooseAgain = useCallback(({ slug, nodeId = slug }: ChosenConcept) => {
    expectMade(nodeId);
    setRouteState((current) => ({ ...current, selectedSlug: nodeId }));
  }, [expectMade, setRouteState]);
  const { runManualWrite, undoLastManualWrite } = useManualWriteUndo({ vault, folder: vaultIdentity, expectRemoval, chooseAgain, toast, t });

  const heldEditTarget = useMemo(
    () =>
      selectedOntologyNode
        ? resolveTopologyNodeEditTarget(selectedOntologyNode, vault.manifest?.docs ?? [])
        : null,
    [selectedOntologyNode, vault.manifest],
  );
  // A document that left while its text was being changed keeps its editor, whose save says so.
  const [lastEditTarget, setLastEditTarget] = useState(heldEditTarget);
  if (heldEditTarget && heldEditTarget !== lastEditTarget) setLastEditTarget(heldEditTarget);
  const nodeEditTarget = heldEditTarget ?? (documentLost ? lastEditTarget : null);
  const [meaningEditorState, setMeaningEditorState] = useState<{
    sourceId: string;
    initialRelation: MeaningEditRelation;
    initialTargetId: string | null;
    initialWhy: string;
  } | null>(null);
  const heldMeaningEditorState = useHeldValue(
    meaningEditorState,
    meaningEditorState
      ? `${meaningEditorState.sourceId}:${meaningEditorState.initialRelation}:${meaningEditorState.initialTargetId ?? "new"}`
      : null,
  );
  const [meaningPreview, setMeaningPreview] = useState<MeaningEditorPreview | null>(null);
  const [talkRelationPreview, setTalkRelationPreview] =
    useState<TalkOntologyRelationPreview | null>(null);
  const [talkTurnActivityFrame, setTalkTurnActivityFrame] = useState<{
    activity: TalkTurnActivity;
    at: number;
    startedAt: number;
  } | null>(null);
  // The read-only example offers no editor: an edit there says why and leads to a folder.
  const meaningEditorSource = useMemo(() => {
    if (vault.example || !selectedOntologyNode || !nodeEditTarget) return null;
    return {
      id: selectedOntologyNode.id,
      slug: nodeEditTarget.vaultSlug.replace(/^ontology\//, ""),
      title: selectedOntologyNode.display ?? selectedOntologyNode.title,
      kind: selectedOntologyNode.kind,
      frontmatter: nodeEditTarget.frontmatter,
    };
  }, [nodeEditTarget, selectedOntologyNode, vault.example]);
  const meaningEditorCandidates = useMemo(() => {
    const nodes = ontologyInsight?.nodes ?? [];
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const holders = holderByConcept(ontologyInsight?.edges ?? []);
    const domainTitleOf = (id: string): string | null => {
      const holder = holders.get(id);
      const domain = holder === undefined ? null : domainAround(holder, holders, (at) => byId.get(at)?.kind);
      const node = domain === null ? undefined : byId.get(domain);
      return node ? (node.display ?? node.title) : null;
    };
    return nodes
      .filter((node) => ["project", "domain", "capability", "element"].includes(node.kind))
      .map((node) => ({
        id: node.id,
        slug: resolveNodeVaultRef(node),
        title: node.display ?? node.title,
        kind: node.kind,
        names: [node.title, ...Object.values(node.displayLocales ?? {})],
        domainTitle: node.kind === "capability" || node.kind === "element" ? domainTitleOf(node.id) : null,
      }))
      .sort((a, b) => nameOrder(activeLocale)(a.title, b.title));
  }, [activeLocale, ontologyInsight]);
  const meaningEditorRelations = useMemo<MeaningEditorRelationRow[]>(() => {
    if (!meaningEditorSource || !ontologyInsight) return [];
    const byId = new Map(ontologyInsight.nodes.map((node) => [node.id, node]));
    const rows: MeaningEditorRelationRow[] = [];
    for (const edge of ontologyInsight.edges) {
      const relation = meaningEditRelationForEdgeType(edge.type);
      if (!relation) continue;
      const outgoing = edge.from === meaningEditorSource.id;
      if (!outgoing && edge.to !== meaningEditorSource.id) continue;
      const declarer = byId.get(edge.from);
      if (!declarer || !edgeAuthoredByFromNode(edge.evidenceIds[0], resolveNodeDocument(declarer).ownSlug)) continue;
      const other = byId.get(outgoing ? edge.to : edge.from);
      if (!other) continue;
      rows.push({
        relation,
        direction: outgoing ? "out" : "in",
        otherId: other.id,
        otherTitle: other.display ?? other.title,
        why: edge.label?.trim() || null,
      });
    }
    return rows;
  }, [meaningEditorSource, ontologyInsight]);
  const openMeaningEditor = useCallback(
    ({
      sourceId,
      relation = "dependsOn",
      targetId = null,
    }: {
      sourceId: string;
      relation?: MeaningEditRelation;
      targetId?: string | null;
    }) => {
      // A choice of another concept is a step Back takes; the editor on it is not, so no Back reopens it.
      setRouteState((current) => selectTopologyNodeRouteState(current, sourceId));
      setRouteState((current) => ({
        ...current,
        createNodeIntent: false,
        meaningEditorIntent: true,
        meaningEditParam: targetId ? `${relation}:${targetId}` : null,
      }), { replace: true });
    },
    [setRouteState],
  );
  const closeMeaningEditor = useCallback(() => {
    setMeaningEditorState(null);
    setMeaningPreview(null);
    setRouteState((current) => ({
      ...current,
      meaningEditorIntent: false,
      meaningEditParam: null,
    }), { replace: true });
  }, [setRouteState, setMeaningEditorState, setMeaningPreview]);
  /*
   * The editor follows the address's edit intent. What the address asks for is read while rendering,
   * and the editor's state is adjusted in the same render when that ask changes (React's "adjusting
   * state when a prop changes"), so no frame draws the editor the address no longer asks for.
   */
  const requestedEditor = useMemo(() => {
    if (!meaningEditorIntent || !meaningEditorSource) return null;
    const parsed = parseOntologyMeaningEditParam(meaningEditParam);
    const initialWhy = parsed
      ? ontologyInsight?.edges.find(
        (edge) =>
          edge.from === meaningEditorSource.id &&
          edge.to === parsed.targetId &&
          meaningEditRelationForEdgeType(edge.type) === parsed.relation,
      )?.label?.trim() ?? ""
      : "";
    return {
      sourceId: meaningEditorSource.id,
      initialRelation: parsed?.relation ?? ("dependsOn" as const),
      initialTargetId: parsed?.targetId ?? null,
      initialWhy,
    };
  }, [meaningEditParam, meaningEditorIntent, meaningEditorSource, ontologyInsight]);
  // A URL edit intent on the sample has no document to write: say why, offer the folder, and drop the
  // intent from the address so it does not repeat.
  const editNeedsVault =
    meaningEditorIntent &&
    !meaningEditorSource &&
    selectedOntologyNode !== null &&
    selectedOntologyNode !== undefined &&
    vault.status !== "loaded" &&
    vault.status !== "loading" &&
    vault.status !== "permission-needed";
  const editorAsk = !meaningEditorIntent
    ? "none"
    : requestedEditor
      ? JSON.stringify(requestedEditor)
      : editNeedsVault
        ? "needs-vault"
        : "waiting";
  const [answeredEditorAsk, setAnsweredEditorAsk] = useState<string | null>(null);
  if (answeredEditorAsk !== editorAsk) {
    setAnsweredEditorAsk(editorAsk);
    if (editorAsk === "none") setMeaningEditorState(null);
    else if (editorAsk === "needs-vault") {
      setNeedsVaultReason("editNeedsVault");
      setMeaningEditorState(null);
      setMeaningPreview(null);
    } else if (requestedEditor) {
      setMeaningEditorState((current) =>
        current &&
          current.sourceId === requestedEditor.sourceId &&
          current.initialRelation === requestedEditor.initialRelation &&
          current.initialTargetId === requestedEditor.initialTargetId &&
          current.initialWhy === requestedEditor.initialWhy
          ? current
          : requestedEditor,
      );
    }
  }
  // The address is the router's: writing the intent out of it is the one step an effect takes.
  useEffect(() => {
    if (!editNeedsVault) return;
    setRouteState((current) => ({ ...current, meaningEditorIntent: false, meaningEditParam: null }), { replace: true });
  }, [editNeedsVault, setRouteState]);
  // A relation another concept wrote about this one is changed in that concept's document.
  const applyMeaningEditor = useCallback(
    async (relation: RelationRequest, what: MeaningEditorWrite, targetTitle: string, declaredBy: string | null): Promise<boolean> => {
      const other = declaredBy ? ontologyInsight?.nodes.find((node) => node.id === declaredBy) : undefined;
      const document = declaredBy ? (other ? resolveTopologyNodeEditTarget(other, vault.manifest?.docs ?? []) : null) : nodeEditTarget;
      const source = other ? (other.display ?? other.title) : meaningEditorSource?.title;
      if (!document || !source) throw new Error("missing edit target");
      try {
        const wrote = await runManualWrite({
          slug: document.vaultSlug,
          name: source,
          write: () => vault.updateFrontmatter(document.vaultSlug, {}, { expectedMtime: document.mtime, relation }),
          message: tMeaningEditor(`written.${what}`, { source, target: targetTitle }),
        });
        if (!wrote) return false;
        setMeaningPreview(null);
        setRouteState((current) => ({ ...current, meaningEditParam: null }));
        return true;
      } catch (error) {
        toast.show(tMeaningEditor("saveError"), "error", undefined, { offer: documentNotice(document.vaultSlug) });
        throw error;
      }
    },
    [meaningEditorSource, nodeEditTarget, ontologyInsight, runManualWrite, setRouteState, tMeaningEditor, toast, vault],
  );
  // The fresh heartbeat's declared target, drawn on the map. Fresh only (`freshHeartbeat`),
  // since a stale focus misleads; no slug, match or fresh heartbeat draws nothing.
  const agentActivityStatus = vault.agentActivityStatus;
  const heartbeat = freshHeartbeat(agentActivityStatus);
  const agentFocusNodeId = useMemo(() => {
    // A running agent turn wins, and its `null` target is honoured: the previous sidecar target is
    // not real now.
    if (talkTurnActivityFrame) {
      return resolveAgentFocusNodeId(
        talkTurnActivityFrame.activity.ontologySlug,
        ontologyInsight?.nodes,
      );
    }
    return heartbeat ? resolveAgentFocusNodeId(heartbeat.concept, ontologyInsight?.nodes) : null;
  }, [talkTurnActivityFrame, heartbeat, ontologyInsight]);
  const resolvedTalkRelationPreview = useMemo(
    () => resolveOntologyRelationPreview(talkRelationPreview, ontologyInsight?.nodes),
    [talkRelationPreview, ontologyInsight],
  );
  // A pending permission decision outranks the manual editor's preview; the canvas draws one
  // relation at a time.
  const mapRelationPreview = resolvedTalkRelationPreview ?? meaningPreview;
  // Fires only when the fresh `agentFocusNodeId` is also inside the recent-changes lens, reusing
  // both signals.
  const agentAttributedRecentNodeId = useMemo(
    () => (agentFocusNodeId && recentChanges.recentNodeIds.has(agentFocusNodeId) ? agentFocusNodeId : null),
    [agentFocusNodeId, recentChanges],
  );
  // The card stands where the person left it open, on the same concept, until this run ends; the
  // address never holds it, so no Back reopens one that was closed.
  const cardMemory = placeRoot && `${placeRoot}:create-card-open-on`;
  const [createNodeOpen, setCreateNodeOpen] = useState(() => cardMemory !== null && readArrivalMemory<string | null>(cardMemory) === (selectedSlug ?? ""));
  useEffect(() => {
    if (cardMemory !== null) writeArrivalMemory(cardMemory, createNodeOpen ? selectedSlug ?? "" : null);
  }, [cardMemory, createNodeOpen, selectedSlug]);
  const closeCreateNode = useCallback(() => {
    setCreateNodeOpen(false);
    setRouteState((current) => ({
      ...current,
      createNodeIntent: false,
    }), { replace: true });
  }, [setRouteState, setCreateNodeOpen]);
  const canCreateNode = vault.manifest !== null && !vault.example;
  const {
    selectedEdge, setSelectedEdge, edgePanelModel, edgePanelOpen, heldEdgePanelModel,
    setHoverEdge, handleHoverEdge, hoverEdgeCardModel, handleHoverCluster, clusterHoverCardModel,
  } = useTopologyEdgeInteractions({
    insight: ontologyInsight, selectedNode: Boolean(selectedOntologyNode), createNodeOpen,
    docFreshnessIndex, updatedAgoNowMs, t, relationVocabulary, relationRegister,
    manifest: vault.manifest,
  });
  const agentServer = useAgentServer();
  // Only asks whether an agent is attached now (`docs/DECISIONS.md`, entry 90).
  const agentConnect = useAgentConnectModel({ agentActivityStatus });
  // The AI connection sheet never opens by itself after a folder opens: a modal over the first map
  // makes the first interaction "close". Connection intent comes only from a click.
  const failureSentence = useFailureSentence();
  const createNode = useCallback(
    async (
      input: CreateNodeInput,
      { keepOpen = false, container = null }: { keepOpen?: boolean; container?: (TopologyNodeEditTarget & { name: string }) | null } = {},
    ): Promise<boolean> => {
      const node = newNodeRequestOf(input);
      let built: { slug: string };
      try {
        built = { slug: await editorSlug(node.title, node.kind) };
      } catch (error) {
        toast.show(failureSentence(error, t("createNode.toastError")).sentence, "error");
        return false;
      }
      if (vault.fileHandles.has(built.slug)) {
        toast.show(t("createNode.toastExists"), "error");
        return false;
      }
      try {
        let linked = true;
        await runManualWrite({
          slug: built.slug,
          name: input.title,
          write: async () => {
            const made = await vault.createNodeDoc(node);
            built = made;
            return made.text;
          },
          // Only the container's own list says it holds the new concept. A container that refuses the
          // line (changed since it was read) keeps the concept, and the notice says so.
          also: container ? {
            slug: container.vaultSlug,
            write: () => vault.updateFrontmatter(container.vaultSlug, {}, {
              expectedMtime: container.mtime,
              relation: { to: { relation: "contains", target: built.slug, targetKind: input.kind } },
            }).catch((): false => {
              linked = false;
              return false;
            }),
          } : undefined,
          message: () => t(linked ? "createNode.toastCreated" : "createNode.toastUnlinked", { name: input.title.trim(), place: container?.name ?? "" }),
        });
      } catch (caughtError) {
        const exists = caughtError instanceof Error && caughtError.message.includes("already exists");
        toast.show(exists ? t("createNode.toastExists") : failureSentence(caughtError, t("createNode.toastError")).sentence, "error");
        return false;
      }
      if (!keepOpen) {
        // The graph names a project by its document's `slug:` and any other kind by its file.
        const name = input.kind === "project" ? built.slug : built.slug.slice(built.slug.lastIndexOf("/") + 1);
        expectMade(`${input.kind}:${name}`);
        setCreateNodeOpen(false);
        setRouteState((current) => ({
          ...current,
          createNodeIntent: false,
          selectedSlug: `${input.kind}:${name}`,
        }));
      }
      return true;
    },
    [expectMade, failureSentence, runManualWrite, setRouteState, t, toast, vault],
  );
  const documents = vault.manifest?.docs;
  /** The document whose own list says it holds a concept made inside it. */
  const containerOf = useCallback(
    (node: KnowledgeGraphNode) => {
      const target = resolveTopologyNodeEditTarget(node, documents ?? []);
      return target && { ...target, name: node.display ?? node.title };
    },
    [documents],
  );
  const domainOf = useCallback(
    (node: KnowledgeGraphNode) => {
      const domain = resolveTopologyNodeEditTarget(node, documents ?? [])?.frontmatter.domain;
      return typeof domain === "string" && domain ? domain : undefined;
    },
    [documents],
  );
  // `value` is the document's address (`domains/agent-access`), the spelling agent-written `domain:`
  // uses; Rust's new-node writer keeps the folder. A capability holds an element through its own
  // list, so one without a document is no place.
  const createNodePlaces = useMemo<(CreatePlace & { node: KnowledgeGraphNode })[]>(
    () =>
      (ontologyInsight?.nodes ?? [])
        .filter((node) => node.kind === "domain" || (node.kind === "capability" && containerOf(node) !== null))
        .map((node) => ({
          value: resolveNodeVaultRef(node),
          label: node.display ?? node.title,
          kind: node.kind as CreatePlace["kind"],
          domain: node.kind === "capability" ? domainOf(node) : undefined,
          node,
        }))
        .sort((a, b) => nameOrder(activeLocale)(a.label, b.label)),
    [activeLocale, containerOf, domainOf, ontologyInsight],
  );
  // A domain made in the form beside a selected project goes into it, as one from the project's own
  // row does; an element made in a capability names the capability's domain as its own.
  const createNodeFromForm = useCallback(
    (input: CreateNodeInput, options?: { keepOpen?: boolean }) => {
      const place = createNodePlaces.find((entry) => entry.value === input.domain);
      if (input.kind === "element" && place?.kind === "capability") {
        return createNode({ ...input, domain: place.domain }, { ...options, container: containerOf(place.node) });
      }
      const project = input.kind === "domain" && selectedOntologyNode?.kind === "project" ? selectedOntologyNode : null;
      return createNode(input, { ...options, container: project && containerOf(project) });
    },
    [containerOf, createNode, createNodePlaces, selectedOntologyNode],
  );
  const addConceptInGroup = useCallback<IndexAddConcept>(
    (group, kind, title) => {
      const inCapability = group.kind === "capability";
      return createNode(
        {
          title,
          kind,
          domain: kind === "domain" ? undefined : inCapability ? domainOf(group) : resolveNodeVaultRef(group),
          localeLabels: { [activeLocale]: title },
        },
        // A concept names its domain itself; a project's domains and a capability's elements are the holder's list.
        { keepOpen: true, container: kind === "domain" || inCapability ? containerOf(group) : null },
      );
    },
    [activeLocale, containerOf, createNode, domainOf],
  );
  const createSelection = useMemo<CreateSelection | null>(() => {
    if (!selectedOntologyNode) return null;
    const domain = nodeEditTarget?.frontmatter.domain;
    return {
      kind: selectedOntologyNode.kind,
      ref: resolveNodeVaultRef(selectedOntologyNode),
      documented: nodeEditTarget !== null,
      domainRef: typeof domain === "string" ? domain : null,
    };
  }, [nodeEditTarget, selectedOntologyNode]);
  const toMakeFirst = useMemo(() => firstKindToMake(ontologyInsight?.nodes ?? []), [ontologyInsight]);
  // Seeded from the whole raw file, since the manifest excerpt is truncated and editing it would
  // drop text;
  // the editor stays hidden until the read finishes.
  const [readBody, setNodeBody] = useState<{ slug: string; raw: string; body: string } | null>(null);
  const nodeFile =
    nodeEditTarget && vault.manifest !== null ? vault.fileHandles.get(nodeEditTarget.vaultSlug) : undefined;
  // Only the body of the file the target names now counts: none without a target or a file.
  const nodeBody = (nodeFile || documentLost) && readBody?.slug === nodeEditTarget?.vaultSlug ? readBody : null;
  useEffect(() => {
    let cancelled = false;
    const target = nodeEditTarget;
    const fh =
      target && vault.manifest !== null ? vault.fileHandles.get(target.vaultSlug) : null;
    if (!target || !fh) return;
    fh.getFile()
      .then((f) => f.text())
      .then(async (raw) => ({ raw, note: await readNoteText(raw) }))
      .then(({ raw, note }) => {
        if (!cancelled) {
          setNodeBody({ slug: target.vaultSlug, raw, body: note.body.trim() });
        }
      })
      .catch(() => {
        if (!cancelled) setNodeBody(null);
      });
    return () => {
      cancelled = true;
    };
  }, [nodeEditTarget, vault.manifest, vault.fileHandles]);
  const whyNotSaved = useCallback(
    (error: unknown) => error instanceof VaultConflictError ? t("explanationEdit.conflict") : failureSentence(error, t("explanationEdit.error")).sentence,
    [failureSentence, t],
  );
  /** Says why the document at `slug` was not saved, naming its file. The caller rethrows, so the editor keeps the text. */
  const showNotSaved = useCallback(
    (error: unknown, slug: string) => toast.show(whyNotSaved(error), "error", undefined, { offer: documentNotice(slug), description: `${slug}.md` }),
    [toast, whyNotSaved],
  );
  /** Nothing is left to write to, or only a file that no longer reads as a concept: the editor stays open with the text, as after any refused save. */
  const refuseLostDocument = useCallback((): never => {
    toast.show(t(heldEditTarget ? "documentUnreadableSave" : "documentGoneSave"), "error", undefined, { offer: documentNotice(nodeEditTarget?.vaultSlug ?? "") });
    throw new Error("document-gone");
  }, [heldEditTarget, nodeEditTarget, t, toast]);
  const saveNodeExplanation = useCallback(
    async (next: string) => {
      if (!nodeEditTarget || !selectedOntologyNode) return;
      if (documentLost) refuseLostDocument();
      if (nodeBody?.slug !== nodeEditTarget.vaultSlug) {
        // Thrown so the editor stays open: closing it would drop the text as if it were saved.
        const unread = new Error("document-unread");
        showNotSaved(unread, nodeEditTarget.vaultSlug);
        throw unread;
      }
      const slug = nodeEditTarget.vaultSlug;
      const name = nameOf(selectedOntologyNode);
      try {
        const body = next.trim();
        await runManualWrite({
          slug,
          name,
          write: () => vault.saveDocBody(slug, body ? `${body}\n` : "", { expectedText: nodeBody.raw }),
          message: t("explanationEdit.saved", { name }),
        });
      } catch (error) {
        // A conflict says the file changed elsewhere and what the next save does, unlike a broken
        // disk.
        // Rethrown so `NodeExplanationEdit` stays open with the person's draft.
        showNotSaved(error, slug);
        throw error;
      }
    },
    [documentLost, nodeEditTarget, nodeBody, refuseLostDocument, runManualWrite, selectedOntologyNode, showNotSaved, vault, t],
  );
  const readEditTarget = useCallback(async () => {
    if (!nodeEditTarget || !selectedOntologyNode) return null;
    if (documentLost) refuseLostDocument();
    const slug = nodeEditTarget.vaultSlug;
    try {
      const handle = vault.fileHandles.get(slug);
      const raw = handle ? await (await handle.getFile()).text() : nodeBody?.slug === slug ? nodeBody.raw : null;
      if (raw === null) throw new Error("document-unread");
      return { target: nodeEditTarget, node: selectedOntologyNode, raw };
    } catch (error) {
      showNotSaved(error, slug);
      throw error;
    }
  }, [documentLost, nodeBody, nodeEditTarget, refuseLostDocument, selectedOntologyNode, showNotSaved, vault.fileHandles]);
  // The person saw the manifest's version (`target.mtime`); `raw` is what `content` was made from.
  const saveInPlace = useCallback(
    async (edit: ConceptEdit, content: string, message: string) => {
      const slug = edit.target.vaultSlug;
      const expected = { expectedMtime: edit.target.mtime, expectedText: edit.raw };
      try {
        await runManualWrite({
          slug,
          name: nameOf(edit.node),
          write: () => vault.saveDoc(slug, content, expected),
          message,
        });
      } catch (error) {
        showNotSaved(error, slug);
        throw error;
      }
    },
    [runManualWrite, showNotSaved, vault],
  );
  // A key edit Rust writes; the person saw the manifest's version (`target.mtime`).
  const saveKeysInPlace = useCallback(
    async (
      edit: Pick<ConceptEdit, "target" | "node">,
      updates: Record<string, string | null>,
      alongside: { heading?: { previous: string; next: string } },
      message: string,
    ) => {
      const slug = edit.target.vaultSlug;
      try {
        await runManualWrite({
          slug,
          name: nameOf(edit.node),
          write: () => vault.updateFrontmatter(slug, updates, { expectedMtime: edit.target.mtime, ...alongside }),
          message,
        });
      } catch (error) {
        showNotSaved(error, slug);
        throw error;
      }
    },
    [runManualWrite, showNotSaved, vault],
  );
  /** The `path:` of the chosen concept; `null` takes it out. Throws once the person was told why. */
  const saveCodePath = useCallback(
    async (path: string | null, message: string) => {
      if (documentLost) refuseLostDocument();
      if (!nodeEditTarget || !selectedOntologyNode) return;
      await saveKeysInPlace({ target: nodeEditTarget, node: selectedOntologyNode }, { path }, {}, message);
    },
    [documentLost, nodeEditTarget, refuseLostDocument, saveKeysInPlace, selectedOntologyNode],
  );
  const renameConcept = useCallback(
    async (next: string) => {
      const name = next.trim();
      const edit = await readEditTarget();
      if (!edit || !name) return;
      const { frontmatter } = await readNoteText(edit.raw);
      const localeKey = `display_${activeLocale}`;
      const key = typeof frontmatter[localeKey] === "string" && frontmatter[localeKey] !== "" ? localeKey : "title";
      const previous = String(frontmatter[key] ?? "");
      if (previous === name) return;
      const updates = { [key]: name, ...(key !== "title" && frontmatter.title === previous ? { title: name } : {}) };
      await saveKeysInPlace(edit, updates, { heading: { previous, next: name } }, t("conceptEdit.renamed", { from: previous, to: name }));
    },
    [activeLocale, readEditTarget, saveKeysInPlace, t],
  );
  // A concept other documents name but nobody has written: its first description makes its document.
  // Its document may be there and only not read as a concept: making one would meet that file.
  const unreadableDocument = useMemo(
    () => (selectedOntologyNode ? resolveUnreadableDocument(selectedOntologyNode, documents ?? []) : null),
    [documents, selectedOntologyNode],
  );
  const unwrittenSlug = selectedOntologyNode && !unreadableDocument ? resolveUnwrittenNodeSlug(selectedOntologyNode) : null;
  const writeFirstDescription = useCallback(
    async (slug: string, node: { kind: CreateNodeInput["kind"]; title: string }, description: string) => {
      try {
        await runManualWrite({
          slug,
          name: node.title,
          write: async () => (await vault.createNodeDoc({
            ...newNodeRequestOf({ kind: node.kind, title: node.title, description }),
            slug: slug.slice(slug.indexOf("/") + 1),
          })).text,
          message: t("conceptEdit.documentMade", { name: node.title }),
        });
      } catch (error) {
        toast.show(failureSentence(error, t("createNode.toastError")).sentence, "error");
        throw error;
      }
    },
    [failureSentence, runManualWrite, t, toast, vault],
  );
  const saveConceptDescription = useCallback(
    async (next: string) => {
      if (unwrittenSlug && selectedOntologyNode) {
        if (!next.trim()) return;
        const { kind, title, display } = selectedOntologyNode;
        await writeFirstDescription(unwrittenSlug, { kind: kind as CreateNodeInput["kind"], title: display ?? title }, next);
        return;
      }
      const edit = await readEditTarget();
      if (!edit) return;
      const content = await editDescription(edit.raw, next);
      if (content === edit.raw) return;
      await saveInPlace(edit, content, t("conceptEdit.described", { name: nameOf(edit.node) }));
    },
    [readEditTarget, saveInPlace, selectedOntologyNode, t, unwrittenSlug, writeFirstDescription],
  );
  const deleteReferrers = useMemo(() => {
    const slug = nodeEditTarget?.vaultSlug;
    if (!slug || !vault.manifest) return [];
    const docs = vault.manifest.docs;
    return (vault.manifest.backlinkSources?.[slug] ?? []).map((fromSlug) => {
      const doc = docs.find((d) => d.slug === fromSlug);
      const localized = doc?.frontmatter?.[`display_${activeLocale}`];
      return { slug: fromSlug, title: typeof localized === "string" && localized ? localized : doc?.title ?? fromSlug };
    });
  }, [activeLocale, nodeEditTarget, vault.manifest]);
  /** The concepts only this document lists: they stay on the map, in nothing, once it is gone. */
  const deleteLeft = useMemo(() => {
    if (!selectedOntologyNode || !ontologyInsight) return [];
    const inside = leftWithoutAParent(selectedOntologyNode.id, ontologyInsight.edges);
    const naming = new Set(deleteReferrers.map((referrer) => referrer.slug));
    return ontologyInsight.nodes
      .filter((node) => inside.has(node.id) && node.hasOwnDocument !== false && !naming.has(resolveNodeVaultRef(node)))
      .map((node) => ({ slug: resolveNodeVaultRef(node), title: nameOf(node) }));
  }, [deleteReferrers, ontologyInsight, selectedOntologyNode]);
  const deleteConcept = useCallback(async () => {
    if (!nodeEditTarget || !selectedOntologyNode) return;
    const slug = nodeEditTarget.vaultSlug;
    const removalFailed = expectRemoval(slug);
    try {
      await runManualWrite({
        slug,
        name: nameOf(selectedOntologyNode),
        write: () => vault.deleteDoc(slug, { expectedMtime: nodeEditTarget.mtime }).then(() => null),
        chosen: { slug, nodeId: selectedOntologyNode.id },
        message: t("conceptEdit.deleted", { name: nameOf(selectedOntologyNode) }),
      });
      setRouteState((current) => ({ ...current, selectedSlug: null }));
    } catch (error) {
      removalFailed();
      toast.show(t(error instanceof VaultConflictError ? "conceptEdit.deleteConflict" : "conceptEdit.deleteFailed"), "error", undefined, { offer: documentNotice(slug) });
      throw error;
    }
  }, [expectRemoval, nodeEditTarget, runManualWrite, selectedOntologyNode, setRouteState, t, toast, vault]);
  // Tracked from the press on: reading the document first is part of the edit, and an Undo pressed then waits for it.
  const handEdits = useMemo(() => {
    const tracked = <A extends unknown[], R>(edit: (...args: A) => Promise<R>) => (...args: A) => trackHandEdit(edit(...args));
    return {
      saveNodeExplanation: tracked(saveNodeExplanation), applyMeaningEditor: tracked(applyMeaningEditor),
      createNode: tracked(createNodeFromForm), addConceptInGroup: tracked(addConceptInGroup),
      renameConcept: tracked(renameConcept), saveConceptDescription: tracked(saveConceptDescription), saveCodePath: tracked(saveCodePath), deleteConcept: tracked(deleteConcept),
    };
  }, [addConceptInGroup, applyMeaningEditor, createNodeFromForm, deleteConcept, renameConcept, saveCodePath, saveConceptDescription, saveNodeExplanation]);
  return {
    ...handEdits,
    canCreateNode, createNodeOpen, setCreateNodeOpen, nodeEditTarget, agentActivityStatus,
    agentFocusNodeId, agentServer, talkTurnActivityFrame, setTalkTurnActivityFrame, nodeBody,
    meaningEditorState, meaningEditorSource, edgePanelOpen, setHoverEdge,
    setMeaningEditorState, setSelectedEdge, closeCreateNode, selectedEdge,
    createNodePlaces, createSelection, firstKindToMake: toMakeFirst,
    runManualWrite, undoLastManualWrite, conceptUnwritten: unwrittenSlug !== null, unreadableDocument, deleteReferrers, deleteLeft,
    agentAttributedRecentNodeId, agentConnect, handleHoverEdge, mapRelationPreview,
    handleHoverCluster, openMeaningEditor, heldMeaningEditorState, meaningEditorCandidates, setMeaningPreview,
    closeMeaningEditor, meaningEditorRelations, hoverEdgeCardModel, clusterHoverCardModel, heldEdgePanelModel,
    edgePanelModel, setTalkRelationPreview
  } as const;
}
