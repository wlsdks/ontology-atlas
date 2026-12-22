import type { useTopologyPreferences } from "../use-topology-preferences";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { domainAround, edgeAuthoredByFromNode, holderByConcept, type MeaningEditRelation, meaningEditRelationForEdgeType, parseOntologyMeaningEditParam, resolveNodeDocument } from "@/entities/knowledge-graph";
import { useAgentServer, VaultConflictError } from "@/entities/vault-session";
import type { AcpTurnActivity } from "@/features/acp-session";
import { type MeaningEditorPreview, type MeaningEditorRelationRow, type MeaningEditorWrite } from "@/features/ontology-meaning-editor";
import { readNoteText } from "@/shared/lib/vault-folder/native-vault/tauri-note-texts";
import { editDescription } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";
import { editorSlug, type RelationRequest } from "@/shared/lib/vault-folder/native-vault/tauri-vault-edit";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { nameOrder } from "@/shared/lib/locale-text/text-order";
import { useToast } from "@/shared/ui";
import { type AcpOntologyRelationPreview } from "@/widgets/acp-chat-panel";
import { type IndexAddConcept } from "@/widgets/topology-index-panel";
import { useCallback, useEffect, useMemo, useState } from "react";
import { resolveAgentFocusNodeId, resolveOntologyRelationPreview } from "../../lib/agent/resolve-agent-focus-node";
import { resolveNodeVaultRef, resolveTopologyNodeEditTarget, resolveUnwrittenNodeSlug, type TopologyNodeEditTarget } from "../../lib/authoring/topology-node-edit";
import { type CreateNodeInput } from "../../ui/create/CreateNodeForm";
import { type CreateSelection, newNodeRequestOf } from "./create-defaults";
import { useManualWriteUndo } from "./use-manual-write-undo";
import { selectTopologyNodeRouteState } from "../route-state/url-state";
import { useAgentConnectModel } from "../agent/use-agent-connect-model";
import { useTopologyEdgeInteractions } from "./use-topology-edge-interactions";

interface Options {
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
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
  >;
}
export function useTopologyAuthoring({ setRouteState, meaningEditorIntent, meaningEditParam, toast, topologyVaultReadModel, topologyPreferences }: Options) {
  const { selectedOntologyNode, vault, ontologyInsight, setNeedsVaultReason, recentChanges, docFreshnessIndex, updatedAgoNowMs, vaultIdentity } = topologyVaultReadModel;
  const { tMeaningEditor, t, relationVocabulary, relationRegister, activeLocale } = topologyPreferences;
  const { runManualWrite, undoLastManualWrite } = useManualWriteUndo({ vault, folder: vaultIdentity, toast, t });

  const nodeEditTarget = useMemo(
    () =>
      selectedOntologyNode
        ? resolveTopologyNodeEditTarget(selectedOntologyNode, vault.manifest?.docs ?? [])
        : null,
    [selectedOntologyNode, vault.manifest],
  );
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
  const [acpRelationPreview, setAcpRelationPreview] =
    useState<AcpOntologyRelationPreview | null>(null);
  const [acpTurnActivityFrame, setAcpTurnActivityFrame] = useState<{
    activity: AcpTurnActivity;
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
      setRouteState((current) => ({
        ...selectTopologyNodeRouteState(current, sourceId),
        createNodeIntent: false,
        meaningEditorIntent: true,
        meaningEditParam: targetId ? `${relation}:${targetId}` : null,
      }));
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
    }));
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
    setRouteState((current) => ({ ...current, meaningEditorIntent: false, meaningEditParam: null }));
  }, [editNeedsVault, setRouteState]);
  const applyMeaningEditor = useCallback(
    async (relation: RelationRequest, what: MeaningEditorWrite, targetTitle: string): Promise<boolean> => {
      if (!nodeEditTarget || !meaningEditorSource) throw new Error("missing edit target");
      try {
        const wrote = await runManualWrite({
          slug: nodeEditTarget.vaultSlug,
          write: () => vault.updateFrontmatter(nodeEditTarget.vaultSlug, {}, { expectedMtime: nodeEditTarget.mtime, relation }),
          message: tMeaningEditor(`written.${what}`, { source: meaningEditorSource.title, target: targetTitle }),
        });
        if (!wrote) return false;
        setMeaningPreview(null);
        setRouteState((current) => ({ ...current, meaningEditParam: null }));
        return true;
      } catch (error) {
        toast.show(tMeaningEditor("saveError"), "error");
        throw error;
      }
    },
    [meaningEditorSource, nodeEditTarget, runManualWrite, setRouteState, tMeaningEditor, toast, vault],
  );
  const removeIncomingRelation = useCallback(
    async (row: MeaningEditorRelationRow) => {
      const other = ontologyInsight?.nodes.find((node) => node.id === row.otherId);
      const target = other ? resolveTopologyNodeEditTarget(other, vault.manifest?.docs ?? []) : null;
      if (!target || !meaningEditorSource || !selectedOntologyNode) throw new Error("missing edit target");
      const relation: RelationRequest = {
        from: { relation: row.relation, target: resolveNodeVaultRef(selectedOntologyNode), targetKind: selectedOntologyNode.kind },
      };
      try {
        await runManualWrite({
          slug: target.vaultSlug,
          write: () => vault.updateFrontmatter(target.vaultSlug, {}, { expectedMtime: target.mtime, relation }),
          message: tMeaningEditor("written.removed", { source: row.otherTitle, target: meaningEditorSource.title }),
        });
      } catch (error) {
        toast.show(tMeaningEditor("saveError"), "error");
        throw error;
      }
    },
    [meaningEditorSource, ontologyInsight, runManualWrite, selectedOntologyNode, tMeaningEditor, toast, vault],
  );
  // The fresh heartbeat's declared target, drawn on the map. Fresh only (`hasFreshHeartbeat`),
  // since a stale focus misleads; no slug, match or fresh heartbeat draws nothing.
  const agentActivityStatus = vault.agentActivityStatus;
  const hasFreshAgentHeartbeat = Boolean(
    agentActivityStatus?.heartbeat && agentActivityStatus.valid && !agentActivityStatus.stale,
  );
  const agentFocusNodeId = useMemo(() => {
    // A running ACP turn wins, and its `null` target is honoured: the previous sidecar target is
    // not real now.
    if (acpTurnActivityFrame) {
      return resolveAgentFocusNodeId(
        acpTurnActivityFrame.activity.ontologySlug,
        ontologyInsight?.nodes,
      );
    }
    return hasFreshAgentHeartbeat
      ? resolveAgentFocusNodeId(
        agentActivityStatus?.heartbeat?.focus.ontologySlug ?? null,
        ontologyInsight?.nodes,
      )
      : null;
  }, [acpTurnActivityFrame, hasFreshAgentHeartbeat, agentActivityStatus, ontologyInsight]);
  const resolvedAcpRelationPreview = useMemo(
    () => resolveOntologyRelationPreview(acpRelationPreview, ontologyInsight?.nodes),
    [acpRelationPreview, ontologyInsight],
  );
  // A pending permission decision outranks the manual editor's preview; the canvas draws one
  // relation at a time.
  const mapRelationPreview = resolvedAcpRelationPreview ?? meaningPreview;
  // Fires only when the fresh `agentFocusNodeId` is also inside the recent-changes lens, reusing
  // both signals.
  const agentAttributedRecentNodeId = useMemo(
    () => (agentFocusNodeId && recentChanges.recentNodeIds.has(agentFocusNodeId) ? agentFocusNodeId : null),
    [agentFocusNodeId, recentChanges],
  );
  const [createNodeOpen, setCreateNodeOpen] = useState(false);
  const closeCreateNode = useCallback(() => {
    setCreateNodeOpen(false);
    setRouteState((current) => ({
      ...current,
      createNodeIntent: false,
    }));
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
  const createNode = useCallback(
    async (
      input: CreateNodeInput,
      { keepOpen = false, container = null }: { keepOpen?: boolean; container?: TopologyNodeEditTarget | null } = {},
    ): Promise<boolean> => {
      const node = newNodeRequestOf(input);
      let built: { slug: string };
      try {
        built = { slug: await editorSlug(node.title, node.kind) };
      } catch {
        toast.show(t("createNode.toastError"), "error");
        return false;
      }
      if (vault.fileHandles.has(built.slug)) {
        toast.show(t("createNode.toastExists"), "error");
        return false;
      }
      try {
        let written: string | null = null;
        let linked = true;
        await runManualWrite({
          slug: built.slug,
          write: async () => {
            const made = await vault.createNodeDoc(node);
            written = made.text;
            if (!container) return;
            // Only the container's own list says it holds the new concept. A container that refuses the
            // line (no `uid:` yet, or changed since it was read) keeps the concept, and the notice says so.
            try {
              await vault.updateFrontmatter(container.vaultSlug, {}, {
                expectedMtime: container.mtime,
                relation: { to: { relation: "contains", target: made.slug, targetKind: input.kind } },
              });
            } catch {
              linked = false;
            }
          },
          written: () => written,
          alsoSlug: container?.vaultSlug,
          message: () => t(linked ? "createNode.toastCreated" : "createNode.toastUnlinked", { name: input.title.trim() }),
        });
      } catch (caughtError) {
        const exists = caughtError instanceof Error && caughtError.message.includes("already exists");
        toast.show(exists ? t("createNode.toastExists") : t("createNode.toastError"), "error");
        return false;
      }
      if (!keepOpen) {
        const tail = built.slug.slice(built.slug.lastIndexOf("/") + 1);
        setCreateNodeOpen(false);
        setRouteState((current) => ({
          ...current,
          createNodeIntent: false,
          selectedSlug: `${input.kind}:${tail}`,
        }));
      }
      return true;
    },
    [runManualWrite, setRouteState, t, toast, vault],
  );
  // A domain made in the form beside a selected project goes into it, as one from the project's own row does.
  const createNodeFromForm = useCallback(
    (input: CreateNodeInput, options?: { keepOpen?: boolean }) =>
      createNode(input, { ...options, container: input.kind === "domain" && selectedOntologyNode?.kind === "project" ? nodeEditTarget : null }),
    [createNode, nodeEditTarget, selectedOntologyNode],
  );
  const addConceptInGroup = useCallback<IndexAddConcept>(
    (group, kind, title) =>
      createNode(
        {
          title,
          kind,
          domain: kind === "domain" ? undefined : resolveNodeVaultRef(group),
          localeLabels: { [activeLocale]: title },
        },
        // A capability or element names its domain; only the project's own list says it holds a domain.
        { keepOpen: true, container: kind === "domain" ? resolveTopologyNodeEditTarget(group, vault.manifest?.docs ?? []) : null },
      ),
    [activeLocale, createNode, vault.manifest],
  );
  const createSelection = useMemo<CreateSelection | null>(() => {
    if (!selectedOntologyNode) return null;
    const domain = nodeEditTarget?.frontmatter.domain;
    return {
      kind: selectedOntologyNode.kind,
      ref: resolveNodeVaultRef(selectedOntologyNode),
      domainRef: typeof domain === "string" ? domain : null,
    };
  }, [nodeEditTarget, selectedOntologyNode]);
  // `value` is the domain document's address (`domains/agent-access`), the spelling
  // agent-written `domain:` uses; Rust's new-node writer keeps the folder.
  const createNodeDomainOptions = useMemo(
    () =>
      (ontologyInsight?.nodes ?? [])
        .filter((node) => node.kind === "domain")
        .map((node) => ({
          value: resolveNodeVaultRef(node),
          label: node.display ?? node.title,
        }))
        .sort((a, b) => nameOrder(activeLocale)(a.label, b.label)),
    [activeLocale, ontologyInsight],
  );
  // Seeded from the whole raw file, since the manifest excerpt is truncated and editing it would
  // drop text;
  // the editor stays hidden until the read finishes.
  const [readBody, setNodeBody] = useState<{ slug: string; raw: string; body: string } | null>(null);
  const nodeFile =
    nodeEditTarget && vault.manifest !== null ? vault.fileHandles.get(nodeEditTarget.vaultSlug) : undefined;
  // Only the body of the file the target names now counts: none without a target or a file.
  const nodeBody = nodeFile && readBody?.slug === nodeEditTarget?.vaultSlug ? readBody : null;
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
  const saveNodeExplanation = useCallback(
    async (next: string) => {
      if (!nodeEditTarget || !nodeBody || nodeBody.slug !== nodeEditTarget.vaultSlug) return;
      try {
        const body = next.trim();
        await vault.saveDocBody(nodeEditTarget.vaultSlug, body ? `${body}\n` : "", { expectedText: nodeBody.raw });
        toast.show(t("explanationEdit.saved"), "success");
      } catch (error) {
        // A conflict says the file changed elsewhere and what the next save does, unlike a broken
        // disk.
        // Rethrown so `NodeExplanationEdit` stays open with the person's draft.
        toast.show(
          t(error instanceof VaultConflictError ? "explanationEdit.conflict" : "explanationEdit.error"),
          "error",
        );
        throw error;
      }
    },
    [nodeEditTarget, nodeBody, vault, toast, t],
  );
  const readEditTarget = useCallback(async () => {
    if (!nodeEditTarget || !selectedOntologyNode) return null;
    const handle = vault.fileHandles.get(nodeEditTarget.vaultSlug);
    const raw = handle ? await (await handle.getFile()).text() : nodeBody?.slug === nodeEditTarget.vaultSlug ? nodeBody.raw : null;
    return raw === null ? null : { target: nodeEditTarget, node: selectedOntologyNode, raw };
  }, [nodeBody, nodeEditTarget, selectedOntologyNode, vault.fileHandles]);
  // The person saw the manifest's version (`target.mtime`); `raw` is what `content` was made from.
  const saveInPlace = useCallback(
    async (edit: { target: { vaultSlug: string; mtime?: number }; raw: string }, content: string, message: string) => {
      const slug = edit.target.vaultSlug;
      const expected = { expectedMtime: edit.target.mtime, expectedText: edit.raw };
      try {
        await runManualWrite({ slug, write: () => vault.saveDoc(slug, content, expected), written: content, message });
      } catch (error) {
        toast.show(t(error instanceof VaultConflictError ? "explanationEdit.conflict" : "explanationEdit.error"), "error");
        throw error;
      }
    },
    [runManualWrite, t, toast, vault],
  );
  // A key edit Rust writes; the person saw the manifest's version (`target.mtime`).
  const saveKeysInPlace = useCallback(
    async (
      edit: { target: { vaultSlug: string; mtime?: number } },
      updates: Record<string, string | null>,
      alongside: { heading?: { previous: string; next: string } },
      message: string,
    ) => {
      const slug = edit.target.vaultSlug;
      try {
        await runManualWrite({
          slug,
          write: () => vault.updateFrontmatter(slug, updates, { expectedMtime: edit.target.mtime, ...alongside }),
          message,
        });
      } catch (error) {
        toast.show(t(error instanceof VaultConflictError ? "explanationEdit.conflict" : "explanationEdit.error"), "error");
        throw error;
      }
    },
    [runManualWrite, t, toast, vault],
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
  const unwrittenSlug = selectedOntologyNode ? resolveUnwrittenNodeSlug(selectedOntologyNode) : null;
  const writeFirstDescription = useCallback(
    async (slug: string, node: { kind: CreateNodeInput["kind"]; title: string }, description: string) => {
      try {
        let written: string | null = null;
        await runManualWrite({
          slug,
          write: async () => {
            const made = await vault.createNodeDoc({
              ...newNodeRequestOf({ kind: node.kind, title: node.title, description }),
              slug: slug.slice(slug.indexOf("/") + 1),
            });
            written = made.text;
          },
          written: () => written,
          message: t("conceptEdit.documentMade", { name: node.title }),
        });
      } catch (error) {
        toast.show(t("createNode.toastError"), "error");
        throw error;
      }
    },
    [runManualWrite, t, toast, vault],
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
      await saveInPlace(edit, content, t("conceptEdit.described", { name: edit.node.display ?? edit.node.title }));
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
  const deleteConcept = useCallback(async () => {
    if (!nodeEditTarget || !selectedOntologyNode) return;
    const slug = nodeEditTarget.vaultSlug;
    try {
      await runManualWrite({
        slug,
        write: () => vault.deleteDoc(slug, { expectedMtime: nodeEditTarget.mtime }),
        written: null,
        message: t("conceptEdit.deleted", { name: selectedOntologyNode.display ?? selectedOntologyNode.title }),
      });
      setRouteState((current) => ({ ...current, selectedSlug: null }));
    } catch (error) {
      toast.show(t(error instanceof VaultConflictError ? "conceptEdit.deleteConflict" : "conceptEdit.deleteFailed"), "error");
      throw error;
    }
  }, [nodeEditTarget, runManualWrite, selectedOntologyNode, setRouteState, t, toast, vault]);
  return {
    canCreateNode, createNodeOpen, setCreateNodeOpen, nodeEditTarget, agentActivityStatus,
    agentFocusNodeId, agentServer, acpTurnActivityFrame, setAcpTurnActivityFrame, nodeBody,
    saveNodeExplanation, meaningEditorState, meaningEditorSource, edgePanelOpen, setHoverEdge,
    setMeaningEditorState, setSelectedEdge, closeCreateNode, selectedEdge,
    createNode: createNodeFromForm, createNodeDomainOptions, createSelection,
    runManualWrite, undoLastManualWrite, addConceptInGroup, renameConcept, saveConceptDescription, conceptUnwritten: unwrittenSlug !== null, deleteReferrers, deleteConcept,
    agentAttributedRecentNodeId, agentConnect, handleHoverEdge, mapRelationPreview,
    handleHoverCluster, openMeaningEditor, heldMeaningEditorState, meaningEditorCandidates, setMeaningPreview,
    applyMeaningEditor, closeMeaningEditor, meaningEditorRelations, removeIncomingRelation, hoverEdgeCardModel, clusterHoverCardModel, heldEdgePanelModel,
    edgePanelModel, setAcpRelationPreview
  } as const;
}
