import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { VaultManifest } from '@/entities/docs-vault';
import type { KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import { useLocalVault } from '@/entities/vault-session';
import {
  AGENT_TOOLS,
  CONSTRUCTION_TOOLS,
  CONSTRUCTION_SYSTEM,
  constructionAdapter,
  createConstructionExecutor,
  buildSystemPrompt,
  createToolExecutor,
  resolveProviderAdapter,
  runTurn,
  startTurn,
  type AgentProposal,
  type AgentTurn,
  type ScreenContextSnapshot,
  type VaultReadDoc,
  type VaultReadPort,
  applyProposal,
  proposalToClipboardPacket,
  buildProposal,
} from '@/features/vault-agent';
import { beginUndoTurn, endUndoTurn, isAgentUndoAvailable, isTrackedByUndo, isUndoReady, type UndoTurnStart } from '@/shared/lib/agent-undo';
import { isPlainVaultMarkdown } from '@/shared/lib/agent-writes/plain-vault-markdown';
import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { previewConstructionSource, readConstructionSource, type ConstructionSourcePreview, type ConstructionSourceRange } from '@/shared/lib/llm-connection/tauri-local-construction';
import { llmChat, llmChatErrorMessage } from '@/shared/lib/llm-connection/tauri-llm';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';

/**
 * At most one proposal is live: sending a new turn marks the previous pending one `cancelled`.
 * No queue of unapplied proposals exists; it would be a second source of truth outside the vault.
 * A proposal of plain vault Markdown applies at once unless Ask before every write is on, or this
 * conversation's undo is not ready, which keeps it on its card with one line saying so.
 */

function appliesWithoutCard(proposal: AgentProposal): boolean {
  return proposal.changes.every((change) => change.files.every((file) => isPlainVaultMarkdown(file.path.split(/[\\/]/))));
}

/**
 * This conversation's progress in the header's subtitle slot. Both numbers are always shown, so
 * only the digits change and the layout does not jump.
 */
export interface AgentSessionSummary {
  concepts: number;
  relations: number;
}

interface VaultAgentNotices {
  roundCap: string;
  noToolCall: (args: { round: number; cap: number }) => string;
  aborted: string;
  networkFailed: string;
  timedOut: string;
  rateLimited: string;
  rejected: string;
  auditBlocked: string;
  providerRefused: string;
  failed: string;
}

export interface ConstructionTrace {
  preview: ConstructionSourcePreview;
  reads: ConstructionSourceRange[];
  sourceBytes: number;
  issues: { code: string; target: string }[];
  status: 'running' | 'draft' | 'incomplete' | 'failed' | 'sourceChanged' | 'stopped';
}
interface ConstructionProof {
  proposalId: string;
  resourceKey: string;
  generation: number;
  preview: ConstructionSourcePreview;
  reads: ConstructionSourceRange[];
}

export interface UseVaultAgentArgs {
  provider: ConnectionProvider | null;
  /** Set only on the connect-by-address path: the typed runner address and the chosen model. Null for a named vendor. */
  localEndpoint: { baseUrl: string; model: string } | null;
  vaultPath: string | null;
  insight: KnowledgeProjectInsight | null;
  manifest: VaultManifest | null;
  screenContext: ScreenContextSnapshot;
  locale: string;
  vaultIsGit: boolean;
  projectInstructions: string | null;
  notices: VaultAgentNotices;
  proposalLabels: {
    createFile: (path: string) => string;
    modifyFile: (path: string) => string;
    addRelation: (args: { from: string; to: string; type: string }) => string;
  };
  snapshotLabel: string;
  constructionNotices?: { incomplete: string };
}

export function isLocalConstructionEndpoint(baseUrl: string): boolean {
  try {
    const address = new URL(baseUrl);
    return ['http:', 'https:'].includes(address.protocol) && !address.username && !address.password && !address.search && !address.hash &&
      (address.hostname.toLowerCase() === 'localhost' || /^127\.\d+\.\d+\.\d+$/.test(address.hostname) || address.hostname === '[::1]');
  } catch { return false; }
}

export function useVaultAgent(args: UseVaultAgentArgs) {
  const vault = useLocalVault('fileHandles');
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [proposal, setProposal] = useState<AgentProposal | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(null);
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const applyLockRef = useRef(false);
  const copyLockRef = useRef(false);
  const sourceProofRef = useRef<ConstructionProof | null>(null);
  const [construction, setConstruction] = useState<ConstructionTrace | null>(null);
  // The undo store keys its restore points by conversation; Clear starts a new one.
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  /** The live proposal waits on its card only because undo is not ready. */
  const [undoNotReadyFor, setUndoNotReadyFor] = useState<string | null>(null);
  /** Why the last apply has no undo, when its snapshot could not be taken. */
  const [undoUnavailable, setUndoUnavailable] = useState<string | null>(null);
  const resourceKey = JSON.stringify([args.vaultPath, args.provider, args.localEndpoint?.model, args.localEndpoint?.baseUrl]);
  const resourceRef = useRef(resourceKey);
  useLayoutEffect(() => { resourceRef.current = resourceKey; }, [resourceKey]);
  /** The session's first apply defaults to an expanded diff — it prevents rubber-stamping. */
  const [hasAppliedOnce, setHasAppliedOnce] = useState(false);
  /** What this conversation landed, counted locally from successful applies only (cancels and conflicts change no file). */
  const [sessionSummary, setSessionSummary] = useState<AgentSessionSummary>({
    concepts: 0,
    relations: 0,
  });

  const systemPrompt = useMemo(
    () => buildSystemPrompt(args.projectInstructions),
    [args.projectInstructions],
  );

  const docs: VaultReadDoc[] = useMemo(() => {
    const rows = args.manifest?.docs ?? [];
    return rows
      .filter((doc) => typeof doc.frontmatter?.kind === 'string')
      .map((doc) => ({
        slug: doc.slug,
        path: doc.path,
        title: doc.title,
        kind: String(doc.frontmatter.kind),
        domain:
          typeof doc.frontmatter.domain === 'string' ? doc.frontmatter.domain : undefined,
        frontmatter: doc.frontmatter,
        mtime: doc.mtime,
      }));
  }, [args.manifest]);

  const readDocText = useCallback(
    async (slug: string) => {
      const handle = vault.fileHandles.get(slug);
      if (!handle) return null;
      return (await handle.getFile()).text();
    },
    [vault.fileHandles],
  );

  const port: VaultReadPort = useMemo(
    () => ({
      nodes: args.insight?.nodes ?? [],
      edges: args.insight?.edges ?? [],
      docs,
      readDocText,
    }),
    [args.insight, docs, readDocText],
  );

  /**
   * Elapsed seconds, stated only after 5 s of silence: how long the person has actually waited, not
   * fake progress. The start time is set in the send handler; the effect only subscribes to the timer.
   */
  useEffect(() => {
    if (runStartedAt === null) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - runStartedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runStartedAt]);

  const stop = useCallback(() => {
    generationRef.current += 1;
    setConstruction((current) => current?.status === 'running' ? { ...current, status: 'stopped' } : current);
    const sourceProof = sourceProofRef.current;
    sourceProofRef.current = null;
    if (sourceProof) setProposal((current) => current?.id === sourceProof.proposalId && (current.status === 'pending' || current.status === 'applying')
      ? { ...current, status: 'cancelled' } : current);
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setElapsedSeconds(null);
    setRunStartedAt(null);
  }, []);

  useEffect(() => () => stop(), [stop, resourceKey]);

  const sourceCurrent = useCallback(async (preview: ConstructionSourcePreview, reads: readonly ConstructionSourceRange[] = []) => {
    try {
      const current = await previewConstructionSource(preview.sourcePath, preview.destinationPath);
      if (current.sourcePath !== preview.sourcePath || current.destinationPath !== preview.destinationPath || current.fingerprint !== preview.fingerprint) return false;
      for (const witness of reads) {
        const fresh = await readConstructionSource(preview, witness.path, witness.startLine);
        if (fresh.fullFileSha256 !== witness.fullFileSha256 || fresh.endLine !== witness.endLine || fresh.text !== witness.text) return false;
      }
      return true;
    } catch { return false; }
  }, []);

  /**
   * Applies a proposal as one undo turn. `begun` is the snapshot a proposal applied without a card
   * already took to learn that undo is ready; a manual apply takes its own. Either way the undo
   * turn ends with the apply, whatever it found.
   */
  const applyNow = useCallback(async (proposal: AgentProposal, withoutReview: boolean, begun: UndoTurnStart | null = null) => {
    const undo: { turn: UndoTurnStart | null } = { turn: begun };
    const endUndo = async () => {
      if (undo.turn?.ready) await endUndoTurn(conversationId).catch(() => undefined);
    };
    if (proposal.status !== 'pending' || applyLockRef.current || abortRef.current) {
      await endUndo();
      return;
    }
    applyLockRef.current = true;
    const proof = sourceProofRef.current;
    const capturedResource = resourceKey;
    const generation = generationRef.current;
    const applyCurrent = () => resourceRef.current === capturedResource && generationRef.current === generation;
    // **Lock first, then write.** Without moving the state before the `await`, that
    // gap is a re-entrancy window outright — one double-click meant two vault writes.
    setProposal((current) =>
      current && current.status === 'pending' ? { ...current, status: 'applying' } : current,
    );
    try {
      if (proof && (proof.proposalId !== proposal.id || proof.resourceKey !== capturedResource || proof.generation !== generation || !await sourceCurrent(proof.preview, proof.reads))) {
        setConstruction((current) => current ? { ...current, issues: [...current.issues, { code: 'source_changed', target: proof.preview.sourcePath }], status: 'sourceChanged' } : current);
        setProposal((current) => current?.id === proposal.id && current.status === 'applying' ? { ...current, status: 'conflict' } : current);
        return;
      }
      if (!applyCurrent()) {
        setProposal((current) => current?.id === proposal.id && current.status === 'applying' ? { ...current, status: 'cancelled' } : current);
        return;
      }
      const guardWrite = () => { if (!applyCurrent()) throw new Error('construction_scope_changed'); };
      const vaultPath = isAgentUndoAvailable() ? args.vaultPath : null;
      // Every apply is an undo turn, so its snapshot is always taken; the person already chose to
      // apply, so one that cannot be taken still applies and says why.
      const outcome = await applyProposal(
        { ...proposal, snapshotRequested: vaultPath !== null },
        {
          createDoc: (slug, content) => { guardWrite(); return vault.createDoc(slug, content); },
          saveDoc: (slug, content, options) => { guardWrite(); return vault.saveDoc(slug, content, options ?? {}); },
          currentMtime: (slug) =>
            args.manifest?.docs.find((doc) => doc.slug === slug)?.mtime,
          refresh: () => vault.refresh(),
          snapshot: async () => {
            if (vaultPath && !undo.turn) undo.turn = await beginUndoTurn(vaultPath, conversationId, { writesThroughApp: true });
            return null;
          },
        },
        { snapshotLabel: args.snapshotLabel },
      );
      setUndoUnavailable(undo.turn && !undo.turn.ready ? undo.turn.reason : null);
      setHasAppliedOnce(true);
      if (outcome.status === 'applied') {
        // Only the selected changes, counted by tool kind, in concepts and connections: the unit the user counts in.
        const applied = proposal.changes.filter((change) => change.selected);
        const concepts = applied.filter((change) => change.tool !== 'add_relation' && change.tool !== 'add_relations').length;
        const relations = applied.length - concepts;
        setSessionSummary((current) => ({
          concepts: current.concepts + concepts,
          relations: current.relations + relations,
        }));
      }
      setProposal((current) =>
        current?.id === proposal.id
          ? {
              ...current,
              // `failed` stays `failed`: mapping it back to `pending` would discard the error and make a failed
              // write look not yet applied while files may have changed.
              status:
                outcome.status === 'applied'
                  ? 'applied'
                  : outcome.status === 'conflict'
                    ? 'conflict'
                    : 'failed',
              applyErrorMessage: outcome.status === 'failed' ? outcome.message : undefined,
              writtenPaths: outcome.status === 'conflict' ? [] : outcome.writtenPaths,
              refreshErrorMessage: outcome.status === 'failed' ? outcome.refreshError : undefined,
              ...(withoutReview && outcome.status === 'applied' ? { appliedWithoutReview: true as const } : {}),
            }
          : current,
      );
    } finally {
      applyLockRef.current = false;
      await endUndo();
    }
  }, [args.manifest, args.snapshotLabel, args.vaultPath, conversationId, vault, resourceKey, sourceCurrent]);

  const sendTurn = useCallback(
    async (text: string, sourcePreview?: ConstructionSourcePreview) => {
      const provider = args.provider;
      const vaultPath = args.vaultPath;
      const adapter = provider ? resolveProviderAdapter(provider) : null;
      // A restored path alone has no vault to send to; the execution path re-checks what the UI gate
      // already shows.
      if (!provider || !vaultPath || !adapter || !args.manifest || abortRef.current || applyLockRef.current) return;
      if (sourcePreview && (provider !== 'local' || !args.localEndpoint?.model || !isLocalConstructionEndpoint(args.localEndpoint.baseUrl) || sourcePreview.destinationPath !== vaultPath || sourcePreview.files.length === 0)) return;
      const capturedResource = resourceKey;
      const generation = generationRef.current;
      sourceProofRef.current = null;
      setUndoNotReadyFor(null);
      setConstruction(sourcePreview ? { preview: sourcePreview, reads: [], sourceBytes: 0, issues: [], status: 'running' } : null);

      setProposal((current) =>
        current && current.status === 'pending'
          ? { ...current, status: 'cancelled' }
          : current,
      );

      // The frame it was pressed in — it does not wait for the network.
      const turn = startTurn({ text, screenContext: args.screenContext });
      setTurns((current) => [...current, turn]);
      setRunning(true);
      setElapsedSeconds(0);
      setRunStartedAt(Date.now());

      const controller = new AbortController();
      let appliesUnasked: AgentProposal | null = null;
      let constructionRequests = 0;
      let requestIssue: string | null = null;
      abortRef.current = controller;
      const active = () => !controller.signal.aborted && abortRef.current === controller && resourceRef.current === capturedResource && generationRef.current === generation;
      const constructionExecutor = sourcePreview ? createConstructionExecutor(port, {
        preview: sourcePreview,
        read: (path, startLine) => readConstructionSource(sourcePreview, path, startLine),
        current: async () => active() && await sourceCurrent(sourcePreview),
      }) : null;
      const execute = constructionExecutor ? async (call: Parameters<typeof constructionExecutor.execute>[0]) => {
        if (!active()) throw new Error('construction_cancelled');
        const result = await constructionExecutor.execute(call);
        if (!active()) throw new Error('construction_cancelled');
        setConstruction({ preview: sourcePreview!, reads: [...constructionExecutor.reads], sourceBytes: constructionExecutor.sourceBytes, issues: [...constructionExecutor.issues], status: 'running' });
        return result;
      } : createToolExecutor(port);

      // Everything below runs in try/finally: `runTurn` reaches the network, the Tauri bridge and the
      // tool executor, any of which can reject, and a skipped reset would leave the panel "running" forever.
      try {
        if (sourcePreview && !await sourceCurrent(sourcePreview)) throw new Error('source_changed');
        if (!active()) return;
        const result = await runTurn(
          {
            adapter: sourcePreview ? constructionAdapter : adapter,
            tools: sourcePreview ? CONSTRUCTION_TOOLS : AGENT_TOOLS,
            system: sourcePreview ? CONSTRUCTION_SYSTEM : systemPrompt,
            ...(sourcePreview ? { roundCap: 8 } : {}),
            // The address path has no default model — only that computer knows what is
            // installed on it. The name the user chose in settings arrives here.
            model: args.localEndpoint?.model || adapter.defaultModel,
            notices: args.notices,
            execute,
            async send({ body, scope, question, model }) {
              if (!active()) throw new Error('construction_cancelled');
              if (sourcePreview) {
                if (constructionRequests >= 8 || new TextEncoder().encode(body).byteLength > 65536) {
                  requestIssue = 'construction_request_limit';
                  throw new Error(requestIssue);
                }
                constructionRequests += 1;
              }
              const echo = await llmChat({
                signal: controller.signal,
                provider,
                vaultPath,
                model,
                question,
                body,
                scope,
                baseUrl: args.localEndpoint?.baseUrl ?? null,
                ...(sourcePreview ? { sourceConstruction: true } : {}),
              });
              if (!echo) throw new Error('desktop_bridge_unavailable');
              return echo;
            },
          },
          turn,
          {
            signal: controller.signal,
            onProgress: (next) => {
              if (active()) setTurns((current) => current.map((existing) => (existing.id === next.id ? next : existing)));
            },
          },
        );

        const issues = [...(constructionExecutor?.issues ?? []), ...(requestIssue ? [{ code: requestIssue, target: sourcePreview!.sourcePath }] : [])];
        const invalidSource = issues.some((issue) => /source_changed|source_not_listed|source_evidence_invalid/.test(issue.code));
        const finalTurn = requestIssue ? { ...result.turn, events: [
          ...result.turn.events.filter((event) => !(event.kind === 'notice' && event.code === 'network-failed')),
          { kind: 'notice' as const, code: 'round-cap' as const, text: `${args.constructionNotices?.incomplete ?? args.notices.roundCap} (${requestIssue})` },
        ] } : result.turn;
        setTurns((current) => current.map((existing) => (existing.id === finalTurn.id ? finalTurn : existing)));
        if (!active()) return;
        setRunning(false);
        setElapsedSeconds(null);
        setRunStartedAt(null);

        if (sourcePreview && constructionExecutor && invalidSource) {
          setConstruction({ preview: sourcePreview, reads: [...constructionExecutor.reads], sourceBytes: constructionExecutor.sourceBytes, issues, status: 'sourceChanged' });
          return;
        }
        if (result.writeIntents.length > 0) {
          const built = await buildProposal({
            intents: result.writeIntents,
            port,
            readNodesThisTurn: result.readSlugs,
            vaultIsGit: args.vaultIsGit,
            locale: args.locale,
            labels: args.proposalLabels,
            // The draft was written by this provider's model, so `agentName` passes through the same name the
            // audit log records.
            agentName: provider,
          });
          if (built && active()) {
            if (sourcePreview && constructionExecutor) {
              if (!await sourceCurrent(sourcePreview, constructionExecutor.reads) || !active()) {
                if (active()) setConstruction({ preview: sourcePreview, reads: [...constructionExecutor.reads], sourceBytes: constructionExecutor.sourceBytes, issues: [...issues, { code: 'source_changed', target: sourcePreview.sourcePath }], status: 'sourceChanged' });
                return;
              }
              sourceProofRef.current = { proposalId: built.id, resourceKey: capturedResource, generation, preview: sourcePreview, reads: [...constructionExecutor.reads] };
            }
            setProposal(built);
            if (!readAskBeforeEveryWrite() && appliesWithoutCard(built)) appliesUnasked = built;
          }
        }
        if (sourcePreview && constructionExecutor && active()) {
          setConstruction({ preview: sourcePreview, reads: [...constructionExecutor.reads], sourceBytes: constructionExecutor.sourceBytes, issues,
            status: issues.length > 0 ? 'incomplete' : sourceProofRef.current ? finalTurn.status === 'done' && !finalTurn.events.some((event) => event.kind === 'notice' && event.code === 'round-cap') ? 'draft' : 'incomplete' : 'failed' });
        }
      } catch (error) {
        const cancelled = controller.signal.aborted || resourceRef.current !== capturedResource || generationRef.current !== generation;
        if (sourcePreview && !cancelled) setConstruction((current) => current ? { ...current, issues: [...current.issues, { code: requestIssue ?? (String(error).includes('source_changed') ? 'source_changed' : 'construction_failed'), target: sourcePreview.sourcePath }], status: requestIssue ? 'incomplete' : String(error).includes('source_changed') ? 'sourceChanged' : 'failed' } : current);
        if (!cancelled) console.error('[vault-agent] turn failed', error);
        setTurns((current) =>
          current.map((existing) =>
            existing.id === turn.id
              ? {
                  ...existing,
                  status: cancelled ? 'aborted' : 'failed',
                  events: [
                    ...existing.events,
                    { kind: 'notice', code: cancelled ? 'aborted' : requestIssue ? 'round-cap' : 'failed', text: cancelled ? args.notices.aborted : requestIssue ? `${args.constructionNotices?.incomplete ?? args.notices.roundCap} (${requestIssue})` : args.notices.failed },
                  ],
                }
              : existing,
          ),
        );
      } finally {
        if (abortRef.current === controller) {
          setRunning(false);
          setElapsedSeconds(null);
          setRunStartedAt(null);
          abortRef.current = null;
        }
      }
      // After the turn lets go of the lock the apply checks for. The snapshot comes first: only a
      // conversation whose undo is ready applies without a card; any other keeps it and says why.
      if (appliesUnasked) {
        const undoRoot = isAgentUndoAvailable() ? args.vaultPath : null;
        const begun = undoRoot ? await beginUndoTurn(undoRoot, conversationId, { writesThroughApp: true }) : null;
        // Only files the store copies apply unasked; it decides by its own walk rules, not a copy here.
        const paths = appliesUnasked.changes.flatMap((change) => change.files.map((file) => file.path));
        const tracked = begun?.ready && undoRoot ? await isTrackedByUndo(undoRoot, paths) : false;
        if (begun?.ready && tracked && isUndoReady(conversationId)) await applyNow(appliesUnasked, true, begun);
        else {
          if (begun?.ready) await endUndoTurn(conversationId).catch(() => undefined);
          setUndoNotReadyFor(appliesUnasked.id);
        }
      }
    },
    [args, port, systemPrompt, resourceKey, sourceCurrent, applyNow, conversationId],
  );
  const send = useCallback((text: string) => sendTurn(text), [sendTurn]);
  const sendConstruction = useCallback((preview: ConstructionSourcePreview, text: string) => sendTurn(text, preview), [sendTurn]);

  const toggleChange = useCallback((changeId: string, selected: boolean) => {
    setProposal((current) =>
      current
        ? {
            ...current,
            changes: current.changes.map((change) =>
              change.id === changeId ? { ...change, selected } : change,
            ),
          }
        : current,
    );
  }, []);

  const cancelProposal = useCallback(() => {
    setProposal((current) => (current ? { ...current, status: 'cancelled' } : current));
  }, []);

  const apply = useCallback(async () => {
    if (proposal) await applyNow(proposal, false);
  }, [applyNow, proposal]);

  const copyProposal = useCallback(async (): Promise<boolean> => {
    if (!proposal || proposal.status !== 'pending' || copyLockRef.current) return false;
    copyLockRef.current = true;
    try {
      const packet = proposalToClipboardPacket(proposal);
      return packet ? await copyText(packet) : false;
    } catch { return false; }
    finally { copyLockRef.current = false; }
  }, [proposal]);

  const reset = useCallback(() => {
    stop();
    setTurns([]);
    setProposal(null);
    setConstruction(null);
    setUndoNotReadyFor(null);
    setUndoUnavailable(null);
    setConversationId(crypto.randomUUID());
    setSessionSummary({ concepts: 0, relations: 0 });
  }, [stop]);

  return {
    turns,
    proposal,
    undoNotReady: proposal !== null && proposal.id === undoNotReadyFor && proposal.status === 'pending',
    construction,
    running,
    elapsedSeconds,
    systemPrompt: construction ? CONSTRUCTION_SYSTEM : systemPrompt,
    hasAppliedOnce,
    sessionSummary,
    conversationId,
    undoUnavailable,
    send,
    sendConstruction,
    stop,
    reset,
    apply,
    cancelProposal,
    copyProposal,
    toggleChange,
    errorMessage: llmChatErrorMessage,
  };
}
