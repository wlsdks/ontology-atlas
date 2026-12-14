import {
  harnessImproveMeasured,
  type HarnessImproveKeptRow,
  type HarnessImproveKind,
  type HarnessImproveMeasureUnit,
  type HarnessImproveProblemArgs,
  type HarnessImproveProposal,
  type HarnessImproveState,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { shareScaleMax } from '@/shared/ui/measure';

/** A kind is proposed from this share of the week (`RAISE_BAR` in `analysis/mod.rs`). */
export const RAISE_BAR = 0.02;

/** The order a board lists the seven kinds in before any share ranks them: the costliest habits first. */
export const BOARD_ORDER: readonly HarnessImproveKind[] = [
  'wideSubagent',
  'longCall',
  'overlap',
  'longSession',
  'bigOutput',
  'waitTurns',
  'repeatCommand',
];

/** What a share is a fraction of, for a kind that has not been measured yet. */
const KIND_UNIT: Readonly<Record<HarnessImproveKind, HarnessImproveMeasureUnit>> = {
  longSession: 'tokens',
  bigOutput: 'tokens',
  wideSubagent: 'tokens',
  waitTurns: 'tokens',
  repeatCommand: 'minutes',
  longCall: 'minutes',
  overlap: 'minutes',
};

/** `notProposed` is the rest when any of it is measured past the bar, `below` when none is. */
export type BoardGroupId = 'before' | 'proposals' | 'kept' | 'below' | 'notProposed';

export type BoardRow =
  | { group: 'before'; kind: HarnessImproveKind; unit: HarnessImproveMeasureUnit }
  | { group: 'proposals'; kind: HarnessImproveKind; unit: HarnessImproveMeasureUnit; rank: number; proposal: HarnessImproveProposal }
  | { group: 'kept'; kind: HarnessImproveKind; kept: HarnessImproveKeptRow }
  | { group: 'below'; kind: HarnessImproveKind; unit: HarnessImproveMeasureUnit; share: number | null };

export interface BoardGroup {
  id: BoardGroupId;
  rows: BoardRow[];
}

export interface Board {
  groups: BoardGroup[];
  /** The scale every share bar on the board is drawn on. */
  scaleMax: number;
}

/** The unit a proposal's share is a fraction of. */
export function proposalUnit(proposal: HarnessImproveProposal): HarnessImproveMeasureUnit {
  return proposal.cost.minutes !== null && proposal.cost.tokens === null ? 'minutes' : 'tokens';
}

/** The kinds a check placed elsewhere than the rest: proposed, kept or dismissed. */
function placedKinds(state: HarnessImproveState): Set<HarnessImproveKind> {
  return new Set([
    ...state.proposals.map((proposal) => proposal.kind),
    ...state.kept.map((row) => row.kind),
    ...state.read.dismissed.map((entry) => entry.kind),
  ]);
}

/**
 * The board for a state: before the first check every kind with nothing measured; after it the
 * proposals by rank, the kept changes, then every other kind by share. A dismissed kind stands on
 * no row; one measured past the bar but not proposed keeps its row, its bar past the tick.
 * O(kinds log kinds).
 */
export function improveBoard(state: HarnessImproveState): Board {
  if (state.status.checkedAtMs === null) {
    return {
      groups: [{ id: 'before', rows: BOARD_ORDER.map((kind) => ({ group: 'before', kind, unit: KIND_UNIT[kind] })) }],
      scaleMax: shareScaleMax([]),
    };
  }
  const measured = harnessImproveMeasured(state);
  const proposals: BoardRow[] = state.proposals.map((proposal, index) => ({
    group: 'proposals',
    kind: proposal.kind,
    unit: proposalUnit(proposal),
    rank: index + 1,
    proposal,
  }));
  const kept: BoardRow[] = state.kept.map((row) => ({ group: 'kept', kind: row.kind, kept: row }));
  const placed = placedKinds(state);
  const below = BOARD_ORDER.filter((kind) => !placed.has(kind))
    .map((kind) => ({ kind, share: measured?.get(kind)?.share ?? null }))
    .sort((a, b) => (b.share ?? -1) - (a.share ?? -1))
    .map<BoardRow>(({ kind, share }) => ({ group: 'below', kind, unit: measured?.get(kind)?.unit ?? KIND_UNIT[kind], share }));
  const groups: BoardGroup[] = [
    { id: 'proposals', rows: proposals },
    { id: 'kept', rows: kept },
    { id: below.some((row) => row.group === 'below' && row.share !== null && row.share >= RAISE_BAR) ? 'notProposed' : 'below', rows: below },
  ].filter((group): group is BoardGroup => group.rows.length > 0);
  const shares = [
    ...state.proposals.map((proposal) => proposal.cost.share),
    ...below.flatMap((row) => (row.group === 'below' && row.share !== null ? [row.share] : [])),
  ];
  return { groups, scaleMax: shareScaleMax(shares) };
}

/** The axis labels a board heading carries: the bar, the quarter and half where they fit, and the end. */
export function axisLabels(scaleMax: number): { at: number; bar: boolean }[] {
  const marks = [0.25, 0.5].filter((at) => at < scaleMax - 0.04);
  return [{ at: RAISE_BAR, bar: true }, ...marks.map((at) => ({ at, bar: false })), ...(marks.length === 0 ? [{ at: scaleMax, bar: false }] : [])];
}

/** The key under `facts.<kind>` of one figure in a proposal's facts strip, and its raw value. */
export interface ProposalFact {
  key: string;
  value: number;
  /** How the value reads: a count, a token count, minutes, or count of a total. */
  format: 'count' | 'tokens' | 'minutes' | 'ofTotal';
  total?: number;
}

/** Each kind's three problem facts, from the finding's own fields; a field Rust left empty is dropped. */
export function proposalFacts(kind: HarnessImproveKind, args: HarnessImproveProblemArgs): ProposalFact[] {
  const fact = (key: keyof HarnessImproveProblemArgs, format: ProposalFact['format']): ProposalFact[] => {
    const value = args[key];
    return typeof value === 'number' ? [{ key, value, format }] : [];
  };
  switch (kind) {
    case 'wideSubagent':
      return [...fact('count', 'count'), ...fact('calls', 'count'), ...fact('contextTokens', 'tokens')];
    case 'longCall':
      return [...fact('count', 'count'), ...fact('minutes', 'minutes'), ...fact('longestMinutes', 'minutes')];
    case 'overlap':
      return [...fact('sessions', 'count'), ...fact('minutes', 'minutes'), ...fact('peak', 'count')];
    case 'longSession':
      return [
        ...(args.count !== null ? [{ key: 'count', value: args.count, format: 'ofTotal' as const, total: args.total ?? undefined }] : []),
        ...fact('messages', 'count'),
        ...fact('contextTokens', 'tokens'),
      ];
    case 'bigOutput':
      return [...fact('count', 'count'), ...fact('sessions', 'count'), ...fact('sizeChars', 'count')];
    case 'waitTurns':
      return [...fact('turns', 'count'), ...fact('sessions', 'count'), ...fact('largest', 'count')];
    case 'repeatCommand':
      return [...fact('sessions', 'count'), ...fact('minutes', 'minutes')];
  }
}

/** The bytes Claude Code reads at session start before and after a Keep adds its index line. */
export function sessionStartBytes(loadedBytes: number, bytesAdded: number): { from: number; to: number } {
  return { from: loadedBytes, to: loadedBytes + bytesAdded };
}

/**
 * The board's kind measured closest to the bar from under it, for the last check's panel; null with
 * nothing measured under it. A proposed, kept or dismissed kind is not on the rows it reads.
 */
export function closestKind(state: HarnessImproveState): { kind: HarnessImproveKind; share: number } | null {
  const measured = harnessImproveMeasured(state);
  if (!measured) return null;
  const placed = placedKinds(state);
  let best: { kind: HarnessImproveKind; share: number } | null = null;
  for (const entry of measured.values()) {
    if (placed.has(entry.kind) || entry.share >= RAISE_BAR) continue;
    if (!best || entry.share > best.share) best = { kind: entry.kind, share: entry.share };
  }
  return best;
}

/** The figure a kept change is measured on before it: the starting point the proposal reads as now. */
export function figureNow(state: HarnessImproveState, kind: HarnessImproveKind): number | null {
  const row = state.weekly.rows.find((entry) => entry.kind === kind);
  if (!row) return null;
  const latest = [...row.weeks].reverse().find((week) => week.value !== null)?.value ?? null;
  return latest ?? row.startingPoint;
}

/** Distinct sessions the evidence names, of all the finding counted: the table keeps only its largest rows. */
export function evidenceSessions({ kind, evidence, problem }: HarnessImproveProposal): { count: number; total: number } {
  const count = new Set(evidence.map((row) => row.session8)).size;
  const found = kind === 'longSession' ? problem.count : problem.sessions;
  return { count, total: Math.max(count, found ?? 0) };
}

/** The option index an arrow, Home or End key moves to among `count` options, or null for any other key. */
export function boardStep(key: string, index: number, count: number): number | null {
  const last = count - 1;
  if (index < 0 || count === 0) return null;
  if (key === 'ArrowDown' || key === 'ArrowRight') return Math.min(index + 1, last);
  if (key === 'ArrowUp' || key === 'ArrowLeft') return Math.max(index - 1, 0);
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  return null;
}
