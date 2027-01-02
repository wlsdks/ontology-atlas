import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { MeetingTable } from "./meeting-brief-fixture";

/**
 * What `organization_overview` answers for the crate's committed English fixture folder
 * (`src-tauri/crates/organization-documents/tests/fixtures/folder`) on 2026-11-25, as the crate
 * printed it. Regenerate it from the crate whenever the overview's shape changes.
 */
export const FIXTURE_OVERVIEW = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixture-overview.json"), "utf8")) as OrganizationOverviewJson;

export type OrganizationOverviewJson = {
  documents: Array<{ slug: string; type: string; title: string; summary: string; relations: Array<{ says: string; one: boolean; answers: Array<{ answer: string; to: string | null; standing: boolean; retired: string | null; claims: Array<Record<string, unknown>>; claimIds?: string[]; ruling?: { claims: string[]; on: string } }> }>; openQuestions: Array<{ text: string; ask: string | null }>; hasReading: boolean }>;
  accountsDiffer: Array<{ slug: string; says: string; between: string[] }>;
  paperOutOfDate: Array<{ slug: string; says: string; paper: string; now: string[]; why: string }>;
  sourcesUnread: string[];
  [key: string]: unknown;
};

/** What `organization_chart` answers for the same fixture folder on the same day: the crate's golden file. */
export const FIXTURE_CHART = JSON.parse(readFileSync(
  path.resolve(import.meta.dirname, "../../../src-tauri/crates/organization-documents/tests/fixtures/organization-chart.json"),
  "utf8",
)) as OrganizationChartJson;

/**
 * What `organization_report` answers for the same fixture folder on the same day: the crate's
 * golden file. No field of it can hold a speaker, a spoken quote or a spoken claim's file.
 */
export const FIXTURE_REPORT = JSON.parse(readFileSync(
  path.resolve(import.meta.dirname, "../../../src-tauri/crates/organization-documents/tests/fixtures/organization-report.json"),
  "utf8",
)) as OrganizationReportJson;

type ReportSideJson = {
  answer: string | null; to: string | null; retired: string | null;
  written: Array<{ when: string; source: string | null; quote: string; quoteChecked: boolean }>;
  writtenMore: number; said: { count: number; latest: string } | null; seen: { count: number; latest: string } | null;
};
type ReportFindingJson = { slug: string; title: string; type: string; says: string; paper: ReportSideJson[]; practice: ReportSideJson[] };
export type OrganizationReportJson = {
  basis: { sources: number; claims: number; from: string | null; to: string | null };
  measures: Array<{ goal: ChartRef; name: string | null; verdict: string; written: ReportSideJson["written"]; [key: string]: unknown }>;
  paperAndPractice: ReportFindingJson[];
  moreThanOneAnswer: ReportFindingJson[];
  heldByNoOne: Array<{ slug: string; title: string; type: string; hold: string }>;
  goalsPull: Array<{ goal: ChartRef; against: ChartRef; wantedBy: ChartRef[]; wantedBySpokenOnly: number; againstWantedBy: ChartRef[]; againstWantedBySpokenOnly: number }>;
  notKnown: Array<{ slug: string; title: string; type: string; says: string }>;
  pastDue: Array<{ slug: string; title: string; promisedBy: ChartRef | null; due: string; daysLate: number }>;
  leftOut: { spoken: number; secondhand: number; openQuestions: number; readings: number; measuresWithoutValue: number };
};

const GOLDEN = (name: string) => JSON.parse(readFileSync(
  path.resolve(import.meta.dirname, `../../../src-tauri/crates/organization-documents/tests/fixtures/${name}`),
  "utf8",
));

/** One deliverable as `organization_deliverables` answers it; the screen's fields are typed in the app. */
export type DeliverableJson = { path: string; type: string | null; title: string | null; sections: Array<{ heading: string; states: boolean; lines: Array<Record<string, unknown>> }>; [key: string]: unknown };
export type DeliverablesTable = { items: Array<{ path: string; [key: string]: unknown }>; documents: Record<string, DeliverableJson> };

/**
 * What `organization_deliverables` answers for the fixture folder
 * on the same day: the crate's golden files, one weekly update with every kind of line, a note to
 * the product team that breaks its shape, and a scope.
 */
export const FIXTURE_DELIVERABLES: DeliverablesTable = {
  items: GOLDEN("deliverables.json").items,
  documents: Object.fromEntries(["2026-11-25-weekly", "2026-11-22-field-note", "2026-11-20-scope"].map((name) => {
    const document = GOLDEN(`deliverable-${name}.json`) as DeliverableJson;
    return [document.path, document];
  })),
};

/**
 * What `organization_measures` answers for the crate's measures fixture folder on 2026-12-20: its
 * golden file, which between its goals gives every verdict and every caution, and a goal without a
 * measure.
 */
export const FIXTURE_MEASURES = GOLDEN("organization-measures.json") as OrganizationMeasuresJson;

export type OrganizationMeasuresJson = {
  goals: Array<{ slug: string; title: string; measures: Array<{ name: string; verdict: { kind: string; reading?: number }; readings: Array<{ quote: string; source: string; [key: string]: unknown }>; [key: string]: unknown }> }>;
  goalsWithout: Array<{ slug: string; title: string }>;
};

/**
 * What `organization_flow` answers for the crate's flow fixture folder on 2026-12-10: its golden
 * file, a process with a manual's five steps and an observed three, a process with one account,
 * and a work with no steps.
 */
export const FIXTURE_FLOW = GOLDEN("organization-flow.json") as OrganizationFlowJson;

export type OrganizationFlowJson = {
  processes: Array<{ slug: string; title: string; steps: Array<{ slug: string; layer: number; onlyWritten: boolean; [key: string]: unknown }>; arrows: Array<{ from: string; to: string; bases: string[]; [key: string]: unknown }>; [key: string]: unknown }>;
  withoutSteps: Array<{ slug: string; title: string }>;
};

/**
 * What `organization_today` and `organization_certainty` answer for the crate's Today fixture
 * folder (`tests/fixtures/today-folder`) on 2026-12-10, for a person who last looked on 2026-12-01
 * in the engineer's seat: its golden files, which hold every kind of risk, a promise past due, due
 * tomorrow and due in three days, and six open questions of which four are listed.
 */
export const FIXTURE_TODAY = GOLDEN("organization-today.json") as OrganizationTodayJson;
const FIXTURE_CERTAINTY = GOLDEN("organization-certainty.json") as OrganizationCertaintyJson;

type TodayRef = { slug: string; title: string };
export type OrganizationTodayJson = {
  today: string;
  seat: TodayRef | null;
  risks: Array<{ kind: string; about: TodayRef[]; reasons: Array<{ slug: string; says: string; answer: string | null; to: string | null; step: string | null }>; ask: TodayRef[]; [key: string]: unknown }>;
  promises: Array<{ commitment: TodayRef; due: string | null; mine: string | null; [key: string]: unknown }>;
  new: { since: string | null; fromFirstRead: boolean; answers: Array<{ document: TodayRef; says: string; step: string; arrived: string; [key: string]: unknown }>; total: number; everyAnswerNew: boolean };
  toAsk: { questions: Array<{ document: TodayRef; text: string; ask: TodayRef | null; onRisk: boolean }>; total: number; bySeat: Array<{ seat: TodayRef; count: number }> };
  calm: { nextDays: Array<Record<string, unknown>> } | null;
  [key: string]: unknown;
};
export type OrganizationCertaintyJson = {
  today: string;
  windowDays: number;
  answers: Array<{ slug: string; says: string; answer: string; to: string | null; step: string; [key: string]: unknown }>;
};

/**
 * What `organization_map` answers for the same fixture folder on the same day, nothing held: the
 * app's own answer (`fixture-map.json`, held equal to `place` by the map's Rust test; run that test
 * with `ATLAS_WRITE_FIXTURE_MAP=1` to rewrite it). The bridge keeps every `held` position as the
 * command does, places a document the answer does not hold (one made by hand) on a ring in slug
 * order, and counts each document's lines.
 */
const FIXTURE_MAP = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixture-map.json"), "utf8")) as {
  documents: MapNodeJson[];
  links: MapLinkJson[];
  extent: MapExtentJson;
};
/** The answer as a graph without its counts of lines, which the bridge counts at every read so a line drawn by hand counts. */
export const FIXTURE_MAP_GRAPH: OrganizationMapGraphJson = {
  nodes: FIXTURE_MAP.documents.map((document) => {
    const node = { ...document };
    delete node.degree;
    return node;
  }),
  links: FIXTURE_MAP.links,
  extent: FIXTURE_MAP.extent,
};

type MapUnitJson = { parent: string | null; subtree: Record<string, number>; differs: number; notKnown: number; pastDue: number };
type MapNodeJson = {
  slug: string; type: string; title: string; home: string | null; notKnown: string[]; pastDue: boolean;
  x?: number; y?: number; degree?: number; titleSide?: "right" | "left" | "below"; family?: string | null; unit?: MapUnitJson;
};
type MapLinkJson = { from: string; says: string; to: string; bases: string[]; differs: boolean };
type MapExtentJson = { minX: number; minY: number; maxX: number; maxY: number };
export type OrganizationMapGraphJson = { nodes: MapNodeJson[]; links: MapLinkJson[]; extent?: MapExtentJson; sheet?: unknown };

type ChartRef = { slug: string; title: string };
type ChartHoldingJson = { slug: string; title: string; short: string; type: string; hold: string; differs: boolean; others: ChartRef[]; paperOnly: ChartRef[] };
export type ChartSeatJson = {
  slug: string; title: string; unit: string | null; holder: string | null; ended: string | null; holds: ChartHoldingJson[];
  ask: number; differ: number; pastDue: { count: number; daysLate: number } | null;
  promises: Array<{ slug: string; title: string; to: ChartRef | null; due: string | null; pastDue: boolean; daysLate: number }>;
};
export type ChartUnitJson = {
  slug: string; title: string; partOf: string | null; partOfDiffers: boolean; ended: string | null; holds: ChartHoldingJson[];
  seats: number; differ: number; pastDue: number;
};
export type OrganizationChartJson = {
  units: ChartUnitJson[];
  seats: ChartSeatJson[];
  goals: Array<{ slug: string; title: string; wantedBy: Array<{ who: ChartRef; secondhandOnly: boolean }>; opposedBy: Array<{ who: ChartRef; secondhandOnly: boolean }>; pullsAgainst: ChartRef[]; differs: boolean; tension: boolean }>;
  heldByNoOne: ChartHoldingJson[];
};

/** One ruling as `organization_rule` answers it: what identifies each claim it ruled out, and the date. */
export type Ruling = { claims: string[]; on: string };

export type OrganizationBridgeWindow = {
  __organization: {
    overview: OrganizationOverviewJson;
    logged: Array<{ sources: string[]; writer: string }>;
    /** While true, every `organization_overview` read fails, however often the page reads. */
    readsFail: boolean;
    /** The folder of every `organization_overview` read, in order. */
    overviewReads: string[];
    restored: Array<{ slug: string } & Ruling>;
    /** What `organization_meeting_brief` assembles its answers from. */
    meeting: MeetingTable;
    /** The room of every `organization_meeting_brief` read, in order. */
    meetingReads: string[][];
    /** What `organization_chart` answers. */
    chart: OrganizationChartJson;
    /** What `organization_report` answers. */
    report: OrganizationReportJson;
    /** What the two deliverable commands answer. */
    deliverables: DeliverablesTable;
    /** Every command the page invoked, in order. */
    commands: string[];
    /** What `organization_map` lays out: the graph, its positions where it carries them. */
    mapGraph: OrganizationMapGraphJson;
    /** What `organization_measures` answers. */
    measures: OrganizationMeasuresJson;
    /** While true, every `organization_measures` read fails. */
    measuresFail: boolean;
    /** What `organization_flow` answers. */
    flow: OrganizationFlowJson;
    /** What `organization_today` answers. */
    today: OrganizationTodayJson;
    /** The `since` and `seat` of every `organization_today` read, in order. */
    todayReads: Array<{ since: string | null; seat: string | null }>;
    /** What `organization_certainty` answers. */
    certainty: OrganizationCertaintyJson;
    /** Every hand write the page made, in order, and whether its Undo has run. */
    handWrites: Array<{ command: string; args: Record<string, unknown>; key: string; undone: boolean }>;
    /** While true, `organization_undo_hand_write` refuses as the crate does when a file changed since. */
    undoRefused: boolean;
  };
};

export interface OrganizationBridgeOptions {
  readsFail?: boolean;
  meeting?: MeetingTable;
  /** Defaults to the crate's golden chart of the fixture folder. */
  chart?: OrganizationChartJson;
  /** Defaults to the crate's golden report of the fixture folder. */
  report?: OrganizationReportJson;
  /** Defaults to the crate's golden graph of the fixture folder. */
  mapGraph?: OrganizationMapGraphJson;
  /** Defaults to the crate's golden deliverables of the fixture folder. */
  deliverables?: DeliverablesTable;
  /** Defaults to the crate's golden measures of its measures fixture folder. */
  measures?: OrganizationMeasuresJson;
  /** Every `organization_measures` read fails. */
  measuresFail?: boolean;
  /** Defaults to the crate's golden flow of its flow fixture folder. */
  flow?: OrganizationFlowJson;
  /** Defaults to the crate's golden Today of its Today fixture folder. */
  today?: OrganizationTodayJson;
  /** Defaults to the crate's golden certainty of its Today fixture folder. */
  certainty?: OrganizationCertaintyJson;
  /**
   * Answer `sourcesUnread` from the files the desktop fake holds under `sources/` at each read, as
   * the crate does for a folder with no documents to cite them.
   */
  unreadFromFolder?: boolean;
}

/**
 * Answers the organization commands from `window.__organization.overview`, which a spec may
 * replace while a turn runs, as the agent's writes would change the folder. Claims are numbered
 * in document order, which is what identifies them here. A ruling marks the other standing answers'
 * claims ruled out, drops the place from `accountsDiffer`, and answers those claims; a restore
 * clears exactly the claims it names that carry its date, and puts the place back when two
 * answers stand again. A meeting brief is assembled for the room asked from `meeting`: its seats in
 * the order given, the places between them once the room holds every seat a place names, and those
 * places taken out of each seat's "could settle", as the command takes them out.
 */
export async function stubOrganizationBridge(page: Page, overview: OrganizationOverviewJson, options: OrganizationBridgeOptions = {}): Promise<void> {
  await page.addInitScript(({ initial, readsFail, meeting, chart, report, deliverables, unreadFromFolder, mapGraph, measures, measuresFail, flow, todayAnswer, certainty }) => {
    const target = window as unknown as OrganizationBridgeWindow & {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __desktopFake?: { list(root: string): string[] | null };
    };
    target.__organization = { overview: initial, logged: [], readsFail, overviewReads: [], restored: [], meeting, meetingReads: [], chart, report, deliverables, commands: [], mapGraph, measures, measuresFail, handWrites: [], undoRefused: false, flow, today: todayAnswer, todayReads: [], certainty };
    /*
     * The shape's linking relations (`shape.rs` `RELATIONS`, the rows whose answer is a document):
     * what `organization_relation_choices` answers, in the table's order.
     */
    const UNIT_OR_ROLE = ["unit", "role"];
    const LINKS: Array<[string, string, string[]]> = [
      ["unit", "part_of", ["unit"]], ["role", "in", ["unit"]], ["role", "reports_to", ["role"]],
      ["system", "owned_by", UNIT_OR_ROLE], ["system", "access_granted_by", UNIT_OR_ROLE],
      ["work", "done_by", UNIT_OR_ROLE], ["work", "uses", ["system"]], ["work", "needs", ["decision"]],
      ["work", "part_of", ["work"]], ["work", "then", ["work"]],
      ["decision", "decided_by", UNIT_OR_ROLE], ["decision", "about", ["work", "system", "goal"]],
      ["commitment", "promised_by", UNIT_OR_ROLE], ["commitment", "promised_to", UNIT_OR_ROLE],
      ["commitment", "about", ["system", "work", "decision", "goal"]],
      ["goal", "wanted_by", UNIT_OR_ROLE], ["goal", "opposed_by", UNIT_OR_ROLE], ["goal", "pulls_against", ["goal"]],
      ["goal", "changes", ["work"]],
    ];
    const FOLDERS: Record<string, string> = { unit: "units", role: "roles", system: "systems", work: "work", decision: "decisions", commitment: "commitments", goal: "goals" };
    const refuse = (reason: string) => new Promise((_, reject) => setTimeout(() => reject(reason), 40));
    /** A hand write's receipt names its first file; Undo finds the write by it. */
    const receiptKey = (receipt: { created: Array<{ path: string }> }) => receipt.created[0]?.path ?? "";
    type Claim = { ruledOut?: unknown };
    type Answer = OrganizationOverviewJson["documents"][number]["relations"][number]["answers"][number];
    /** Each claim of a document with its number, its answer and its relation. */
    const numbered = (document: OrganizationOverviewJson["documents"][number]) => {
      const rows: Array<{ id: string; claim: Claim; answer: Answer; says: string }> = [];
      for (const relation of document.relations) {
        for (const answer of relation.answers) for (const claim of answer.claims) rows.push({ id: `claim-${rows.length}`, claim: claim as Claim, answer, says: relation.says });
      }
      return rows;
    };
    const differed = new Map<string, OrganizationOverviewJson["accountsDiffer"][number]>();
    /** Per document, the lines its last ruled-out answer drew. */
    const undrawn = new Map<string, MapLinkJson[]>();
    const internals = target.__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const later = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 40));
    internals.invoke = (command, args = {}) => {
      const state = target.__organization;
      state.commands.push(command);
      if (command === "organization_meeting_brief") {
        const asked = args.room as string[];
        state.meetingReads.push(asked);
        const table = state.meeting;
        const room = asked.filter((slug) => table.seats.some((seat) => seat.slug === slug));
        const betweenThem = room.length < 2 ? [] : table.between.filter((row) => row.seats.every((slug) => room.includes(slug))).map((row) => row.place);
        const between = (slug: string, says: string) => betweenThem.some((place) => place.slug === slug && place.says === says);
        const people = room.map((slug) => {
          const person = table.people[slug];
          return { ...person, couldSettle: person.couldSettle.filter((settle) => !between(settle.slug, settle.says)) };
        });
        return later(structuredClone({ seats: table.seats, room, betweenThem, people }));
      }
      if (command === "organization_chart") return later(structuredClone(state.chart));
      if (command === "organization_map") {
        const graph = state.mapGraph;
        const held = new Map((args.held as Array<{ slug: string; x: number; y: number }>).map((position) => [position.slug, position]));
        const degree = new Map<string, number>();
        for (const link of graph.links) for (const end of [link.from, link.to]) degree.set(end, (degree.get(end) ?? 0) + 1);
        const ring = 40 * Math.max(3, graph.nodes.length);
        const documents = [...graph.nodes].sort((a, b) => (a.slug < b.slug ? -1 : 1)).map((node, index, all) => {
          const angle = (index / all.length) * Math.PI * 2;
          const kept = held.get(node.slug);
          const x = kept?.x ?? node.x ?? Math.cos(angle) * ring / Math.PI;
          const y = kept?.y ?? node.y ?? Math.sin(angle) * ring / Math.PI;
          return { ...node, x, y, degree: node.degree ?? degree.get(node.slug) ?? 0, titleSide: node.titleSide ?? "right" };
        });
        return later({ documents, links: structuredClone(graph.links), extent: graph.extent ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 }, sheet: graph.sheet ?? null });
      }
      if (command === "organization_map_find") {
        // The name matcher's ladder as far as Latin titles reach it: the whole title, a prefix, a part.
        const query = String(args.query).trim().toLowerCase();
        const candidates = args.documents as Array<{ slug: string; title: string }>;
        if (!query) return later([]);
        const scored = candidates.flatMap((candidate, index) => {
          const title = candidate.title.toLowerCase();
          const score = title === query ? 7 : title.startsWith(query) ? 6 : title.includes(query) ? 5 : 0;
          return score ? [{ slug: candidate.slug, score, length: candidate.title.length, index }] : [];
        });
        scored.sort((a, b) => b.score - a.score || a.length - b.length || a.index - b.index);
        return later(scored.slice(0, 8).map(({ slug, score }) => ({ slug, score })));
      }
      if (command === "organization_map_ways") {
        // Every shortest way over the graph's links, undirected, at most six hops and eight ways,
        // the weakest basis best first, then slug order; parallel links are one hop on the stronger.
        // `apartFromChart` leaves out the links between units while another way is short enough.
        const { from, to, apartFromChart } = args as { from: string; to: string; apartFromChart?: boolean };
        const graph = state.mapGraph;
        const known = new Set(graph.nodes.map((node) => node.slug));
        for (const end of [from, to]) if (!known.has(end)) return refuse(`organization-way-unknown-end: ${end}`);
        if (from === to) return later({ ways: [], more: false, none: null });
        const RANK: Record<string, number> = { seen: 0, written: 1, said: 2 };
        const rankOf = (link: MapLinkJson) => Math.min(3, ...link.bases.map((basis) => RANK[basis] ?? 3));
        const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);
        const kindOf = new Map(graph.nodes.map((node) => [node.slug, node.type]));
        const isOfChart = (link: MapLinkJson) => kindOf.get(link.from) === "unit" && kindOf.get(link.to) === "unit";
        const reachOver = (links: MapLinkJson[]) => {
          const best = new Map<string, MapLinkJson>();
          for (const link of links) {
            const key = pairKey(link.from, link.to);
            const held = best.get(key);
            if (!held || rankOf(link) < rankOf(held)) best.set(key, link);
          }
          const next = new Map<string, string[]>();
          for (const link of best.values()) {
            next.set(link.from, [...(next.get(link.from) ?? []), link.to]);
            next.set(link.to, [...(next.get(link.to) ?? []), link.from]);
          }
          for (const list of next.values()) list.sort();
          const distance = (start: string) => {
            const hops = new Map([[start, 0]]);
            const queue = [start];
            while (queue.length) {
              const at = queue.shift()!;
              for (const neighbour of next.get(at) ?? []) if (!hops.has(neighbour)) { hops.set(neighbour, hops.get(at)! + 1); queue.push(neighbour); }
            }
            return hops;
          };
          return { best, next, distance };
        };
        const apart = apartFromChart ? reachOver(graph.links.filter((link) => !isOfChart(link))) : null;
        const { best, next, distance } = apart && (apart.distance(from).get(to) ?? 7) <= 6 ? apart : reachOver(graph.links);
        const ahead = distance(from);
        const behind = distance(to);
        const length = ahead.get(to);
        if (length === undefined || length > 6) {
          // The document nearest each end other than itself: fewest hops, a unit, then a role, then slug.
          const typeRank = (slug: string) => ({ unit: 0, role: 1 } as Record<string, number>)[graph.nodes.find((node) => node.slug === slug)!.type] ?? 2;
          const nearest = (end: string) => [...distance(end)].filter(([slug]) => slug !== end)
            .sort(([a, hopsA], [b, hopsB]) => hopsA - hopsB || typeRank(a) - typeRank(b) || (a < b ? -1 : 1))[0]?.[0] ?? end;
          const pair = [nearest(from), nearest(to)];
          const named = length === undefined && (pair[0] !== from || pair[1] !== to) ? pair : null;
          return later({ ways: [], more: false, none: { beyond: length !== undefined, nearest: named } });
        }
        const paths: string[][] = [];
        const walk = (path: string[]) => {
          const at = path[path.length - 1];
          if (at === to) { paths.push(path); return; }
          for (const neighbour of next.get(at) ?? []) if (ahead.get(neighbour) === path.length && behind.get(neighbour) === length - path.length) walk([...path, neighbour]);
        };
        walk([from]);
        const hopsOf = (path: string[]) => path.slice(1).map((slug, index) => {
          const link = best.get(pairKey(path[index], slug))!;
          const rank = rankOf(link);
          return { from: path[index], to: slug, says: link.says, forward: link.from === path[index], basis: (["seen", "written", "said"][rank] ?? null), differs: link.differs, rank };
        });
        const ways = paths.map((path) => {
          const hops = hopsOf(path);
          const weakest = Math.max(...hops.map((hop) => hop.rank));
          return { path, weakest, hops: hops.map(({ rank: _rank, ...hop }) => hop) };
        }).sort((a, b) => a.weakest - b.weakest || (a.path.join("\u0000") < b.path.join("\u0000") ? -1 : 1));
        return later({
          ways: ways.slice(0, 8).map(({ hops, weakest }) => ({ hops, weakest: ["seen", "written", "said"][weakest] ?? null })),
          more: ways.length > 8,
          none: null,
        });
      }
      if (command === "organization_relation_choices") {
        return later(LINKS.filter(([subject, , objects]) => subject === args.fromType && objects.includes(String(args.toType))).map(([, says]) => says));
      }
      if (command === "organization_add_document") {
        const { type, title, today } = args as Record<string, string>;
        const shown = title.trim();
        if (!shown) return refuse("organization-hand-title: empty");
        const taken = state.mapGraph.nodes.find((node) => node.type === type && node.title.toLowerCase() === shown.toLowerCase());
        if (taken) return refuse(`organization-hand-title-taken: ${taken.slug}`);
        const words = shown.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu);
        const stem = `organization/${FOLDERS[type]}/${words ? words.join("-") : `${type}-${today}`}`;
        let slug = stem;
        for (let n = 2; state.mapGraph.nodes.some((node) => node.slug === slug); n += 1) slug = `${stem}-${n}`;
        state.mapGraph = { ...state.mapGraph, nodes: [...state.mapGraph.nodes, { slug, type, title: shown, home: null, notKnown: [], pastDue: false }] };
        state.overview = { ...state.overview, documents: [...state.overview.documents, { slug, type, title: shown, summary: shown, relations: [], openQuestions: [], hasReading: false }] };
        const receipt = { created: [{ path: `${slug}.md`, version: `v${state.handWrites.length + 1}` }], changed: [] };
        state.handWrites.push({ command, args, key: receiptKey(receipt), undone: false });
        return later({ slug, receipt });
      }
      if (command === "organization_add_relation") {
        const { from, says, to, basis, by, when } = args as Record<string, string | null>;
        if (says === "state") {
          // As the crate's `close_promise`: an open promise only; once closed it leaves Today with its risks.
          const open = state.today.promises.some((promise) => promise.commitment.slug === from);
          if (!open) return refuse("organization-hand-already-closed: done");
          const receipt = {
            created: [{ path: `sources/notes/${when}-1.md`, version: `v${state.handWrites.length + 1}` }],
            changed: [{ path: `${from}.md`, version: `v${state.handWrites.length + 1}`, at: 0, written: "", replaced: "" }],
          };
          state.handWrites.push({ command, args: { ...args, before: { today: state.today, overview: state.overview } }, key: receiptKey(receipt), undone: false });
          state.today = {
            ...state.today,
            promises: state.today.promises.filter((promise) => promise.commitment.slug !== from),
            risks: state.today.risks.filter((risk) => risk.about[0]?.slug !== from),
          };
          const answer = { answer: to!, to: null, standing: true, retired: null, claims: [], claimIds: [] };
          state.overview = {
            ...state.overview,
            pastDue: (state.overview.pastDue as Array<{ slug: string }>).filter((row) => row.slug !== from),
            documents: state.overview.documents.map((document) => document.slug !== from ? document : {
              ...document,
              relations: document.relations.map((relation) => (relation.says === "state" ? { ...relation, answers: [answer] } : relation)),
            }),
          };
          return later({ note: receipt.created[0]!.path, receipt });
        }
        if (from === to) return refuse("organization-hand-same");
        if (basis === "written") return refuse("organization-hand-written-by-hand");
        if ((basis === "said") !== Boolean(by)) return refuse(`organization-hand-speaker: ${by ?? ""}`);
        const ends = [from, to].map((slug) => state.mapGraph.nodes.find((node) => node.slug === slug));
        if (!ends[0] || !ends[1]) return refuse(`organization-hand-not-a-document: ${ends[0] ? to : from}`);
        const allowed = LINKS.some(([subject, name, objects]) => subject === ends[0]!.type && name === says && objects.includes(ends[1]!.type));
        if (!allowed) return refuse(`organization-hand-relation: ${says}`);
        const notes = state.handWrites.filter((write) => write.command === command).length;
        const note = `sources/notes/${when}-${notes + 1}.md`;
        state.mapGraph = { ...state.mapGraph, links: [...state.mapGraph.links, { from: from!, says: says!, to: to!, bases: [basis!], differs: false }] };
        const receipt = {
          created: [{ path: note, version: `v${state.handWrites.length + 1}` }],
          changed: [{ path: `${from}.md`, version: `v${state.handWrites.length + 1}`, at: 0, written: "", replaced: "" }],
        };
        state.handWrites.push({ command, args, key: receiptKey(receipt), undone: false });
        return later({ note, receipt });
      }
      if (command === "organization_add_reading") {
        // As the crate's `new_reading` refuses and writes for the cases a journey takes: a value that
        // is not a plain number, a basis no hand gives, a goal the folder has not; the reading joins
        // the measure of its name, or makes one with this reading alone.
        const { goal, name, value, basis, by, when, sample, sentence } = args as Record<string, string | null>;
        if (!/^-?\d+(\.\d+)?$/u.test(String(value))) return refuse(`organization-hand-not-a-number: ${value}`);
        if (basis === "written") return refuse("organization-hand-written-by-hand");
        if ((basis === "said") !== Boolean(by)) return refuse(`organization-hand-speaker: ${by ?? ""}`);
        const measured = state.measures.goals.find((entry) => entry.slug === goal);
        const without = state.measures.goalsWithout.find((entry) => entry.slug === goal);
        if (!measured && !without) return refuse(`organization-hand-not-a-document: ${goal}`);
        const notes = state.handWrites.filter((write) => write.command === command).length;
        const note = `sources/notes/${when}-${notes + 1}.md`;
        const reading = { value: Number(value), when, basis, by, byTitle: null, sample: sample ? Number(sample) : null, source: note, quote: String(sentence), baseline: false };
        const held = measured?.measures.find((measure) => measure.name.toLowerCase() === String(name).toLowerCase());
        const written = held?.name ?? String(name);
        const goals = measured
          ? state.measures.goals.map((entry) => entry.slug !== goal ? entry : {
            ...entry,
            measures: held
              ? entry.measures.map((measure) => measure !== held ? measure : { ...measure, readings: [...measure.readings, reading].sort((a, b) => String(a.when).localeCompare(String(b.when))) })
              : [...entry.measures, { name: written, counted: null, unit: null, target: null, readings: [{ ...reading, baseline: true }], definitionChanges: [], verdict: { kind: "no-target", reading: 0 }, cautions: [{ kind: "one-reading" }] }],
          })
          : [...state.measures.goals, { slug: without!.slug, title: without!.title, measures: [{ name: written, counted: null, unit: null, target: null, readings: [{ ...reading, baseline: true }], definitionChanges: [], verdict: { kind: "no-target", reading: 0 }, cautions: [{ kind: "one-reading" }] }] }];
        state.measures = { goals, goalsWithout: state.measures.goalsWithout.filter((entry) => entry.slug !== goal) };
        const receipt = {
          created: [{ path: note, version: `v${state.handWrites.length + 1}` }],
          changed: [{ path: `${goal}.md`, version: `v${state.handWrites.length + 1}`, at: 0, written: "", replaced: "" }],
        };
        state.handWrites.push({ command, args, key: receiptKey(receipt), undone: false });
        return later({ note, name: written, receipt });
      }
      if (command === "organization_set_target") {
        // As the crate's `new_target` refuses and writes for the cases a journey takes: a value that
        // is not a plain number, a basis no hand gives, a measure that already has a target; the
        // target stands on the measure, dated today, and the verdict is judged against it.
        const { goal, name, bound, value, judged, basis, by, sentence, today } = args as Record<string, string | null>;
        const measured = state.measures.goals.find((entry) => entry.slug === goal);
        const held = measured?.measures.find((measure) => measure.name === name);
        if (!held) return refuse(`organization-hand-not-a-measure: ${name}`);
        if (held.target) return refuse(`organization-hand-has-target: ${name}`);
        if (!/^-?\d+(\.\d+)?$/u.test(String(value))) return refuse(`organization-hand-not-a-number: ${value}`);
        if (basis === "written") return refuse("organization-hand-written-by-hand");
        if ((basis === "said") !== Boolean(by)) return refuse(`organization-hand-speaker: ${by ?? ""}`);
        const note = `sources/notes/${today}-${state.handWrites.length + 1}.md`;
        const target = { bound, value: Number(value), judged, basis, by, byTitle: null, when: today, source: note, quote: String(sentence) };
        const latest = held.readings.at(-1) as { value: number } | undefined;
        const outside = latest ? (bound === "at_most" ? latest.value > Number(value) : latest.value < Number(value)) : false;
        const gap = latest && outside ? Math.round(Math.abs(latest.value - Number(value)) * 1e6) / 1e6 : undefined;
        const verdict = latest ? { kind: "not-yet", reading: held.readings.length - 1, ...(gap === undefined ? {} : { gap }) } : { kind: "no-readings" };
        state.measures = {
          ...state.measures,
          goals: state.measures.goals.map((entry) => entry.slug !== goal ? entry : {
            ...entry,
            measures: entry.measures.map((measure) => measure !== held ? measure : { ...measure, target, verdict }),
          }),
        };
        const receipt = {
          created: [{ path: note, version: `v${state.handWrites.length + 1}` }],
          changed: [{ path: `${goal}.md`, version: `v${state.handWrites.length + 1}`, at: 0, written: "", replaced: "" }],
        };
        state.handWrites.push({ command, args: { ...args, verdictBefore: held.verdict }, key: receiptKey(receipt), undone: false });
        return later({ note, name: held.name, receipt });
      }
      if (command === "organization_undo_hand_write") {
        const receipt = args.receipt as { created: Array<{ path: string }>; changed: Array<{ path: string }> };
        if (state.undoRefused) return refuse(`organization-hand-changed-since: ${receipt.changed[0]?.path ?? receiptKey(receipt)}`);
        const key = receiptKey(receipt);
        const index = state.handWrites.findIndex((write) => !write.undone && write.key === key);
        if (index < 0) return refuse(`organization-hand-receipt: ${key}`);
        const write = state.handWrites[index];
        // As the crate checks the document by its version: a later relation from the same document
        // wrote it again, so Undo of the earlier one is refused.
        const from = write.command === "organization_add_relation" ? String(write.args.from) : null;
        const rewritten = from !== null && state.handWrites.slice(index + 1).some((later) => !later.undone && later.command === "organization_add_relation" && later.args.from === from);
        if (rewritten) return refuse(`organization-hand-changed-since: ${from}.md`);
        // As the crate refuses removing a document another document's claim still points to.
        const made = write.command === "organization_add_document" ? key.replace(/\.md$/, "") : null;
        const linking = made === null ? undefined : state.mapGraph.links.find((link) => link.to === made && link.from !== made);
        if (linking) return refuse(`organization-hand-undo-linked: ${linking.from}`);
        write.undone = true;
        if (write.command === "organization_set_target") {
          const { goal, name, verdictBefore } = write.args as { goal: string; name: string; verdictBefore: { kind: string; reading?: number } };
          state.measures = {
            ...state.measures,
            goals: state.measures.goals.map((entry) => entry.slug !== goal ? entry : {
              ...entry,
              measures: entry.measures.map((measure) => measure.name !== name ? measure : { ...measure, target: null, verdict: verdictBefore }),
            }),
          };
        } else if (write.command === "organization_add_reading") {
          state.measures = {
            ...state.measures,
            goals: state.measures.goals.map((goal) => ({
              ...goal,
              measures: goal.measures.map((measure) => ({ ...measure, readings: measure.readings.filter((reading) => reading.source !== key) })),
            })),
          };
        } else if (write.command === "organization_add_document") {
          const slug = key.replace(/\.md$/, "");
          state.mapGraph = { ...state.mapGraph, nodes: state.mapGraph.nodes.filter((node) => node.slug !== slug) };
          state.overview = { ...state.overview, documents: state.overview.documents.filter((document) => document.slug !== slug) };
        } else if (write.args.says === "state") {
          const before = write.args.before as { today: OrganizationTodayJson; overview: OrganizationOverviewJson };
          state.today = before.today;
          state.overview = before.overview;
        } else {
          const { from, says, to } = write.args as Record<string, string>;
          const at = state.mapGraph.links.findLastIndex((link) => link.from === from && link.says === says && link.to === to);
          state.mapGraph = { ...state.mapGraph, links: state.mapGraph.links.filter((_, linkAt) => linkAt !== at) };
        }
        return later(null);
      }
      // The file manager is the computer's; the page only asks for the folder to be shown.
      if (command === "reveal_sources_folder") return later(null);
      if (command === "organization_report") return later(structuredClone(state.report));
      if (command === "organization_today") {
        state.todayReads.push({ since: (args.since as string | null) ?? null, seat: (args.seat as string | null) ?? null });
        return later(structuredClone(state.today));
      }
      if (command === "organization_certainty") return later(structuredClone(state.certainty));
      if (command === "organization_measures") {
        if (state.measuresFail) return new Promise((_, reject) => setTimeout(() => reject("io: the folder could not be read"), 40));
        return later(structuredClone(state.measures));
      }
      if (command === "organization_flow") return later(structuredClone(state.flow));
      if (command === "organization_deliverables") {
        const { items, documents } = state.deliverables;
        return later(structuredClone({ items, documents: items.flatMap((item) => (documents[item.path] ? [documents[item.path]] : [])) }));
      }
      if (command === "organization_overview") {
        state.overviewReads.push(String(args.rootPath));
        if (state.readsFail) {
          return new Promise((_, reject) => setTimeout(() => reject("io: the folder could not be read"), 40));
        }
        const answer = structuredClone(state.overview);
        if (unreadFromFolder) {
          answer.sourcesUnread = (target.__desktopFake?.list(String(args.rootPath)) ?? []).filter((file) => file.startsWith("sources/")).sort();
        }
        for (const document of answer.documents) {
          const rows = numbered(document);
          for (const relation of document.relations) for (const given of relation.answers) {
            const its = rows.filter((row) => row.answer === given);
            given.claimIds = its.filter((row) => !row.claim.ruledOut).map((row) => row.id);
            const on = its.map((row) => String(row.claim.ruledOut ?? "")).sort().at(-1);
            if (given.retired === "ruledOut" && on) given.ruling = { claims: its.filter((row) => row.claim.ruledOut === on).map((row) => row.id), on };
            else delete given.ruling;
          }
        }
        return later(answer);
      }
      if (command === "organization_log_read") {
        state.logged.push({ sources: args.sources as string[], writer: String(args.writer) });
        return later(null);
      }
      if (command === "organization_ask_rule_out") {
        const { slug, says, answer, shown } = args as { slug: string; says: string; answer: string; shown: string[] };
        const document = state.overview.documents.find((candidate) => candidate.slug === slug);
        const given = (document ? numbered(document) : []).filter((row) => row.says === says && row.answer.standing && (row.answer.to ?? row.answer.answer) === answer);
        if (given.length === 0) return refuse(`organization-ruling-refused: ${answer} is not a standing answer to ${says}`);
        const claims = given.map((row) => row.id);
        return JSON.stringify(shown) === JSON.stringify(claims) ? later({ claims, standsAgain: [] }) : refuse(`organization-file-changed: ${slug}.md`);
      }
      if (command === "organization_rule_out") {
        // The claims that give the answer are marked, and the map draws no line for them until they are restored.
        const { slug, says, answer, today } = args as Record<string, string>;
        const next = structuredClone(state.overview);
        const document = next.documents.find((candidate) => candidate.slug === slug);
        const given = (document ? numbered(document) : []).filter((row) => row.says === says && row.answer.standing && (row.answer.to ?? row.answer.answer) === answer);
        if (given.length === 0) return refuse(`organization-ruling-refused: ${answer} is not a standing answer to ${says}`);
        for (const row of given) {
          row.claim.ruledOut = today;
          row.answer.standing = false;
          row.answer.retired = "ruledOut";
        }
        const drawn = (link: MapLinkJson) => link.from === slug && link.says === says && link.to === answer;
        undrawn.set(slug, state.mapGraph.links.filter(drawn));
        state.mapGraph = { ...state.mapGraph, links: state.mapGraph.links.filter((link) => !drawn(link)) };
        state.overview = next;
        return later({ claims: given.map((row) => row.id), on: today });
      }
      if (command === "organization_rule") {
        const { slug, says, answer, shown, today } = args as { slug: string; says: string; answer: string; shown: string[]; today: string };
        const next = structuredClone(state.overview);
        const claims: string[] = [];
        const document = next.documents.find((candidate) => candidate.slug === slug);
        const held = (document ? numbered(document) : []).filter((row) => row.says === says && !row.claim.ruledOut).map((row) => row.id);
        if (JSON.stringify([...shown].sort()) !== JSON.stringify(held.sort())) return refuse(`organization-file-changed: ${slug}.md`);
        for (const row of document ? numbered(document) : []) {
          if (row.says !== says || !row.answer.standing || (row.answer.to ?? row.answer.answer) === answer) continue;
          row.claim.ruledOut = today;
          claims.push(row.id);
        }
        for (const relation of document?.relations ?? []) {
          if (relation.says !== says) continue;
          for (const candidate of relation.answers) {
            if (!candidate.standing || (candidate.to ?? candidate.answer) === answer) continue;
            candidate.standing = false;
            candidate.retired = "ruledOut";
            // What a document says and nobody holds any more is old paper, as the crate finds it.
            if ((candidate.claims as Array<{ basis?: string }>).some((claim) => claim.basis === "written")) next.paperOutOfDate.push({ slug, says, paper: candidate.to ?? candidate.answer, now: [answer], why: "ruledOut" });
          }
        }
        const place = next.accountsDiffer.find((row) => row.slug === slug && row.says === says);
        if (place) differed.set(`${slug}\u0000${says}`, place);
        next.accountsDiffer = next.accountsDiffer.filter((row) => row !== place);
        state.overview = next;
        return later({ claims, on: today });
      }
      if (command === "organization_restore") {
        const { slug, claims, on } = args as { slug: string; claims: string[]; on: string };
        state.restored.push({ slug, claims, on });
        state.mapGraph = { ...state.mapGraph, links: [...state.mapGraph.links, ...(undrawn.get(slug) ?? [])] };
        undrawn.delete(slug);
        const next = structuredClone(state.overview);
        const document = next.documents.find((candidate) => candidate.slug === slug);
        const touched = new Set<string>();
        for (const row of document ? numbered(document) : []) {
          if (!claims.includes(row.id) || row.claim.ruledOut !== on) continue;
          row.claim.ruledOut = null;
          touched.add(row.says);
          if ((row.answer.claims as Claim[]).every((claim) => !claim.ruledOut)) {
            row.answer.standing = true;
            row.answer.retired = null;
          }
        }
        for (const says of touched) {
          const relation = document!.relations.find((candidate) => candidate.says === says)!;
          const place = differed.get(`${slug}\u0000${says}`);
          if (place && relation.answers.filter((candidate) => candidate.standing).length > 1) next.accountsDiffer.push(place);
          next.paperOutOfDate = next.paperOutOfDate.filter((row) => row.slug !== slug || row.says !== says || !relation.answers.some((candidate) => candidate.standing && (candidate.to ?? candidate.answer) === row.paper));
        }
        state.overview = next;
        return later(null);
      }
      return inner(command, args);
    };
  }, {
    initial: overview,
    readsFail: options.readsFail ?? false,
    meeting: options.meeting ?? { seats: [], people: {}, between: [] },
    chart: options.chart ?? FIXTURE_CHART,
    report: options.report ?? FIXTURE_REPORT,
    deliverables: options.deliverables ?? FIXTURE_DELIVERABLES,
    unreadFromFolder: options.unreadFromFolder ?? false,
    mapGraph: options.mapGraph ?? FIXTURE_MAP_GRAPH,
    measures: options.measures ?? FIXTURE_MEASURES,
    measuresFail: options.measuresFail ?? false,
    flow: options.flow ?? FIXTURE_FLOW,
    todayAnswer: options.today ?? FIXTURE_TODAY,
    certainty: options.certainty ?? FIXTURE_CERTAINTY,
  });
}

export const setOverview = (page: Page, overview: OrganizationOverviewJson) =>
  page.evaluate((next) => { (window as unknown as OrganizationBridgeWindow).__organization.overview = next; }, overview);

export const bridgeState = (page: Page) =>
  page.evaluate(() => (window as unknown as OrganizationBridgeWindow).__organization);
