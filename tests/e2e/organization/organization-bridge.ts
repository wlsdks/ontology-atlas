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
  documents: Array<{ slug: string; type: string; title: string; summary: string; relations: Array<{ says: string; one: boolean; answers: Array<{ answer: string; to: string | null; standing: boolean; retired: string | null; claims: Array<Record<string, unknown>> }> }>; openQuestions: Array<{ text: string; ask: string | null }>; hasReading: boolean }>;
  accountsDiffer: Array<{ slug: string; says: string; between: string[] }>;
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
  paperAndPractice: ReportFindingJson[];
  moreThanOneAnswer: ReportFindingJson[];
  heldByNoOne: Array<{ slug: string; title: string; type: string; hold: string }>;
  goalsPull: Array<{ goal: ChartRef; against: ChartRef; wantedBy: ChartRef[]; wantedBySpokenOnly: number; againstWantedBy: ChartRef[]; againstWantedBySpokenOnly: number }>;
  notKnown: Array<{ slug: string; title: string; type: string; says: string }>;
  pastDue: Array<{ slug: string; title: string; promisedBy: ChartRef | null; due: string; daysLate: number }>;
  leftOut: { spoken: number; secondhand: number; openQuestions: number; readings: number };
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
 * What `organization_measures` answers: an invented folder's measures (`fixture-measures.json`), one
 * of each verdict and each caution, a measure with one value, one with ten, one judged at least, and
 * a goal without a measure.
 */
export const FIXTURE_MEASURES = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixture-measures.json"), "utf8")) as OrganizationMeasuresJson;

export type OrganizationMeasuresJson = {
  goals: Array<{ slug: string; title: string; measures: Array<{ name: string; verdict: { kind: string; reading?: number }; readings: Array<{ quote: string; source: string; [key: string]: unknown }>; [key: string]: unknown }> }>;
  goalsWithout: Array<{ slug: string; title: string }>;
};

/** A report with nothing in any section: what a folder answers before anything differs or falls due. */
export const NOTHING_TO_REPORT: OrganizationReportJson = {
  ...FIXTURE_REPORT,
  paperAndPractice: [], moreThanOneAnswer: [], heldByNoOne: [], goalsPull: [], notKnown: [], pastDue: [],
};

/**
 * What `organization_map` answers for the same fixture folder on the same day: the crate's golden
 * graph. The golden holds no positions (the layout is the crate's own test), so the bridge places
 * the documents on a ring in slug order, keeps every `held` position as the command does, and counts
 * each document's lines.
 */
export const FIXTURE_MAP_GRAPH = JSON.parse(readFileSync(
  path.resolve(import.meta.dirname, "../../../src-tauri/crates/organization-documents/tests/fixtures/organization-map.json"),
  "utf8",
)) as OrganizationMapGraphJson;

type MapNodeJson = { slug: string; type: string; title: string; home: string | null; notKnown: string[]; pastDue: boolean; x?: number; y?: number; degree?: number };
type MapLinkJson = { from: string; says: string; to: string; bases: string[]; differs: boolean };
export type OrganizationMapGraphJson = { nodes: MapNodeJson[]; links: MapLinkJson[] };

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

export type JudgedProblem = { where: string; code: string; detail: string };

/** One ruling as `organization_rule` answers it: the claims it ruled out, by index in the document, and the date. */
export type Ruling = { claims: number[]; on: string };

export type OrganizationBridgeWindow = {
  __organization: {
    overview: OrganizationOverviewJson;
    logged: Array<{ sources: string[]; writer: string }>;
    judged: string[];
    /** What `organization_judge_write` answers for every write. */
    judgement: { refused: JudgedProblem[]; setAside: JudgedProblem[] };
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
  };
};

export interface OrganizationBridgeOptions {
  /** Problems no later correction can undo: the write is refused. */
  refused?: JudgedProblem[];
  /** Problems the overview sets aside after the turn: the write is not stopped. */
  setAside?: JudgedProblem[];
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
  /** Defaults to the invented measures of `fixture-measures.json`. */
  measures?: OrganizationMeasuresJson;
  /** Every `organization_measures` read fails until `letMeasuresRead`. */
  measuresFail?: boolean;
  /**
   * Answer `sourcesUnread` from the files the desktop fake holds under `sources/` at each read, as
   * the crate does for a folder with no documents to cite them.
   */
  unreadFromFolder?: boolean;
}

/**
 * Answers the organization commands from `window.__organization.overview`, which a spec may
 * replace while a turn runs, as the agent's writes would change the folder. Claims are numbered
 * in document order, as the crate numbers them. A ruling marks the other standing answers' claims
 * ruled out, drops the place from `accountsDiffer`, and answers those claims' numbers; a restore
 * clears exactly the claims it names that carry its date, and puts the place back when two
 * answers stand again. A meeting brief is assembled for the room asked from `meeting`: its seats in
 * the order given, the places between them once the room holds every seat a place names, and those
 * places taken out of each seat's "could settle", as the command takes them out.
 */
export async function stubOrganizationBridge(page: Page, overview: OrganizationOverviewJson, options: OrganizationBridgeOptions = {}): Promise<void> {
  await page.addInitScript(({ initial, judgement, readsFail, meeting, chart, report, deliverables, unreadFromFolder, mapGraph, measures, measuresFail }) => {
    const target = window as unknown as OrganizationBridgeWindow & {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __desktopFake?: { list(root: string): string[] | null };
    };
    target.__organization = { overview: initial, logged: [], judged: [], judgement, readsFail, overviewReads: [], restored: [], meeting, meetingReads: [], chart, report, deliverables, commands: [], mapGraph, measures, measuresFail };
    type Claim = { ruledOut?: unknown };
    type Answer = OrganizationOverviewJson["documents"][number]["relations"][number]["answers"][number];
    /** Each claim of a document with its number, its answer and its relation. */
    const numbered = (document: OrganizationOverviewJson["documents"][number]) => {
      const rows: Array<{ index: number; claim: Claim; answer: Answer; says: string }> = [];
      for (const relation of document.relations) {
        for (const answer of relation.answers) for (const claim of answer.claims) rows.push({ index: rows.length, claim: claim as Claim, answer, says: relation.says });
      }
      return rows;
    };
    const differed = new Map<string, OrganizationOverviewJson["accountsDiffer"][number]>();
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
          return { ...node, x, y, degree: node.degree ?? degree.get(node.slug) ?? 0 };
        });
        return later({ documents, links: structuredClone(graph.links), extent: { minX: 0, minY: 0, maxX: 0, maxY: 0 } });
      }
      // The file manager is the computer's; the page only asks for the folder to be shown.
      if (command === "reveal_sources_folder") return later(null);
      if (command === "organization_report") return later(structuredClone(state.report));
      if (command === "organization_measures") {
        if (state.measuresFail) return new Promise((_, reject) => setTimeout(() => reject("io: the folder could not be read"), 40));
        return later(structuredClone(state.measures));
      }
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
        return later(answer);
      }
      if (command === "organization_judge_write") {
        state.judged.push(String(args.path));
        return later(structuredClone(state.judgement));
      }
      if (command === "organization_log_read") {
        state.logged.push({ sources: args.sources as string[], writer: String(args.writer) });
        return later(null);
      }
      if (command === "organization_rule") {
        const { slug, says, answer, today } = args as Record<string, string>;
        const next = structuredClone(state.overview);
        const claims: number[] = [];
        const document = next.documents.find((candidate) => candidate.slug === slug);
        for (const row of document ? numbered(document) : []) {
          if (row.says !== says || !row.answer.standing || (row.answer.to ?? row.answer.answer) === answer) continue;
          row.claim.ruledOut = today;
          claims.push(row.index);
        }
        for (const relation of document?.relations ?? []) {
          if (relation.says !== says) continue;
          for (const candidate of relation.answers) {
            if (!candidate.standing || (candidate.to ?? candidate.answer) === answer) continue;
            candidate.standing = false;
            candidate.retired = "ruledOut";
          }
        }
        const place = next.accountsDiffer.find((row) => row.slug === slug && row.says === says);
        if (place) differed.set(`${slug}\u0000${says}`, place);
        next.accountsDiffer = next.accountsDiffer.filter((row) => row !== place);
        state.overview = next;
        return later({ claims, on: today });
      }
      if (command === "organization_restore") {
        const { slug, claims, on } = args as { slug: string; claims: number[]; on: string };
        state.restored.push({ slug, claims, on });
        const next = structuredClone(state.overview);
        const document = next.documents.find((candidate) => candidate.slug === slug);
        let restored = 0;
        const touched = new Set<string>();
        for (const row of document ? numbered(document) : []) {
          if (!claims.includes(row.index) || row.claim.ruledOut !== on) continue;
          row.claim.ruledOut = null;
          restored += 1;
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
        }
        state.overview = next;
        return later(restored);
      }
      return inner(command, args);
    };
  }, {
    initial: overview,
    judgement: { refused: options.refused ?? [], setAside: options.setAside ?? [] },
    readsFail: options.readsFail ?? false,
    meeting: options.meeting ?? { seats: [], people: {}, between: [] },
    chart: options.chart ?? FIXTURE_CHART,
    report: options.report ?? FIXTURE_REPORT,
    deliverables: options.deliverables ?? FIXTURE_DELIVERABLES,
    unreadFromFolder: options.unreadFromFolder ?? false,
    mapGraph: options.mapGraph ?? FIXTURE_MAP_GRAPH,
    measures: options.measures ?? FIXTURE_MEASURES,
    measuresFail: options.measuresFail ?? false,
  });
}

export const setOverview = (page: Page, overview: OrganizationOverviewJson) =>
  page.evaluate((next) => { (window as unknown as OrganizationBridgeWindow).__organization.overview = next; }, overview);

export const bridgeState = (page: Page) =>
  page.evaluate(() => (window as unknown as OrganizationBridgeWindow).__organization);

/** Lets every later `organization_overview` read answer. */
export const letReadsSucceed = (page: Page) =>
  page.evaluate(() => { (window as unknown as OrganizationBridgeWindow).__organization.readsFail = false; });

/** Replaces what the deliverable commands answer, as a turn's write would change the folder. */
export const setDeliverables = (page: Page, deliverables: DeliverablesTable) =>
  page.evaluate((next) => { (window as unknown as OrganizationBridgeWindow).__organization.deliverables = next; }, deliverables);

/** Lets every later `organization_measures` read answer. */
export const letMeasuresRead = (page: Page) =>
  page.evaluate(() => { (window as unknown as OrganizationBridgeWindow).__organization.measuresFail = false; });
