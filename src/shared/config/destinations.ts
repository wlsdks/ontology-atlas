import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';

/**
 * The destination registry: ids, default addresses and keyboard shortcuts as data, so the rail,
 * keyboard navigation and the shortcut sheet read one list. Labels and icons stay in the rail, and
 * the rail draws in `RAIL_ORDER`.
 *
 * Navigation uses a leader key (`G`, then a letter), as GitHub and Linear do: ⌘1–⌘9 are the
 * browser's tab switches, and bare letters are taken (`D`, `F`, `?`, `/`). The time window lets
 * a person press `G` and change their mind.
 */

export const DESTINATION_IDS = [
  // Where a person teaches the AI a job and has it done; only an organization folder shows it, first.
  'teach',
  // What might break, what is owed and what arrived this week; only an organization folder shows it, after Teach the AI.
  'today',
  // An organization folder's documents drawn as a graph; only an organization folder shows it, after Today.
  'organizationMap',
  // How one process of an organization runs, step by step; only an organization folder shows it, after its Map.
  'flow',
  // How a customer's organization runs; only an organization folder shows it, after Flow.
  'organization',
  // Whether each goal's number has moved, read over time; only an organization folder shows it.
  'measures',
  // What the engineer sends, drafted from the organization folder; only an organization folder shows it.
  'deliverables',
  // What waits for a person, from every agent and screen (Needs you); first on a codebase rail, which alone shows it.
  'forYou',
  'map',
  'architecture',
  // Ontology documents live inside Library; /docs is a link alias.
  'library',
  // Automation management owns schedules; execution context remains Map or Library.
  'automations',
  'projects',
  // Agent setup: install and connect work with progress, kept out of the settings sheet. Every rail
  // but the example's draws its tile.
  'agents',
  'changes',
  // MCP lives on the Agents board: `/mcp/` redirects to `DESTINATION_ADDRESS.mcp`.
  'git',
  // The board of running sessions on a codebase rail: which agent session works in which worktree;
  // it reads a repository, not the open folder.
  'workStatus',
] as const;

/** `unverified` is Review's Unverified tab: a `G` key and a door, reached through the Review tile. */
export type DestinationId = (typeof DESTINATION_IDS)[number] | 'docs' | 'mcp' | 'unverified';

/**
 * The rail's order: an organization folder's own screens, then what an agent works from and what
 * reads a code folder (Map, Harness, Domains, Wiki), then after a gap the loop of one piece of work
 * in time order (Needs you, the board, Review, Git: what waits on you, an agent works, you review,
 * you commit), then after another gap what is set up once (Agents,
 * and Automations last so its tile coming and going moves no other). `RAIL_GROUP` names each group.
 * Every id in `DESTINATION_IDS`, once.
 */
export const RAIL_ORDER = [
  'teach',
  'today',
  'organizationMap',
  'flow',
  'organization',
  'measures',
  'deliverables',
  'map',
  'architecture',
  'projects',
  'library',
  'forYou',
  'workStatus',
  'changes',
  'git',
  'agents',
  'automations',
] as const satisfies ReadonlyArray<(typeof DESTINATION_IDS)[number]>;

/** The rail's groups after the first, each drawn after a gap: the work loop, then what is set up once. */
export const RAIL_GROUP: Partial<Record<DestinationId, 'loop' | 'setup'>> = {
  forYou: 'loop',
  workStatus: 'loop',
  changes: 'loop',
  git: 'loop',
  agents: 'setup',
  automations: 'setup',
};

/**
 * The indexes of `ids` where a gap opens: where the group changes after a first tile. A tool group
 * of one tile joins the next one instead, so a lone tool never stands between two gaps.
 */
export function railGroupStarts(ids: readonly DestinationId[]): ReadonlySet<number> {
  const runs: number[] = [];
  ids.forEach((id, index) => {
    if (index === 0 || (RAIL_GROUP[id] ?? 'read') !== (RAIL_GROUP[ids[index - 1]!] ?? 'read')) runs.push(index);
  });
  const starts = new Set(runs.slice(1));
  runs.forEach((start, run) => {
    const next = runs[run + 1];
    if (next !== undefined && next - start === 1 && RAIL_GROUP[ids[start]!]) starts.delete(next);
  });
  return starts;
}

/** The destinations that open without a folder: their `G` keys answer, and the rail stays on them. */
export const FOLDER_OPTIONAL_DESTINATIONS: ReadonlySet<DestinationId> = new Set(['library', 'agents', 'changes', 'workStatus']);

/**
 * The tiles a codebase folder's rail and the folderless rail leave out. Automations keeps its
 * address, `G` key, Folder settings row and run doors, and on it no tile is active. Domains keeps
 * its address and `G` key, opens from Map's View menu, and lights Map's tile.
 */
const OFF_CODEBASE_RAIL: ReadonlySet<DestinationId> = new Set(['automations', 'projects']);

/** Of the tiles a rail leaves out, the one that comes back while `busy` names it: a run going or a result unread. */
const BUSY_RETURNS: ReadonlySet<DestinationId> = new Set(['automations']);

/** The rail drawn without a folder, on a destination that opens without one. */
export const FOLDER_OPTIONAL_RAIL_DESTINATIONS: ReadonlySet<DestinationId> = new Set(
  [...FOLDER_OPTIONAL_DESTINATIONS].filter((id) => !OFF_CODEBASE_RAIL.has(id)),
);

/**
 * Default addresses. In one place the rail may supply a different one from context
 * (`docs` goes to a project's own workspace inside a project), and there the
 * rail's value wins — these are the defaults for when there is no context.
 */
export const DESTINATION_ADDRESS: Record<DestinationId, AppAddress> = {
  teach: { to: '/$locale/teach/' },
  today: { to: '/$locale/today/' },
  organizationMap: { to: '/$locale/organization-map/' },
  flow: { to: '/$locale/flow/' },
  organization: { to: '/$locale/organization/' },
  measures: { to: '/$locale/measures/' },
  deliverables: { to: '/$locale/deliverables/' },
  forYou: { to: '/$locale/for-you/' },
  map: { to: '/$locale/topology/' },
  architecture: { to: '/$locale/architecture/' },
  docs: { to: '/$locale/docs/' },
  projects: { to: '/$locale/projects/' },
  agents: { to: '/$locale/agents/' },
  mcp: { to: '/$locale/agents/', search: { tab: 'mcp' } },
  library: { to: '/$locale/library/' },
  unverified: { to: '/$locale/changes/', search: { view: 'unverified' } },
  automations: { to: '/$locale/automations/' },
  git: { to: '/$locale/git/' },
  changes: { to: '/$locale/changes/' },
  workStatus: { to: '/$locale/work-status/' },
};

/**
 * The Agents models tab (API keys, local runners, the external check and the record of what
 * left). Every door to API keys, such as the settings signpost, opens it.
 */
export const AGENTS_MODELS_ADDRESS: AppAddress = { to: '/$locale/agents/', search: { tab: 'models' } };

/**
 * The Agents chat-agents tab, named in the address: a plain `/agents/` lands on MCP for a folder
 * no agent reads yet, so every door that asks for the agent answering beside the map opens this.
 */
export const AGENTS_CHAT_ADDRESS: AppAddress = { to: '/$locale/agents/', search: { tab: 'agents' } };

export const MCP_CONNECTORS_ADDRESS = withSearch(DESTINATION_ADDRESS.mcp, { mcp: 'connectors' });

export const NAV_LEADER_KEY = 'g';

/** The letter after the leader — the first letter, unless it collides, in which case another letter that still carries the meaning. */
export const DESTINATION_KEY: Record<DestinationId, string> = {
  // `t` belongs to Today, `e` to Measures, `a` to Agents and `c` to MCP; `h` is the letter of the word left.
  teach: 'h',
  today: 't',
  // `m` belongs to the code map, which never shares a rail with it; `n` for the nodes it draws.
  organizationMap: 'n',
  // `f` for the flow it draws.
  flow: 'f',
  organization: 'o',
  // `m` belongs to the code map; `e` is the next free letter of the word.
  measures: 'e',
  // `d` belongs to Docs and `l` to Library; `v` is the next letter of the word.
  deliverables: 'v',
  // `f` belongs to Flow; `y` for the you it waits on.
  forYou: 'y',
  map: 'm',
  // `a` belongs to Agents; the second consonant keeps Architecture mnemonic.
  architecture: 'r',
  docs: 'd',
  projects: 'p',
  agents: 'a',
  // `m` belongs to Map; `c` for the connectors it holds.
  mcp: 'c',
  library: 'l',
  // `q` for the questions it holds, kept from when Unverified was its own destination.
  unverified: 'q',
  // `u` — automation is a management utility, and `a` belongs to Agents.
  automations: 'u',
  git: 'g',
  changes: 'b',
  // `w` for worktrees, the rows it draws.
  workStatus: 'w',
};

export const NAV_LEADER_WINDOW_MS = 1500;

export const DESTINATION_BY_KEY: Record<string, DestinationId> = {
  ...Object.fromEntries(DESTINATION_IDS.map((id) => [DESTINATION_KEY[id], id])),
  // Preserve the published shortcut and project-specific Docs href overrides.
  d: 'docs',
  // `g c` lands on the Agents board's MCP lanes (`?tab=mcp`).
  c: 'mcp',
  q: 'unverified',
};

/**
 * The destinations of an organization folder, in its rail's order; a codebase folder never shows `teach`, `today`,
 * `flow`, `organization`, `measures` or `deliverables`. No Wiki: files are added on Organization, and the Wiki's screens promise wiki
 * pages this folder has none of.
 */
const ORGANIZATION_DESTINATIONS: ReadonlyArray<DestinationId> = ['teach', 'today', 'organizationMap', 'flow', 'organization', 'measures', 'deliverables', 'automations', 'agents', 'git'];

/** The destinations only an organization folder has. */
const ORGANIZATION_ONLY: ReadonlySet<DestinationId> = new Set(['teach', 'today', 'organizationMap', 'flow', 'organization', 'measures', 'deliverables']);

/**
 * The tiles an organization folder's rail leaves out until a typed document exists: without one
 * each has nothing to show or work on, so it would be an empty door. Their addresses and `G` keys stay.
 */
const NEEDS_ORGANIZATION_DOCUMENTS: ReadonlySet<DestinationId> = new Set(['today', 'organizationMap', 'flow', 'measures', 'deliverables', 'automations']);

const CODEBASE_DESTINATIONS: ReadonlyArray<DestinationId> = DESTINATION_IDS.filter((id) => !ORGANIZATION_ONLY.has(id));

/**
 * Where the bundled example's `G` keys lead: what reads a codebase folder. Wiki, Agents, Harness and Git work
 * on a folder of one's own, which the example is not, and no agent waits in it, so no For you.
 */
export const EXAMPLE_DESTINATIONS: ReadonlySet<DestinationId> = new Set(['map', 'changes', 'projects']);

export const EXAMPLE_RAIL_DESTINATIONS: ReadonlySet<DestinationId> = new Set(
  [...EXAMPLE_DESTINATIONS].filter((id) => !OFF_CODEBASE_RAIL.has(id)),
);

/** `organizationDocuments`: the organization folder holds a document beyond its template and log. */
type DestinationShape = { map: boolean; wiki: boolean; organization: boolean; organizationDocuments?: boolean; sources?: boolean };

/** A folder of documents: a wiki, or the files under `sources/` one is made from, and no map or organization. */
export function isWikiShape(shape: DestinationShape): boolean {
  return !shape.map && !shape.organization && (shape.wiki || shape.sources === true);
}

/**
 * The shape comes from the files (`describeVaultShape`), never a setting, so a teammate sees the
 * same rail. A folder of documents has the wiki rail before its first page is written; it keeps the
 * Map, whose start screen offers a first map from those documents. An
 * empty folder, or a folder with any code concept, earns the codebase rail.
 */
export function destinationsForVaultShape(shape: DestinationShape | null | undefined): ReadonlySet<DestinationId> {
  if (!shape || shape.map) return new Set(CODEBASE_DESTINATIONS);
  if (shape.organization) return new Set(ORGANIZATION_DESTINATIONS);
  if (isWikiShape(shape)) return new Set<DestinationId>(['library', 'map', 'automations', 'agents', 'git']);
  return new Set(CODEBASE_DESTINATIONS);
}

/**
 * The tiles the rail draws: `destinationsForVaultShape`, less `OFF_CODEBASE_RAIL` on the
 * codebase rail (a map, an empty folder or none) and less `NEEDS_ORGANIZATION_DOCUMENTS` on an
 * organization folder's until its first typed document. The wiki rail keeps its own.
 * A left-out destination in `busy`, one with a run going or a result unread, keeps its tile until
 * that settles, so a scheduled run never fails where no tile can say so.
 */
export function railDestinationsForVaultShape(
  shape: DestinationShape | null | undefined,
  busy: ReadonlySet<DestinationId> = new Set(),
): ReadonlySet<DestinationId> {
  const destinations = destinationsForVaultShape(shape);
  if (shape && isWikiShape(shape)) return destinations;
  const organization = shape && !shape.map && shape.organization;
  if (organization && shape.organizationDocuments) return destinations;
  const off = organization ? NEEDS_ORGANIZATION_DOCUMENTS : OFF_CODEBASE_RAIL;
  return new Set([...destinations].filter((id) => !off.has(id) || (BUSY_RETURNS.has(id) && busy.has(id))));
}

/**
 * Where the installed app's `/` sends a folder with no map: an organization folder with documents to
 * Today, one without to Teach the AI, which needs none, a wiki or its sources to the Wiki; `null` keeps the map.
 */
export function landingForVaultShape(shape: DestinationShape | null | undefined): 'today' | 'teach' | 'library' | null {
  if (!shape || shape.map) return null;
  if (shape.organization) return shape.organizationDocuments ? 'today' : 'teach';
  return isWikiShape(shape) ? 'library' : null;
}
