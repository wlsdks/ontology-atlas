import type { ChangeBriefing } from "../git/tauri-change-briefing";

/**
 * Where the opened folder's Git history is read from, settled without asking the person whenever
 * the app already holds the repository:
 * - `picked`: a repository the person chose on the screen.
 * - `bound`: the project's recorded binding, read by folder and project slug; the native side
 *   resolves the binding and its grant, and states its own cause when either fails.
 * - `enclosing`: the project records no binding and the folder is Atlas-made, `<project>/atlas`,
 *   with `<project>` the top of a Git work tree. That is the code folder of an unbound folder
 *   (decision 84fd7995), and the app grants it beside the folder (`src-tauri/src/vault/grants.rs`),
 *   so it is read as a chosen repository is and asks for nothing new. The native side decides it
 *   (`src-tauri/src/git/enclosing.rs`).
 * - `resolving`: the bound read found no binding and the work tree is still being asked for.
 * - `none`: nothing to read without a choice: no folder open, or a folder with no project and no
 *   such work tree.
 */
export type HistorySource =
  | { kind: "picked"; root: string }
  | { kind: "bound"; vault: string; project: string }
  | { kind: "enclosing"; root: string }
  | { kind: "resolving" }
  | { kind: "none" };

export interface HistorySourceFacts {
  /** The repository the person chose on the screen, or null. */
  picked: string | null;
  /** The opened folder's path, or null with none open (or outside the app). */
  vault: string | null;
  /** The project read, `''` when the folder holds no project node. */
  project: string;
  /** What the read of the current source answered; undefined while it has not. */
  readStatus: ChangeBriefing["status"] | undefined;
  /**
   * The work tree the native side settled on (`git_enclosing_repository`): a path, null for none,
   * undefined until asked.
   * It is asked only once the project's bound read found no binding, or when there is no project.
   */
  enclosing: string | null | undefined;
}

/**
 * The rule that decides "already connected". A pick wins; then a work tree already settled on
 * (asked only after the binding was found missing, so a recorded binding never reaches it); then
 * the project's binding, until its read answers `no-source`; then the work tree, once asked. A
 * project that records nothing in a folder with no such work tree stays `bound`, whose read
 * states `no-source` and offers the choice.
 */
export function historySource(facts: HistorySourceFacts): HistorySource {
  if (facts.picked) return { kind: "picked", root: facts.picked };
  if (!facts.vault) return { kind: "none" };
  if (facts.enclosing) return { kind: "enclosing", root: facts.enclosing };
  if (facts.project && facts.readStatus !== "no-source") {
    return { kind: "bound", vault: facts.vault, project: facts.project };
  }
  if (facts.enclosing === undefined) return { kind: "resolving" };
  return facts.project ? { kind: "bound", vault: facts.vault, project: facts.project } : { kind: "none" };
}

/**
 * What the native reads take: the folder and project slug for a bound read, the repository and no
 * slug for any other; null with nothing to read. It never depends on `readStatus`: a bound read
 * that found no binding keeps its target while the work tree is asked for, so its answer stays.
 */
export function historyRead(facts: Omit<HistorySourceFacts, "readStatus">): { root: string; project: string } | null {
  const source = historySource({ ...facts, readStatus: undefined });
  if (source.kind === "picked" || source.kind === "enclosing") return { root: source.root, project: "" };
  return source.kind === "bound" ? { root: source.vault, project: source.project } : null;
}
