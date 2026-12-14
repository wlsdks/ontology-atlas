import type {
  HarnessImproveKeptRow,
  HarnessImproveProposal,
  HarnessImproveState,
} from '@/shared/lib/harness-improve/tauri-harness-improve';

/** 2026-12-07, a Monday: the fixtures' weeks and times count from it. */
const FIXTURE_WEEK_MS = Date.UTC(2026, 11, 7);
const DAY_MS = 24 * 60 * 60 * 1000;

function proposalFixture(overrides: Partial<HarnessImproveProposal> = {}): HarnessImproveProposal {
  return {
    kind: 'longSession',
    triggerAtMs: FIXTURE_WEEK_MS + 3 * DAY_MS,
    netShare: 0.12,
    cost: { tokens: 1_240_000, minutes: null, share: 0.14 },
    problem: {
      count: 4,
      total: 11,
      sessions: null,
      messages: 21,
      calls: null,
      contextTokens: 334_000,
      sizeChars: null,
      tool: null,
      minutes: null,
      longestMinutes: null,
    },
    evidence: [
      { session8: '3f2a9c01', atMs: FIXTURE_WEEK_MS + 2 * DAY_MS, agent: null, figure: 41_000 },
      { session8: '9b0d77e4', atMs: FIXTURE_WEEK_MS + 3 * DAY_MS, agent: null, figure: 28_000 },
    ],
    learning: null,
    file: 'atlas-long-session.md',
    bytesAdded: 132,
    ...overrides,
  };
}

export const BIG_OUTPUT_PROPOSAL = proposalFixture({
  kind: 'bigOutput',
  netShare: 0.06,
  cost: { tokens: 410_000, minutes: null, share: 0.06 },
  problem: {
    count: 22,
    total: null,
    sessions: 6,
    messages: null,
    calls: null,
    contextTokens: null,
    sizeChars: 48_210,
    tool: 'WebFetch',
    minutes: null,
    longestMinutes: null,
  },
  evidence: [{ session8: 'c41e0a7d', atMs: FIXTURE_WEEK_MS + DAY_MS, agent: 'Explore', figure: 48_210 }],
  learning: { count: 1, total: 3, afterAtMs: FIXTURE_WEEK_MS + 4 * DAY_MS },
  file: 'atlas-big-output.md',
  bytesAdded: 118,
});

/** Ten agents' heavy commands overlapping on one Mac: two sessions over the 2-minute bar. */
export const OVERLAP_PROPOSAL = proposalFixture({
  kind: 'overlap',
  netShare: 0.09,
  cost: { tokens: null, minutes: 46.5, share: 0.09 },
  problem: {
    count: null,
    total: null,
    sessions: 7,
    messages: null,
    calls: null,
    contextTokens: null,
    sizeChars: null,
    tool: null,
    minutes: 46.5,
    longestMinutes: null,
    peak: 10,
  },
  evidence: [
    { session8: '5e71c2aa', atMs: FIXTURE_WEEK_MS + 2 * DAY_MS, agent: null, figure: 12.5, atOnce: 10 },
    { session8: '0d94b3f6', atMs: FIXTURE_WEEK_MS + 3 * DAY_MS, agent: 'general-purpose', figure: 4, atOnce: 6 },
  ],
  file: 'atlas-overlap.md',
  bytesAdded: 169,
});

/** Turns spent only waiting for a build or CI run to finish or checking whether it had. */
export const WAIT_TURNS_PROPOSAL = proposalFixture({
  kind: 'waitTurns',
  netShare: 0.21,
  cost: { tokens: 24_700_000, minutes: null, share: 0.22 },
  problem: {
    count: null,
    total: null,
    sessions: 4,
    messages: null,
    calls: null,
    contextTokens: 24_700_000,
    sizeChars: null,
    tool: null,
    minutes: null,
    longestMinutes: null,
    turns: 123,
    largest: 61,
  },
  evidence: [{ session8: '7c19e0b2', atMs: FIXTURE_WEEK_MS + DAY_MS, agent: null, figure: 61 }],
  file: 'atlas-wait-turns.md',
  bytesAdded: 123,
});

export function keptFixture(overrides: Partial<HarnessImproveKeptRow> = {}): HarnessImproveKeptRow {
  return {
    keepId: 'keep-1',
    atMs: FIXTURE_WEEK_MS - 10 * DAY_MS,
    kind: 'wideSubagent',
    file: 'atlas-wide-subagent.md',
    before: 96,
    after: null,
    watching: 6,
    verdict: null,
    edited: false,
    bytesAdded: 154,
    ...overrides,
  };
}

/** A repository checked once, with two proposals and nothing kept yet. */
export function improveStateFixture(overrides: Partial<HarnessImproveState> = {}): HarnessImproveState {
  return {
    status: { kind: 'checked', done: 0, total: 0, checkedAtMs: FIXTURE_WEEK_MS + 5 * DAY_MS },
    noticeShown: true,
    managed: false,
    proposals: [proposalFixture(), BIG_OUTPUT_PROPOSAL],
    moreCount: 0,
    badgeCount: 2,
    notices: [],
    weekly: {
      rows: [
        {
          kind: 'longSession',
          startingPoint: 38_000,
          weeks: [
            { weekAtMs: FIXTURE_WEEK_MS - 7 * DAY_MS, value: 36_000 },
            { weekAtMs: FIXTURE_WEEK_MS, value: null },
          ],
          ticks: [],
        },
      ],
      startingSessions: 12,
      weekSessions: [9, 0],
      thisWeekEarly: true,
    },
    kept: [],
    loadedBytes: 11_480,
    load: { indexBytes: 2_310, indexLines: 24, instructionBytes: 9_170, codexBytes: null },
    changeBytes: null,
    deltaBytes: null,
    read: {
      sessions: 42,
      subagents: 17,
      waitingSessions: 0,
      waitingSubagents: 0,
      skippedLongCommands: 0,
      fromAtMs: FIXTURE_WEEK_MS - 23 * DAY_MS,
      toAtMs: FIXTURE_WEEK_MS + 5 * DAY_MS,
      folders: ['~/.claude/projects/-Users-probe-storefront'],
      notes: 6,
      memoryPath: '~/.claude/projects/-Users-probe-storefront/memory',
      enabled: true,
      retention: 'd120',
      interval: 'h6',
      dismissed: [],
    },
    memoryFolders: [],
    partial: [],
    ...overrides,
  };
}
