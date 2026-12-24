import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { VaultDoc } from "@/entities/docs-vault";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type {
  ProjectSourceFailure,
  ProjectSourceReading,
  ProjectSourceView,
  ProposedProjectSource,
} from "@/shared/lib/project-source/project-source-protocol";
import {
  measureTauriProjectSource,
  pickTauriSourceDirectory,
  proposeTauriProjectSource,
  readTauriProjectSource,
  type ProjectSourceQuestion,
} from "@/shared/lib/vault-folder/native-vault/tauri-project-source";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { resolveLocaleDisplayName } from "@/shared/lib/locale-text/locale-display-name";
import { useGitLook } from "@/shared/lib/open-vault/git-look";
import { askedProjectSource } from "../lib/project-source-scope";

export type ProjectSourceModelError = ProjectSourceFailure | "picker_failed";

/** The app's own commands; a test answers with a reading the app gave. */
export interface ProjectSourceRuntime {
  pickRoot(title: string): Promise<string | null>;
  rootPathOf(handle: FileSystemDirectoryHandle): string | null;
  read: typeof readTauriProjectSource;
  propose: typeof proposeTauriProjectSource;
  measure: typeof measureTauriProjectSource;
}

export const defaultRuntime: ProjectSourceRuntime = {
  pickRoot: pickTauriSourceDirectory,
  rootPathOf: (handle) => getTauriVaultRootPath(handle) ?? null,
  read: readTauriProjectSource,
  propose: proposeTauriProjectSource,
  measure: measureTauriProjectSource,
};

function sourceActionUsesPicker(view: ProjectSourceView): boolean {
  return view.nextAction.id === "connect_source" || view.nextAction.id === "repair_source_binding";
}

function sourceActionRemeasures(view: ProjectSourceView): boolean {
  return view.nextAction.id === "measure_source" || view.nextAction.id === "remeasure_source";
}

export function projectSlugForSource(
  node: Pick<KnowledgeGraphNode, "id" | "kind" | "agentSlug"> | null,
): string | null {
  if (!node || node.kind !== "project") return null;
  return node.agentSlug || node.id.replace(/^project:/, "");
}

/**
 * The project slugs of the open folder's project documents, named as the map names their nodes:
 * the `slug` field, else the file name. O(docs).
 */
export function projectSlugsOfDocs(docs: readonly VaultDoc[]): string[] {
  return docs.flatMap((doc) => projectSlugOfDoc(doc) || []);
}

function projectSlugOfDoc(doc: VaultDoc): string | null {
  if (doc.frontmatter.kind !== "project") return null;
  const field = typeof doc.frontmatter.slug === "string" ? doc.frontmatter.slug.trim() : "";
  return field || doc.slug.split("/").pop() || doc.slug || null;
}

/** What a person knows the project named `projectSlug` by, in their language. */
export function projectNameOf(projectSlug: string, docs: readonly VaultDoc[], locale: string): string {
  const doc = docs.find((one) => projectSlugOfDoc(one) === projectSlug);
  return doc ? resolveLocaleDisplayName(doc.frontmatter, locale, doc.title) : projectSlug;
}

export function useProjectSourceModel(input: {
  projectSlug: string | null;
  vaultHandle: FileSystemDirectoryHandle | null;
  nodes: readonly KnowledgeGraphNode[];
  docs: readonly VaultDoc[];
  pickerTitle: string;
  runtime?: ProjectSourceRuntime;
}) {
  const runtime = input.runtime ?? defaultRuntime;
  const vaultPath = useMemo(
    () => input.vaultHandle ? runtime.rootPathOf(input.vaultHandle) : null,
    [input.vaultHandle, runtime],
  );
  const asked = useMemo(
    () => input.projectSlug ? askedProjectSource(input.projectSlug, input.nodes, input.docs) : null,
    [input.projectSlug, input.nodes, input.docs],
  );
  const askedKey = asked?.key ?? null;
  // A save that changes no field of the project keeps its key, and then nothing is asked again.
  const question = useMemo<ProjectSourceQuestion | null>(
    () => vaultPath && input.projectSlug && asked
      ? { vaultPath, projectSlug: input.projectSlug, scope: asked.scope }
      : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vaultPath, input.projectSlug, askedKey],
  );
  const [held, setHeld] = useState<ProjectSourceReading | null>(null);
  const reading = question && held?.view.projectSlug === question.projectSlug ? held : null;
  const view = reading?.view ?? null;
  const [proposal, setProposal] = useState<{
    project: string;
    value: ProposedProjectSource | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ProjectSourceModelError | null>(null);
  const generation = useRef(0);
  const intent = useFocusIntent();
  // A new question clears the last one's error, and no question drops the reading: derived while
  // rendering, so no frame draws the old project's state.
  const [answering, setAnswering] = useState(question);
  if (answering !== question) {
    setAnswering(question);
    setError(null);
    if (!question) setHeld(null);
  }

  useEffect(() => {
    const currentGeneration = ++generation.current;
    const isCurrent = () => generation.current === currentGeneration;
    if (question) {
      void runtime.read(question).then((next) => {
        if (!isCurrent()) return;
        setHeld(next);
        if (next?.readStatus === "malformed") setError("sidecar_malformed");
        else if (next?.readStatus === "newer") setError("sidecar_newer");
        else if (next?.readStatus === "unavailable") setError("sidecar_unavailable");
      });
    }
    return () => { if (isCurrent()) generation.current += 1; };
  }, [question, runtime]);

  const look = useGitLook();
  // A drive plugged in again, or a folder put back, is found on return to the window: its record was
  // never touched. Not while a press runs, whose own answer is newer.
  useEffect(() => {
    if (!question || !reading?.unreadFolder || busy) return;
    void runtime.read(question).then((next) => {
      if (next) setHeld((shown) => (shown === reading ? next : shown));
    });
    // The return asks, never the answer it brings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);

  /**
   * Rust walks the repository around the vault for a proposal, so it is asked only while one is
   * drawn (`.claude/rules/architecture.md`); nothing is written.
   */
  const proposalQuestion = view?.nextAction.id === "connect_source" ? question : null;
  const projectKey = `${vaultPath}\n${input.projectSlug}`;
  useEffect(() => {
    if (!proposalQuestion) return;
    let cancelled = false;
    const settle = (value: ProposedProjectSource | null) => {
      if (!cancelled) setProposal({ project: projectKey, value });
    };
    void runtime.propose(proposalQuestion).then(settle, () => settle(null));
    return () => { cancelled = true; };
  }, [proposalQuestion, projectKey, runtime]);
  const settled = proposalQuestion !== null && proposal?.project === projectKey;
  const proposalSettled = !proposalQuestion || settled;

  const canRunSourceAction = Boolean(
    reading
    && reading.readStatus !== "malformed"
    && reading.readStatus !== "newer"
    && reading.readStatus !== "unavailable"
    && (sourceActionUsesPicker(reading.view) || sourceActionRemeasures(reading.view)),
  );

  const runNextAction = useCallback(async (options?: { rootPath?: string }) => {
    if (!question || !view || busy) return;
    const picks = sourceActionUsesPicker(view);
    if (!picks && !sourceActionRemeasures(view)) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const actionGeneration = generation.current;
    setBusy(true);
    setError(null);
    try {
      let rootPath = picks ? options?.rootPath || null : null;
      if (picks && !rootPath) {
        try {
          rootPath = await runtime.pickRoot(input.pickerTitle);
        } catch {
          setError("picker_failed");
          return;
        }
        if (rootPath === null) return;
      }
      // A refused measure is a failed measure: the panel says so instead of keeping the old reading.
      const result = await runtime.measure({ ...question, rootPath }).then((answer) => answer, () => "refused" as const);
      if (generation.current !== actionGeneration) return;
      if (result === "refused" || result === null) setError("measurement_failed");
      else if (result.kind === "failed" && !result.reading) setError(result.failure);
      // A recorded folder that could not be measured comes back as what is wrong with it.
      else if (result.reading) setHeld(result.reading);
    } finally {
      setBusy(false);
      // The trigger is disabled while busy; focus returns once the commit enables it again.
      if (trigger) intent.focus(() => trigger, { preventScroll: true });
    }
  }, [question, view, busy, runtime, input.pickerTitle, intent]);

  const repairTarget = useMemo(() => {
    const repair = reading?.repair;
    const node = repair && input.nodes.find((one) => (one.agentSlug ?? one.id) === repair.nodeSlug);
    return node ? { nodeId: node.id, title: node.title, ...repair } : null;
  }, [reading, input.nodes]);

  return {
    view,
    repairTarget,
    repairUnavailable: reading?.repairUnavailable ?? false,
    // "Not read yet" is its own state, so the panel keeps the receipt's place from the first frame
    // instead of rebuilding once it lands.
    loading: question !== null && reading === null,
    busy,
    error: reading ? error : null,
    canRunSourceAction,
    runNextAction,
    /** The recorded folder, while it is gone or cannot be read; the view's gap says which. */
    unreadFolder: reading?.unreadFolder ?? null,
    /** Kept with the project it answers, so another project's proposal never draws for a frame. */
    proposedRoot: settled && canRunSourceAction ? proposal.value : null,
    /**
     * Until the proposal settles nothing is prescribed, or the button changes and shifts under the
     * pointer.
     */
    proposalSettled,
  };
}
