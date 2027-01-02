import type { PlaceId } from "@/shared/lib/workarounds";

import { anyText, oneOf, oneOfOrRetired, screenSearch, type ScreenSearch, type SearchField } from "./search-text";

/**
 * The query each screen reads, declared where a route module can import it without loading the screen: a
 * route's critical chunk carries its `validateSearch`, and a schema imported through a view's public
 * file would pull that whole view (and the map's graph) in with it. Each view reads the typed value its
 * route hands it and parses nothing again.
 */

/**
 * The registry's source of truth: `tests/contract/routes/scope-registry.contract.test.ts` requires
 * a `global` or `vault-scoped` tag for every key, so each new key answers "clear on vault change?".
 */
export const HOME_QUERY_KEYS = {
  project: "p",
  category: "c",
  hub: "hub",
  impact: "impact",
  pulse: "pulse",
  mode: "mode",
  pathSource: "pathFrom",
  pathTarget: "pathTo",
  pathSourceAlias: "from",
  pathTargetAlias: "to",
  create: "create",
  workbench: "workbench",
  edit: "edit",
  index: "index",
  open: "open",
  realm: "realm",
  recent: "recent",
  constellation: "constellation",
  ask: "ask",
  view: "view",
  lens: "lens",
  lensPlace: "lensPlace",
  line: "line",
} as const;

export const HOME_IMPACT_MODES = ["none", "upstream", "downstream", "network"] as const;
export const HOME_PULSE_MODES = ["all", "7d", "30d"] as const;
export const HOME_ANALYSIS_MODES = ["overview", "focus", "path", "health"] as const;
export const HOME_MAP_VIEWS = ["hex", "neural"] as const;
/** A lens drawn over the flat map, the app's alone: where workarounds stand, and which scopes tickets often went beyond. */
export const HOME_LENSES = ["workarounds", "outside"] as const;
/** A place the workarounds lens counts: a concept, or a folder no concept covers. */
const lensPlace = (text: string) => (/^(concept|folder):./.test(text) ? (text as PlaceId) : undefined);
/**
 * Views an older address may name, each with the view the map draws for it (`null`: the flat map). The
 * map translates them where it reads, not here, because arriving on an address must leave its bytes.
 */
export const RETIRED_HOME_MAP_VIEWS = { "3d": null, strata: null, coupling: "neural", territories: null, structure: null } as const;
/** The agent's opening lines that name one node, and the whole-graph business flow. */
export const HOME_ASK_INTENTS = ["missing-definition", "missing-domain", "missing-relations", "business-flow"] as const;

const homeFields = {
  [HOME_QUERY_KEYS.project]: anyText,
  [HOME_QUERY_KEYS.category]: anyText,
  [HOME_QUERY_KEYS.hub]: anyText,
  [HOME_QUERY_KEYS.impact]: oneOf(HOME_IMPACT_MODES),
  [HOME_QUERY_KEYS.pulse]: oneOf(HOME_PULSE_MODES),
  [HOME_QUERY_KEYS.mode]: oneOf(HOME_ANALYSIS_MODES),
  [HOME_QUERY_KEYS.pathSource]: anyText,
  [HOME_QUERY_KEYS.pathTarget]: anyText,
  [HOME_QUERY_KEYS.pathSourceAlias]: anyText,
  [HOME_QUERY_KEYS.pathTargetAlias]: anyText,
  [HOME_QUERY_KEYS.create]: oneOf(["concept"]),
  [HOME_QUERY_KEYS.workbench]: oneOf(["create", "edit"]),
  [HOME_QUERY_KEYS.edit]: anyText,
  [HOME_QUERY_KEYS.index]: oneOf(["expanded", "collapsed"]),
  [HOME_QUERY_KEYS.open]: anyText,
  [HOME_QUERY_KEYS.realm]: anyText,
  [HOME_QUERY_KEYS.recent]: oneOf(["auto", "1", "7", "30"]),
  [HOME_QUERY_KEYS.constellation]: anyText,
  [HOME_QUERY_KEYS.ask]: oneOf(HOME_ASK_INTENTS),
  [HOME_QUERY_KEYS.view]: oneOf([...HOME_MAP_VIEWS, "3d", "strata", "coupling", "territories", "structure"]),
  [HOME_QUERY_KEYS.lens]: oneOf(HOME_LENSES),
  [HOME_QUERY_KEYS.lensPlace]: lensPlace,
  [HOME_QUERY_KEYS.line]: anyText,
};

export type HomeSearch = ScreenSearch<typeof homeFields>;

export const homeSearch = screenSearch(homeFields);

/**
 * The `?tab=` values the Agents page reads. Its strip shows agents and models; `mcp` stays so old
 * links still parse, and opens the board focused on its first Connect.
 */
export const AGENTS_TABS = ["agents", "models", "mcp"] as const;
/** Where an `?tab=mcp` link lands on the board: its first Connect, or the connectors card. */
export const MCP_SECTIONS = ["share", "connectors"] as const;

const agentsFields = {
  tab: oneOf(AGENTS_TABS),
  returnTo: oneOf(["changes"]),
  mcp: oneOf(MCP_SECTIONS),
  install: anyText,
};

export type AgentsSearch = ScreenSearch<typeof agentsFields>;

export const agentsSearch = screenSearch(agentsFields);

/**
 * The Harness views in strip order. Improve is drawn only with a connected repository in the app,
 * Conflicts only when that repository has two or more worktrees, Experiments only when it declares
 * an experiment record; the arrival view and where an unavailable or retired address lands are
 * `harness-view-state.ts`'s. A shipped `?view=setup` opens Agent setup (`retired-setup-view.ts`).
 */
export const HARNESS_VIEWS = ["start", "context", "guardrails", "checks", "improve", "conflicts", "experiments", "versions"] as const;
/** Views an older address may name, each answered with the view that replaced it and written back as that name. */
export const RETIRED_HARNESS_VIEWS = {
  overview: "start",
  architecture: "context",
  sensors: "context",
  structure: "context",
  coverage: "context",
  guides: "context",
} as const;

/**
 * Harness › Setup's `?view=`, agent setup's home on a codebase folder from 2026-12-20 to 2026-12-21.
 * The parse keeps it, or the router would rewrite it away before the route sends it to Agent setup
 * (`retired-setup-view.ts`); Harness itself draws no such view.
 */
export const RETIRED_SETUP_VIEW = "setup";
const harnessView = oneOfOrRetired(HARNESS_VIEWS, RETIRED_HARNESS_VIEWS);

const harnessFields = {
  view: (text: string) => (text === RETIRED_SETUP_VIEW ? RETIRED_SETUP_VIEW : harnessView(text)),
  /** Experiments' Tested filter: the records that name this subject. */
  subject: anyText,
};

/** The Harness route's query: which view is shown. */
export type HarnessSearch = ScreenSearch<typeof harnessFields>;

export const harnessSearch = screenSearch(harnessFields);

/**
 * The Review tab an address opens on. Only Unverified has one, for `/unknowns` and `G Q`; without it
 * the tab chosen last for the folder decides, and pressing a tab drops it.
 */
export const REVIEW_VIEWS = ["unverified"] as const;

const reviewFields = {
  view: oneOf(REVIEW_VIEWS),
  line: anyText,
  commit: anyText,
  files: oneOf(["commit", "prs"]),
  read: anyText,
};

/**
 * The Review route's query: `view`, the tab an arrival opens on, and `line`, one Unverified item's
 * key (`<slug>:<line>`, a reservation's `<slug>:raised`) to select and scroll to on arrival (a For
 * you question row). The Unverified tab reads `line` once and drops it; a line the folder does not
 * hold is ignored and the arrival rule selects as before. `commit`, a full hash, opens that commit's
 * original on Merged, and `files` the files step over it: those of the commit, or with `prs` those of
 * every commit of the period. Each is a step Back leaves; a commit the period does not hold is dropped. `read` is
 * the slug of a document read in place of the asked one in To review, a step Back leaves too.
 */
export type ReviewSearch = ScreenSearch<typeof reviewFields>;

export const reviewSearch = screenSearch(reviewFields);

const automationsFields = {
  kind: oneOf(["ontology", "documents"]),
  round: anyText,
  run: anyText,
  start: oneOf(["map-check"]),
};

/** The lane (`kind`), the round open in it, the run that just landed and the automation whose blocks to open (`start`). */
export type AutomationsSearch = ScreenSearch<typeof automationsFields>;

export const automationsSearch = screenSearch(automationsFields);

export const DOCS_TREE_SORTS = ["name", "recent"] as const;
export const DOCS_TREE_GROUPS = ["folders", "docs"] as const;

const commitHash = (text: string) => (/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(text) ? text : undefined);

const libraryFields = {
  // `ontology`, `rounds` and `collections` are retired tabs the route answers with a redirect before the Wiki renders.
  tab: oneOf(["parts", "sources", "wiki", "ontology", "rounds", "collections"]),
  part: anyText,
  change: commitHash,
  ontologyView: oneOf(["documents", "sets"]),
  round: anyText,
  source: anyText,
  at: anyText,
  page: anyText,
  view: oneOf(["checks", "log"]),
  slug: anyText,
  dogfood: oneOf(["1"]),
  sort: oneOf(DOCS_TREE_SORTS),
  group: oneOf(DOCS_TREE_GROUPS),
  via: anyText,
};

/**
 * The Wiki's tab: `parts`, the first screen of the reasons behind the code, `wiki`, the written pages, or `sources`.
 * `part` opens one part, a concept by its slug or a folder of code, with the commit `change` unfolded. What is open
 * in the other two (`source` with the cited place `at`, `page`,, `view=checks`,
 * the check results, or `view=log`, the wiki's log), the Documents view's concept documents or sets (`ontologyView`), the round a retired
 * link named, and the document reader's keys: the open document (`slug`), its list order (`sort`,
 * `group`), the sample vault (`dogfood`) and the return marker (`via`). `/docs` reads the same keys, so
 * a retired Wiki tab address carries them there.
 */
export type LibrarySearch = ScreenSearch<typeof libraryFields>;

export const librarySearch = screenSearch(libraryFields);

export const ORGANIZATION_VIEWS = ["list", "chart", "meeting"] as const;

/** An organization document's slug: under `organization/`, no empty or `..` segment, no space. */
const organizationDocumentSlug: SearchField<string> = (text) =>
  /^organization(\/[^/\s]+)+$/.test(text) && !text.split('/').includes('..') && text.length <= 512 ? text : undefined;

const organizationFields = {
  view: oneOf(ORGANIZATION_VIEWS),
  room: anyText,
  document: organizationDocumentSlug,
  says: anyText,
};

/**
 * Organization's query: `view`, the view the person switched to (absent: the folder's own first
 * view); `room`, the seats ticked before a meeting as comma-separated slugs, present while the
 * meeting view is open; and `document`, a document to open on arrival with `says`, one of its
 * relations to mark (the map's "Open in Organization", a Deliverables citation). The page reads
 * them once and drops them; a `document` the folder does not hold is ignored.
 */
export type OrganizationSearch = ScreenSearch<typeof organizationFields>;

export const organizationSearch = screenSearch(organizationFields);

/** Teach the AI's query: `work`, the path without `.md` of the work a job is started from. */
const teachFields = {
  work: anyText,
};

export type TeachSearch = ScreenSearch<typeof teachFields>;

export const teachSearch = screenSearch(teachFields);

const measuresFields = {
  goal: organizationDocumentSlug,
  measure: anyText,
};

/**
 * Measures' query: `goal` and `measure`, a goal's slug and one of its measures' names, to select on
 * arrival (a goal's measure in Organization). The page reads them once and drops them; a measure the
 * folder does not hold is ignored and the first stays selected.
 */
export type MeasuresSearch = ScreenSearch<typeof measuresFields>;

export const measuresSearch = screenSearch(measuresFields);

/** Monitor's tabs an address names; Sessions is the plain address. `while-closed` tells what the agents did without Atlas. */
export const MONITOR_VIEWS = ["resources", "worktrees", "while-closed"] as const;
/** The chart of this computer while it stood in Work: read only so the route can answer it (`retired-work-chart.ts`). */
export const RETIRED_WORK_CHART_VIEW = "timeline";

/** A session's key in Monitor's own registry, never a pid, a name or a session id. */
const monitorSessionKey: SearchField<string> = (text) => (/^k\d{1,9}$/.test(text) ? text : undefined);
/** A started task by its id, or `new` for the box of a new one. */
const workTask: SearchField<string> = (text) => (/^[\w-]{1,64}$/.test(text) ? text : undefined);
const epochMs: SearchField<string> = (text) => (/^\d{1,15}$/.test(text) ? text : undefined);
const portNumber: SearchField<string> = (text) => (/^[1-9]\d{0,4}$/.test(text) && Number(text) <= 65535 ? text : undefined);

const monitorFields = {
  view: oneOf([...MONITOR_VIEWS, RETIRED_WORK_CHART_VIEW]),
  session: monitorSessionKey,
  task: workTask,
};

/** Monitor's query: the tab, the selected session, and in Sessions the open task. */
export type MonitorSearch = ScreenSearch<typeof monitorFields>;

export const monitorSearch = screenSearch(monitorFields);

/**
 * The page of this computer: at a glance, who has which port, what can go from the disk. `table` is the first with
 * every program listed; `chart`, a view of its own until 2026-12-30, is an older name of the first.
 */
export const COMPUTER_VIEWS = ["overview", "chart", "ports", "clean-up", "table"] as const;

const computerFields = {
  view: oneOf(COMPUTER_VIEWS),
  session: monitorSessionKey,
  unit: oneOf(["cpu", "memory"]),
  span: oneOf(["5", "15"]),
  at: epochMs,
  port: portNumber,
};

/**
 * This computer's query: the view (absent: the one left last); at a glance the opened session, the unit, the
 * minutes shown and the moment the crosshair holds; in Ports the opened port.
 */
export type ComputerSearch = ScreenSearch<typeof computerFields>;

export const computerSearch = screenSearch(computerFields);

/** What of the repository Git has open, by its kind and name: `branch:feat/x`, `stash:<hash>`. */
const gitAt = (text: string) => (/^(branch|remote|tag|stash|left|worktree):./.test(text) ? text : undefined);

const gitFields = {
  tab: oneOf(["changes", "history", "agents", "github", "ontology"]),
  at: gitAt,
  document: anyText,
  commit: commitHash,
};

/**
 * Git's query. `tab` is a place of its sidebar and `at` a branch, tag, stash, left commit or worktree there, which goes
 * before `tab`; with neither, the page decides. `ontology` is the reading of the folder's documents, whatever
 * its name on screen. `document` is the slug of a document of the open folder to open among the changed files
 * on arrival; Changes reads it once and drops it, and one with nothing to commit opens the files as they are.
 * `commit` is the past commit open beside the list, by its whole hash; with neither `tab` nor `at`, in History.
 */
export type GitSearch = ScreenSearch<typeof gitFields>;

export const gitSearch = screenSearch(gitFields);

/** A ticket by its number, as it is written: `T-214`. */
const ticketNumber: SearchField<string> = (text) => (/^T-[1-9]\d{0,8}$/.test(text) ? text : undefined);

const ticketsFields = {
  ticket: ticketNumber,
  view: oneOf(["new", "without-ticket", "left-again"]),
  about: anyText,
  tab: oneOf(["relations"]),
  line: anyText,
  place: anyText,
};

/**
 * Tickets' query. `ticket` is the opened one and `view` a page that is no ticket, which goes before it; with
 * neither, the page opens what was last open here, else the first ticket of its list. `tab` is Relations, which
 * goes before both and has one thing open: `line`, a line by its two places as `<scope>><changed>`; `about`, the
 * label of a group, which `view=left-again`, its older address, names too; or `ticket`. Such a place is a concept's
 * slug, or a folder's path with a `/` at its end. Beside `view=new`, `about` is the branch the ticket is for. `place` is the slug of a concept: the list holds only the tickets about it.
 */
export type TicketsSearch = ScreenSearch<typeof ticketsFields>;

export const ticketsSearch = screenSearch(ticketsFields);
