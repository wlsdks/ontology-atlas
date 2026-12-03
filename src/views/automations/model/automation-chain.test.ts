import { describe, expect, it } from "vitest";

import { type RoundCadence, type RoundRecord, nextDueAt, parseRoundState, roundFingerprint } from "@/entities/library-round";

import {
  SLOT_BLOCKS,
  chainOfRecord,
  chainPreviewKey,
  chainProblem,
  chainRecord,
  defaultChain,
  settingsOfRecord,
  type AutomationChain,
} from "./automation-chain";

const NOW = new Date("2026-12-03T10:17:00.000Z");
const CREATED = "2026-11-01T08:00:00.000Z";
const LAST = "2026-12-02T09:00:00.000Z";
const DUE = "2026-12-03T11:00:00.000Z";
const due = (cadence: RoundCadence) => nextDueAt(cadence, NOW).toISOString();

/**
 * Each stored record, and the exact JSON today's ontology or document form passed to the store when
 * it was opened and saved without a change. The builder must hand the store the same bytes.
 */
const STORED: { name: string; stored: Record<string, unknown>; formSaved: () => Record<string, unknown> }[] = [
  {
    name: "a source check that only flags",
    stored: { id: "r-mark", name: "Pages flagged", kind: "consistency", cadence: { every: "hour" }, enabled: true, createdAt: CREATED,
      nextDueAt: DUE, onStale: "mark", places: [{ kind: "vault", paths: ["wiki"] }], lastPassAt: LAST },
    formSaved: () => ({ id: "r-mark", name: "Pages flagged", kind: "consistency", cadence: { every: "hour" }, enabled: true,
      places: [{ kind: "vault", paths: ["wiki"] }], createdAt: CREATED, nextDueAt: due({ every: "hour" }), onStale: "mark", lastPassAt: LAST }),
  },
  {
    name: "a source check that redrafts the person's own documents on weekdays",
    stored: { id: "r-redraft", name: "Pages still match", kind: "consistency", cadence: { daily: "08:30", weekdaysOnly: true }, enabled: false,
      createdAt: CREATED, nextDueAt: DUE, onStale: "redraft", places: [{ kind: "vault", paths: ["sources", "wiki"], ownDocumentsOnly: true }] },
    formSaved: () => ({ id: "r-redraft", name: "Pages still match", kind: "consistency", cadence: { daily: "08:30", weekdaysOnly: true }, enabled: false,
      places: [{ kind: "vault", paths: ["sources", "wiki"], ownDocumentsOnly: true }], createdAt: CREATED,
      nextDueAt: due({ daily: "08:30", weekdaysOnly: true }), onStale: "redraft" }),
  },
  {
    name: "a service import whose stored stale action is mark",
    stored: { id: "r-slack", name: "Slack", kind: "service", cadence: { everyMinutes: 30 }, enabled: true, createdAt: CREATED, nextDueAt: DUE,
      onStale: "mark", connectorId: "c1", connectorName: "slack", query: "release notes", limit: 15,
      places: [{ kind: "vault", paths: [] }, { kind: "service", connectorId: "c1", connectorName: "slack", location: "#launch", query: "release notes" }] },
    formSaved: () => ({ id: "r-slack", name: "Slack", kind: "service", cadence: { everyMinutes: 30 }, enabled: true,
      places: [{ kind: "vault", paths: [] }, { kind: "service", connectorId: "c1", connectorName: "slack", location: "#launch", query: "release notes" }],
      createdAt: CREATED, nextDueAt: due({ everyMinutes: 30 }), onStale: "mark", connectorId: "c1", connectorName: "slack", query: "release notes", limit: 15 }),
  },
  {
    name: "a service import that redrafts",
    stored: { id: "r-notion", name: "Notion", kind: "service", cadence: { every: "6h" }, enabled: true, createdAt: CREATED, nextDueAt: DUE,
      onStale: "redraft", connectorId: "c2", connectorName: "notion", query: "", limit: 20,
      places: [{ kind: "vault", paths: ["sources"] }, { kind: "service", connectorId: "c2", connectorName: "notion" }], lastPassAt: LAST },
    formSaved: () => ({ id: "r-notion", name: "Notion", kind: "service", cadence: { every: "6h" }, enabled: true,
      places: [{ kind: "vault", paths: ["sources"] }, { kind: "service", connectorId: "c2", connectorName: "notion" }],
      createdAt: CREATED, nextDueAt: due({ every: "6h" }), onStale: "redraft", lastPassAt: LAST, connectorId: "c2", connectorName: "notion", query: "", limit: 20 }),
  },
  {
    // The form wrote the default limit into a record that had none, which changed its fingerprint;
    // the builder keeps the limit absent, so this record still runs here without a new allow.
    name: "a legacy service record without places or limit",
    stored: { id: "r-legacy", name: "Confluence", kind: "service", cadence: { every: "hour" }, enabled: true, createdAt: CREATED, nextDueAt: DUE,
      onStale: "redraft", connectorId: "c3", connectorName: "confluence", query: "ENG pages" },
    formSaved: () => ({ id: "r-legacy", name: "Confluence", kind: "service", cadence: { every: "hour" }, enabled: true,
      places: [{ kind: "vault", paths: [] }, { kind: "service", connectorId: "c3", connectorName: "confluence", query: "ENG pages" }],
      createdAt: CREATED, nextDueAt: due({ every: "hour" }), onStale: "redraft", connectorId: "c3", connectorName: "confluence", query: "ENG pages" }),
  },
  {
    name: "a legacy source check without places",
    stored: { id: "r-old", name: "Old check", kind: "consistency", cadence: { every: "6h" }, enabled: true, createdAt: CREATED, nextDueAt: DUE, onStale: "mark" },
    formSaved: () => ({ id: "r-old", name: "Old check", kind: "consistency", cadence: { every: "6h" }, enabled: true,
      places: [{ kind: "vault", paths: [] }], createdAt: CREATED, nextDueAt: due({ every: "6h" }), onStale: "mark" }),
  },
  {
    name: "an ontology review with a focus",
    stored: { id: "r-review", name: "Evidence gaps", kind: "ontology", cadence: { every: "6h" }, enabled: true, createdAt: CREATED, nextDueAt: DUE,
      query: "Evidence links", lastPassAt: LAST },
    formSaved: () => ({ id: "r-review", name: "Evidence gaps", kind: "ontology", cadence: { every: "6h" }, enabled: true, query: "Evidence links",
      createdAt: CREATED, nextDueAt: due({ every: "6h" }), lastPassAt: LAST }),
  },
  {
    name: "a recheck",
    stored: { id: "r-recheck", name: "Recheck changed concepts", kind: "recheck", cadence: { daily: "09:00", weekdaysOnly: false }, enabled: true,
      createdAt: CREATED, nextDueAt: DUE, query: "", limit: 12 },
    formSaved: () => ({ id: "r-recheck", name: "Recheck changed concepts", kind: "recheck", cadence: { daily: "09:00", weekdaysOnly: false }, enabled: true,
      query: "", createdAt: CREATED, nextDueAt: due({ daily: "09:00", weekdaysOnly: false }), limit: 12 }),
  },
];

function readStored(stored: Record<string, unknown>): RoundRecord {
  const parsed = parseRoundState(JSON.stringify({ v: 1, rounds: [stored] }));
  if (parsed.status !== "ok") throw new Error("fixture did not parse");
  return parsed.state.rounds[0]!;
}

describe("re-saving a record through its chain", () => {
  it.each(STORED)("$name writes the bytes the form wrote and keeps its fingerprint", ({ stored, formSaved }) => {
    const round = readStored(stored);
    const lane = round.kind === "ontology" || round.kind === "recheck" ? "ontology" : "documents";
    const saved = chainRecord({ chain: chainOfRecord(round), settings: settingsOfRecord(round, lane), round, name: round.name, now: NOW });
    expect(JSON.stringify(saved)).toBe(JSON.stringify(formSaved()));
    expect(roundFingerprint(saved!)).toBe(roundFingerprint(round));
  });
});

describe("new automations", () => {
  it("save the record the forms saved for the same choices", () => {
    const record = (chain: AutomationChain, lane: "ontology" | "documents", name: string) => {
      const saved = chainRecord({ chain, settings: settingsOfRecord(null, lane), round: null, name, now: NOW })!;
      const { id, ...rest } = saved;
      expect(id).toMatch(/\S/);
      return JSON.stringify(rest);
    };
    expect(record(defaultChain("ontology"), "ontology", "Ontology check")).toBe(JSON.stringify({ name: "Ontology check", kind: "ontology",
      cadence: { every: "6h" }, enabled: true, query: "", createdAt: NOW.toISOString(), nextDueAt: due({ every: "6h" }) }));
    expect(record({ when: "schedule", do: "checkSources", then: "writeDraft" }, "documents", "Source consistency")).toBe(JSON.stringify({
      name: "Source consistency", kind: "consistency", cadence: { every: "hour" }, enabled: true, places: [{ kind: "vault", paths: [] }],
      createdAt: NOW.toISOString(), nextDueAt: due({ every: "hour" }), onStale: "redraft" }));
  });

  it("start each lane on a chain that saves as it stands", () => {
    for (const lane of ["ontology", "documents"] as const) {
      expect(chainProblem(defaultChain(lane), settingsOfRecord(null, lane), true)).toBeNull();
    }
  });
});

describe("the closed vocabulary", () => {
  const settings = { ...settingsOfRecord(null, "documents"), services: [{ key: "k", connectorId: "c1", connectorName: "slack", location: "", query: "" }] };
  const pairs = SLOT_BLOCKS.do.flatMap((step) => SLOT_BLOCKS.then.map((then) => ({ step, then })));

  it("saves exactly five of the twelve Do → Then pairs, each with its own sentence", () => {
    expect(pairs).toHaveLength(12);
    const saving = pairs.filter(({ step, then }) => chainProblem({ when: "schedule", do: step, then }, settings, true) === null);
    expect(saving.map(({ step, then }) => `${step}>${then}`).sort()).toEqual([
      "checkSources>leaveForReview", "checkSources>writeDraft", "importService>writeDraft", "recheckConcepts>markAccurate", "reviewOntology>leaveForReview",
    ]);
    const sentences = saving.map(({ step, then }) => chainPreviewKey({ when: "schedule", do: step, then }));
    expect(new Set(sentences).size).toBe(5);
    expect(sentences).not.toContain(null);
  });

  it("names both blocks of every other pair and builds no record for it", () => {
    for (const { step, then } of pairs) {
      const chain = { when: "schedule", do: step, then } as const;
      if (chainProblem(chain, settings, true) === null) continue;
      expect(chainProblem(chain, settings, true)).toEqual({ kind: "follow", step, then });
      expect(chainRecord({ chain, settings, round: null, name: "x", now: NOW })).toBeNull();
      expect(chainPreviewKey(chain)).toBeNull();
    }
  });

  it("asks for a service before an import saves", () => {
    expect(chainProblem({ when: "schedule", do: "importService", then: "writeDraft" }, { ...settings, services: [] }, true)).toEqual({ kind: "noService" });
  });

  it("refuses a recheck outside a Git repository while its record stays the one Atlas runs", () => {
    const chain = { when: "schedule", do: "recheckConcepts", then: "markAccurate" } as const;
    expect(chainProblem(chain, settings, false)).toEqual({ kind: "noGit" });
    expect(chainProblem(chain, settings, null)).toBeNull();
    expect(chainRecord({ chain, settings, round: null, name: "x", now: NOW })).not.toBeNull();
  });
});
