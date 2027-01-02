import type { RecheckConcept, RecheckRecord, RoundPassEntry, RoundPassOutcome } from "@/entities/library-round";
import {
  RECHECK_DIFF_MAX_LINES,
  RECHECK_MAX_SENT_BYTES,
  applyRecheckReply,
  buildRecheckBrief,
  buildSecondReaderBrief,
  chooseRecheckCandidates,
  parseSecondReader,
  recheckBriefHeader,
  recheckBriefSection,
  type RecheckApplied,
  type RecheckCandidate,
  type RecheckEdit,
  type TakenConcept,
} from "@/features/library-rounds";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import type { ListedRow, RecheckCommitResult, RecheckDiff, RecheckDocumentWrite, RecheckGitState, SeenPart } from "@/shared/lib/git/tauri-recheck";

import type { SourceRead } from "./agent-turn-summary";
import type { PassEntryStart } from "./round-pass-entry";

/**
 * One recheck run, from Git's go-ahead to its commit. Every effect goes through `ports`, so the
 * order of checks (no agent turn while held, no mark on code that changed meanwhile) is tested without a desktop.
 */

export interface RecheckTurn {
  stopped: boolean;
  failed: boolean;
  /** Why it failed, where it told. */
  error: string | null;
  /** The agent's whole last message. */
  reply: string | null;
  /** Files the agent read as source text through `analyze_repo_structure` `sourceReads`. */
  sourceReads: readonly SourceRead[];
  refused: string[];
  called: string[];
}

export interface RecheckPassPorts {
  /** `listed` also asks what each of those stands on. */
  gitState(listed?: readonly ListedRow[]): Promise<RecheckGitState | null>;
  /** Stale concepts of every kind, as `validate_vault` judges them; `null` when Git history cannot be read. */
  staleCandidates(): Promise<RecheckCandidate[] | null>;
  /** `codePaths` are in `source`, a connected code folder, or with `null` in the repository around the folder. */
  uncommitted(vaultPaths: readonly string[], codePaths: readonly string[], source: string | null): Promise<string[] | null>;
  readDocument(path: string): Promise<string | null>;
  diffs(requests: readonly { commit: string; path: string; earlierNames: readonly string[]; source: string | null }[], maxLines: number): Promise<RecheckDiff[] | null>;
  agentTurn(brief: string): Promise<RecheckTurn>;
  commit(input: { roundId: string; passId: string; expectedHead: string; message: string; documents: readonly RecheckDocumentWrite[]; seen?: readonly SeenPart[] }): Promise<RecheckCommitResult | null>;
}

export interface RecheckPassInput {
  ports: RecheckPassPorts;
  roundId: string;
  limit: number;
  trigger: RoundPassEntry["trigger"];
  passId: string;
  vaultRoot: string;
  locale: string;
  agentReady: boolean;
  /** The ledger so far, oldest first. */
  previous: readonly RoundPassEntry[];
  /** By slug, the basis on which a concept is not sent again. */
  parked: ReadonlyMap<string, string>;
  /** By slug, which run took it last: what none took goes first. */
  lastTaken: ReadonlyMap<string, number>;
  /** Slugs a person raised with `review_state: human_decides`. */
  raised: ReadonlySet<string>;
  /** Told of a run with marks committed before a second agent reads its corrections, which may take long: whatever becomes of that, the marks are in the history. */
  keep: (result: RecheckPassResult) => Promise<void>;
}

export interface RecheckPassResult {
  outcome: RoundPassOutcome;
  checked: number;
  agentTurns: 0 | 1 | 2;
  refused: string[];
  called: string[];
  note?: RoundPassEntry["note"];
  /** What ended the turn, for a run that has nothing else to say. */
  summary?: string;
  leftAsIs?: string[];
  recheck: RecheckRecord;
}

/** `git_recheck_diffs` answers at most this many requests per call. */
const DIFF_REQUEST_CAP = 256;
const encoder = new TextEncoder();
const byteLength = (text: string) => encoder.encode(text).length;

/** Git refused this schedule's last commit and no run has committed since. */
export function refusedLastCommit(entries: readonly RoundPassEntry[], roundId: string): string | null {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const recheck = entries[index]!.recheck;
    if (entries[index]!.roundId !== roundId || !recheck || recheck.undoOf) continue;
    if (recheck.commit) return null;
    if (recheck.error === "commit-refused") return recheck.detail ?? "";
  }
  return null;
}

export function recheckCommitMessage(concepts: readonly RecheckConcept[]): string {
  const marked = concepts.filter((concept) => concept.outcome === "accurate");
  const group = (title: string, outcome: RecheckConcept["outcome"]) => {
    const slugs = concepts.filter((concept) => concept.outcome === outcome).map((concept) => `- ${concept.slug}`);
    return slugs.length > 0 ? [`${title}:`, ...slugs, ""] : [];
  };
  return [
    `docs: recheck ${marked.length} ${marked.length === 1 ? "concept" : "concepts"} against the code`,
    "",
    ...group("Still accurate", "accurate"),
    ...group("Out of date, left as it is", "outdated"),
    ...group("Not decided, left as it is", "left"),
  ].join("\n").trimEnd() + "\n";
}

function emptyRecord(head: string | null): RecheckRecord {
  const record: RecheckRecord = { concepts: [], sentBytes: 0, waiting: 0, skippedUncommitted: 0, ignored: 0 };
  if (head) record.head = head;
  return record;
}

/**
 * Answers the agent gave that Atlas could not record read as "Not decided". They carry no
 * basis, so the next run takes them again instead of parking them on a commit Git refused.
 */
function unmarked(concepts: readonly RecheckConcept[]): RecheckConcept[] {
  return concepts.map((concept) => {
    if (concept.outcome !== "accurate") return concept;
    const { basis: _basis, ...rest } = concept;
    return { ...rest, outcome: "left" };
  });
}

const ID = /^[A-Za-z0-9-]{1,64}$/;

/** Reads under the root of the repository the code is in count; a read of another folder says nothing here. */
function readsUnder(reads: readonly SourceRead[], repoRoot: string | null): Set<string> {
  const trim = (path: string) => path.replace(/[\\/]+$/, "");
  const root = repoRoot ? trim(repoRoot) : null;
  return new Set(reads.filter((read) => root !== null && read.root !== null && trim(read.root) === root).map((read) => read.path));
}

/**
 * Asks again for as long as another change of Atlas goes first, since the agent's answers are paid for
 * and only this run holds them. Each ask waits half a minute, and `expectedHead` keeps a late one honest.
 */
async function commitInTurn(ports: RecheckPassPorts, input: Parameters<RecheckPassPorts["commit"]>[0]): Promise<RecheckCommitResult | null> {
  for (;;) {
    try {
      return await ports.commit(input);
    } catch (error) {
      if (failureCodeOf(error) !== "act-busy") throw error;
    }
  }
}

export async function runRecheckPass(input: RecheckPassInput): Promise<RecheckPassResult> {
  const { ports } = input;
  // Git refuses these names at the commit; finding out after the agent's turn would waste it.
  if (!ID.test(input.roundId) || !ID.test(input.passId)) throw new Error("the schedule or run id is not one Git accepts");
  const state = await ports.gitState();
  const head = state?.head ?? null;
  const record = emptyRecord(head);
  const finish = (outcome: RoundPassOutcome, extra: Partial<RecheckPassResult> = {}): RecheckPassResult => ({
    outcome,
    checked: 0,
    agentTurns: 0,
    refused: [],
    called: [],
    recheck: record,
    ...extra,
  });

  if (!state || !state.repository || !head) {
    record.hold = { reason: "git", detail: state === null ? "not read" : state.repository ? "no commit yet" : "not a Git repository" };
    return finish("held");
  }
  if (state.hold) {
    record.hold = { reason: state.hold.reason, detail: state.hold.detail };
    return finish("held");
  }
  const refusal = refusedLastCommit(input.previous, input.roundId);
  if (refusal !== null && input.trigger !== "manual") {
    record.hold = { reason: "refused", detail: refusal };
    return finish("held");
  }

  const stale = await ports.staleCandidates();
  if (!stale) throw new Error("Git history could not be read");
  const awaitsMerge = new Set(state.aside?.reworded);
  // Without a commit as old as the document there is no change to show an agent.
  const candidates = stale.filter(({ path, comparedFrom }) => comparedFrom !== null && !awaitsMerge.has(path));
  const isUncommitted = await readUncommitted(ports, candidates);
  const { ordered, skippedUncommitted } = chooseRecheckCandidates({
    candidates,
    isUncommitted,
    raised: input.raised,
    left: input.parked,
    lastTaken: input.lastTaken,
  });
  record.skippedUncommitted = skippedUncommitted;
  if (ordered.length === 0) return finish("held");

  const budget = RECHECK_MAX_SENT_BYTES - byteLength(recheckBriefHeader(input.vaultRoot, input.locale));
  const taken = await takeCandidates(ports, ordered, input.limit, budget);
  record.waiting = ordered.length - taken.length;
  const sent = taken.filter((item) => item.refusedPath === null && !item.tooLarge);
  const leftRefused: RecheckConcept[] = taken.flatMap((item): RecheckConcept[] => {
    const base = { slug: item.candidate.slug, path: item.candidate.path, outcome: "left" as const, files: [], basis: item.candidate.basis };
    if (item.refusedPath !== null) return [{ ...base, leftReason: "refused-path", leftPath: item.refusedPath }];
    return item.tooLarge ? [{ ...base, leftReason: "too-large" }] : [];
  });
  record.concepts = leftRefused;
  const checked = taken.length;
  if (sent.length === 0) return finish("rechecked", { checked });
  if (!input.agentReady) return finish("failed", { checked: 0, note: "no-agent", recheck: { ...record, concepts: [] } });

  // Before anything is read, so that code changed while the agent reads is found at the commit.
  const seen = await partsSeen(ports, sent.map((item) => item.candidate.row));
  const brief = buildRecheckBrief({
    vaultRoot: input.vaultRoot,
    locale: input.locale,
    concepts: sent.map((item) => ({ slug: item.candidate.slug, text: item.text, source: item.candidate.source, files: item.files })),
  });
  record.sentBytes = byteLength(brief);
  const turn = await ports.agentTurn(brief);
  const oneTurn = { agentTurns: 1 as const, refused: turn.refused, called: turn.called };
  if (turn.stopped) return finish("failed", { ...oneTurn, checked, note: "stopped" });
  if (turn.failed && turn.error !== null) return finish("failed", { ...oneTurn, checked, summary: turn.error });

  const takenConcepts: TakenConcept[] = sent.map((item) => ({
    slug: item.candidate.slug,
    path: item.candidate.path,
    text: item.text,
    files: item.files.map((file) => ({ path: file.path, cut: file.cut })),
    basis: item.candidate.basis,
    source: item.candidate.source,
    comparedFrom: item.candidate.comparedFrom,
    read: readsUnder(turn.sourceReads, item.candidate.source ?? state.repoRoot),
  }));
  const applied = turn.failed ? null : await applyRecheckReply({ taken: takenConcepts, reply: turn.reply, commit: head });
  if (!applied) {
    record.error = "reply-unreadable";
    return finish("failed", { ...oneTurn, checked });
  }
  record.ignored = applied.ignored;
  record.concepts = [...applied.concepts, ...leftRefused];
  const sources = new Map(sent.map(({ candidate }) => [candidate.slug, candidate.source]));
  const end = await commitMarks(input, record, applied.marks, { head, seen });
  if (applied.corrections.length === 0) return finish(end.outcome, { ...oneTurn, checked, leftAsIs: end.leftAsIs });
  if (record.commit) {
    const toRead = new Set(applied.corrections.map(({ concept }) => concept.slug));
    const concepts = record.concepts.filter(({ slug }) => !toRead.has(slug));
    await input.keep(finish(end.outcome, { ...oneTurn, checked, leftAsIs: end.leftAsIs, recheck: { ...record, concepts } }));
  }
  const second = await readCorrections(input, applied.corrections, sources);
  record.sentBytes += second.sentBytes;
  record.concepts = record.concepts.map((concept) => {
    const edits = second.editsBySlug.get(concept.slug);
    return edits ? { ...concept, edits } : concept;
  });
  return finish(end.outcome, {
    agentTurns: 2,
    refused: [...new Set([...turn.refused, ...second.turn.refused])],
    called: [...new Set([...turn.called, ...second.turn.called])],
    checked,
    leftAsIs: end.leftAsIs,
    ...(second.turn.stopped ? { note: "stopped" as const } : {}),
  });
}

/** What each of `rows` stands on, by document; empty when Git did not say. */
async function partsSeen(ports: RecheckPassPorts, rows: readonly ListedRow[]): Promise<ReadonlyMap<string, SeenPart>> {
  // eslint-disable-next-line no-restricted-syntax -- unanswered, `HEAD` alone guards the commit
  const state = await ports.gitState(rows).catch(() => null);
  return new Map((state?.standing?.parts ?? []).map(({ document, source, head, codeHead, files, movedTo }) => [document, { document, source, head, codeHead, files, movedTo }]));
}

const NO_TURN: RecheckTurn = { stopped: false, failed: true, error: null, reply: null, sourceReads: [], refused: [], called: [] };

/** Has a second agent look for what is wrong with the corrections. One that cannot begin leaves them unchecked, and the run stands. */
async function readCorrections({ ports, vaultRoot, locale }: RecheckPassInput, corrections: RecheckApplied["corrections"], sources: ReadonlyMap<string, string | null>) {
  const asked = corrections.flatMap(({ concept, edits }) => edits.map((edit) => ({ ...edit, slug: concept.slug, source: sources.get(concept.slug) ?? null, files: concept.files })));
  const brief = buildSecondReaderBrief({ vaultRoot, locale, corrections: asked });
  const turn = await ports.agentTurn(brief).catch((error: unknown): RecheckTurn => {
    reportWebviewError("unhandledrejection", error);
    return NO_TURN;
  });
  const checks = parseSecondReader(turn.failed || turn.stopped ? null : turn.reply, asked.length);
  const editsBySlug = new Map<string, RecheckEdit[]>();
  asked.forEach(({ slug, passage, replacement }, index) => {
    editsBySlug.set(slug, [...(editsBySlug.get(slug) ?? []), { passage, replacement, ...checks[index]! }]);
  });
  return { turn, editsBySlug, sentBytes: byteLength(brief) };
}

/** Commits the marks and tells in `record` what became of them. */
async function commitMarks(
  { ports, roundId, passId }: RecheckPassInput,
  record: RecheckRecord,
  marks: RecheckApplied["marks"],
  read: { head: string; seen: ReadonlyMap<string, SeenPart> },
): Promise<{ outcome: RoundPassOutcome; leftAsIs?: string[] }> {
  if (marks.length === 0) return { outcome: "rechecked" };
  const parts = marks.flatMap(({ path }) => read.seen.get(path) ?? []);
  // With every part known, the code is compared itself, and a commit made meanwhile stops nothing.
  const isComparable = parts.length === marks.length;
  const committed = await commitInTurn(ports, {
    roundId,
    passId,
    expectedHead: (isComparable ? (await ports.gitState())?.head : null) ?? read.head,
    message: recheckCommitMessage(record.concepts),
    documents: marks,
    ...(isComparable ? { seen: parts } : {}),
  });
  if (!committed) throw new Error("the desktop bridge is not available");
  const meanwhile = new Set([...committed.changedMeanwhile, ...(committed.awaitsMerge ?? []), ...(committed.codeMoved ?? []), ...(committed.offBranch ?? [])]);
  record.concepts = record.concepts.map((concept) =>
    concept.outcome === "accurate" && meanwhile.has(concept.path) ? { ...concept, outcome: "left", leftReason: "changed-meanwhile" } : concept,
  );
  if (committed.outcome === "committed" && committed.commit) {
    record.commit = committed.commit;
    if (committed.rewritten.length === 0) return { outcome: "rechecked" };
    // The commit stays for the person to read and undo; Atlas never rewrites history.
    record.error = "commit-rewritten";
    const differs = committed.diskDiffers ?? [];
    const rewritten = committed.rewritten.filter((path) => !differs.includes(path));
    if (rewritten.length > 0) record.rewritten = rewritten;
    if (differs.length > 0) record.diskDiffers = differs;
    return { outcome: "failed" };
  }
  if (committed.outcome === "nothing") return { outcome: "rechecked" };
  record.concepts = unmarked(record.concepts);
  if (committed.outcome === "held" && committed.hold) {
    record.error = "commit-held";
    record.hold = committed.hold;
    return { outcome: "failed" };
  }
  if (committed.outcome === "head-moved") {
    record.error = "head-moved";
    return { outcome: "failed" };
  }
  record.error = "commit-refused";
  record.detail = committed.detail ?? "";
  record.restored = committed.restored.length;
  if (committed.copy) record.copy = committed.copy;
  return { outcome: "failed", ...(committed.left.length > 0 ? { leftAsIs: committed.left } : {}) };
}

/** Which candidates have uncommitted changes, each repository asked for its own files. */
async function readUncommitted(ports: RecheckPassPorts, candidates: readonly RecheckCandidate[]): Promise<(candidate: RecheckCandidate) => boolean> {
  const bySource = new Map<string | null, ReadonlySet<string>>();
  for (const source of new Set<string | null>([null, ...candidates.map((candidate) => candidate.source)])) {
    const documents = source === null ? candidates.map((candidate) => candidate.path) : [];
    const code = candidates.filter((candidate) => candidate.source === source).flatMap((candidate) => candidate.moved);
    const uncommitted = await ports.uncommitted(documents, [...new Set(code)], source);
    if (!uncommitted) throw new Error("Git status could not be read");
    bySource.set(source, new Set(uncommitted));
  }
  return ({ path, moved, source }) => bySource.get(null)!.has(path) || moved.some((file) => bySource.get(source)!.has(file));
}

interface SizedCandidate {
  candidate: RecheckCandidate;
  text: string;
  files: { path: string; diff: string; cut: boolean; lines: number }[];
  /** The first cited path the code reader refuses; nothing of this concept is sent. */
  refusedPath: string | null;
  /** Its part of the brief alone is over the run's budget; nothing of it is sent. */
  tooLarge: boolean;
}

/**
 * Takes candidates in order until `limit`, reading each one's document and the diff of each moved
 * file, while their parts of the brief fit `budget` bytes; at the first that does not fit, the
 * rest wait and nothing more is read. A concept with a refused path is taken without reading
 * anything of it, and one too large for any run is taken and not sent, so each is reported
 * rather than retried unseen.
 */
async function takeCandidates(ports: RecheckPassPorts, ordered: readonly RecheckCandidate[], limit: number, budget: number): Promise<SizedCandidate[]> {
  const taken: SizedCandidate[] = [];
  let bytes = 0;
  let sentCount = 0;
  for (const candidate of ordered) {
    if (taken.length >= limit) break;
    const { source, comparedFrom } = candidate;
    if (comparedFrom === null) continue;
    const found = new Map<string, RecheckDiff>();
    for (let start = 0; start < candidate.moved.length; start += DIFF_REQUEST_CAP) {
      const requests = candidate.moved.slice(start, start + DIFF_REQUEST_CAP).map((path) => ({ commit: comparedFrom, path, earlierNames: candidate.earlierNames[path] ?? [], source }));
      for (const diff of (await ports.diffs(requests, RECHECK_DIFF_MAX_LINES)) ?? []) found.set(diff.path, diff);
    }
    const refused = candidate.moved.find((path) => found.get(path)?.refused);
    if (refused !== undefined) {
      taken.push({ candidate, text: "", files: [], refusedPath: refused, tooLarge: false });
      continue;
    }
    const files = candidate.moved.flatMap((path) => {
      const diff = found.get(path);
      return diff && diff.diff !== null ? [{ path, diff: diff.diff, cut: diff.cut, lines: diff.lines }] : [];
    });
    if (files.length !== candidate.moved.length) continue;
    const text = await ports.readDocument(candidate.path);
    if (text === null) continue;
    const size = byteLength(recheckBriefSection({ slug: candidate.slug, text, source, files }, sentCount)) + 1;
    if (size > budget) {
      taken.push({ candidate, text: "", files: [], refusedPath: null, tooLarge: true });
      continue;
    }
    if (bytes + size > budget) break;
    bytes += size;
    sentCount += 1;
    taken.push({ candidate, text, files, refusedPath: null, tooLarge: false });
  }
  return taken;
}

/** The ledger line of a finished run. */
export function buildRecheckPassEntry(input: {
  start: PassEntryStart;
  endedAt: Date;
  result: RecheckPassResult;
}): RoundPassEntry {
  const { result } = input;
  const written = result.recheck.commit
    ? result.recheck.concepts.filter((concept) => concept.outcome === "accurate").map((concept) => concept.path)
    : [];
  const entry: RoundPassEntry = {
    ...input.start,
    endedAt: input.endedAt.toISOString(),
    outcome: result.outcome,
    checked: result.checked,
    stale: [],
    written,
    refused: result.refused,
    called: result.called,
    agentTurns: result.agentTurns,
    summary: result.summary ?? "",
    recheck: result.recheck,
  };
  if (result.note) entry.note = result.note;
  if (result.leftAsIs) entry.leftAsIs = result.leftAsIs;
  return entry;
}

/** The line an undo appends: it names the run it undid and the documents it put back. */
export function buildRecheckUndoEntry(input: {
  id: string;
  run: RoundPassEntry;
  at: Date;
  commit: string | null;
  undone: readonly string[];
}): RoundPassEntry {
  const at = input.at.toISOString();
  const recheck: RecheckRecord = { concepts: [], sentBytes: 0, waiting: 0, skippedUncommitted: 0, ignored: 0, undoOf: input.run.id, undone: [...input.undone] };
  if (input.commit) recheck.commit = input.commit;
  const entry: RoundPassEntry = {
    id: input.id,
    kind: "recheck",
    startedAt: at,
    endedAt: at,
    outcome: "rechecked",
    checked: 0,
    stale: [],
    written: [...input.undone],
    refused: [],
    called: [],
    agentTurns: 0,
    summary: "",
    trigger: "manual",
    recheck,
  };
  if (input.run.roundId) entry.roundId = input.run.roundId;
  if (input.run.roundName) entry.roundName = input.run.roundName;
  return entry;
}

/** The line written when Atlas opens after quitting in the middle of a run's commit. */
export function buildInterruptedRecheckEntry(input: {
  id: string;
  roundId: string;
  roundName: string | undefined;
  at: Date;
  restored: number;
}): RoundPassEntry {
  const at = input.at.toISOString();
  const entry: RoundPassEntry = {
    id: input.id,
    roundId: input.roundId,
    kind: "recheck",
    startedAt: at,
    endedAt: at,
    outcome: "failed",
    checked: 0,
    stale: [],
    written: [],
    refused: [],
    called: [],
    agentTurns: 0,
    summary: "",
    trigger: "manual",
    recheck: { concepts: [], sentBytes: 0, waiting: 0, skippedUncommitted: 0, ignored: 0, error: "interrupted", restored: input.restored },
  };
  if (input.roundName) entry.roundName = input.roundName;
  return entry;
}

export function recheckUndoMessage(slugs: readonly string[]): string {
  return [
    `docs: undo the recheck of ${slugs.length} ${slugs.length === 1 ? "concept" : "concepts"}`,
    "",
    ...slugs.map((slug) => `- ${slug}`),
  ].join("\n") + "\n";
}
