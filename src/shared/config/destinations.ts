import type { AppAddress } from '@/shared/lib/navigation/app-address';
import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import type navRailWords from '@/messages/en/navRail.json';

/**
 * The destinations, declared once: an entry of `DESTINATIONS` gives the rail its tile, the `G` keys their
 * letter, the shortcut sheet and the palette their rows, and an address the tile it lights. Adding one is
 * its entry, its words (`navRail`, the sheet's `goTo_<id>` and the palette's) and its view; the compiler
 * names what is missing.
 *
 * Navigation uses a leader key (`G`, then a letter), as GitHub and Linear do: ⌘1–⌘9 are the
 * browser's tab switches, and bare letters are taken (`D`, `F`, `?`, `/`). The time window lets
 * a person press `G` and change their mind.
 */

/** The kinds of folder a rail is drawn for; `none` is the rail without a folder. */
type FolderKind = 'codebase' | 'wiki' | 'organization' | 'example' | 'none';

/**
 * How a folder has a destination: with a tile, with one once a typed document exists (without one the
 * screen has nothing to show, so the tile would be an empty door), or by its key and address alone.
 */
type Presence = 'tile' | 'tile-with-documents' | 'key';

interface Door {
  /** The default address. Where context supplies another (a project's own page), that one wins. */
  address: AppAddress;
  /** The letter after the leader: the first letter, unless it collides, then another that still carries the meaning. */
  key: string;
  icon: AtlasIconName;
}

interface Destination extends Door {
  /** Its name on the rail, a word of `navRail`. */
  name: Exclude<keyof typeof navRailWords, 'hints' | 'usage'>;
  /** The folders that have it; one it does not name never shows it. */
  in: Partial<Record<FolderKind, Presence>>;
  /** Its seat on the rail: the group, and the place among the tiles of that group. */
  rail?: {
    group: RailGroup;
    place: number;
    /** The tile says its job in one line (`navRail.hints.<id>`). */
    hint?: true;
    /** The tile counts something; the rail must say what (`BadgedDestinationId`). */
    badge?: true;
    /** The tile comes back while a run goes or its result is unread, in a folder that leaves it out. */
    whileBusy?: true;
  };
  /** Without a tile of its own, the one its screen lights. */
  lights?: string;
  /** Addresses beside its own that light it: a screen under it, or an address that moved here. */
  alsoAt?: readonly string[];
}

/**
 * The rail's groups in order, a gap between two: an organization folder's own screens and what an agent
 * works from, then the loop of one piece of work in time order (what waits on you, an agent works, what
 * its ticket says, you review, you commit), then what is set up once, then what is the person's own.
 */
const RAIL_GROUPS = ['read', 'loop', 'setup', 'me'] as const;
type RailGroup = (typeof RAIL_GROUPS)[number];

/** In the order the shortcut sheet and the palette list them; the rail orders by `rail`. */
const DESTINATIONS = {
  // Where a person teaches the AI a job and has it done.
  teach: {
    address: { to: '/$locale/teach/' },
    // `t` belongs to Today, `e` to Measures, `a` to Agents and `c` to MCP; `h` is the letter of the word left.
    key: 'h', icon: 'teach', name: 'teach',
    in: { organization: 'tile' },
    rail: { group: 'read', place: 1, hint: true },
  },
  // What might break, what is owed and what arrived this week.
  today: {
    address: { to: '/$locale/today/' },
    key: 't', icon: 'today', name: 'today',
    in: { organization: 'tile-with-documents' },
    rail: { group: 'read', place: 2 },
  },
  // An organization folder's documents drawn as a graph: its map, so it takes the code map's name and
  // drawing, and the two never share a rail.
  organizationMap: {
    address: { to: '/$locale/organization-map/' },
    // `m` belongs to the code map; `n` for the nodes it draws.
    key: 'n', icon: 'map', name: 'map',
    in: { organization: 'tile-with-documents' },
    rail: { group: 'read', place: 3 },
  },
  // How one process of an organization runs, step by step.
  flow: {
    address: { to: '/$locale/flow/' },
    key: 'f', icon: 'flow', name: 'flow',
    in: { organization: 'tile-with-documents' },
    rail: { group: 'read', place: 4 },
  },
  // How a customer's organization runs. Files are added here, so its folder has no Wiki, whose screens
  // promise wiki pages this folder has none of.
  organization: {
    address: { to: '/$locale/organization/' },
    key: 'o', icon: 'organization', name: 'organization',
    in: { organization: 'tile' },
    rail: { group: 'read', place: 5 },
  },
  // Whether each goal's number has moved, read over time.
  measures: {
    address: { to: '/$locale/measures/' },
    // `m` belongs to the code map; `e` is the next free letter of the word.
    key: 'e', icon: 'measures', name: 'measures',
    in: { organization: 'tile-with-documents' },
    rail: { group: 'read', place: 6 },
  },
  // What the engineer sends, drafted from the organization folder.
  deliverables: {
    address: { to: '/$locale/deliverables/' },
    // `d` belongs to Docs and `l` to Library; `v` is the next letter of the word.
    key: 'v', icon: 'deliverables', name: 'deliverables',
    in: { organization: 'tile-with-documents' },
    rail: { group: 'read', place: 7 },
  },
  // What waits for a person, from every agent and screen (Needs you).
  forYou: {
    address: { to: '/$locale/for-you/' },
    // `f` belongs to Flow; `y` for the you it waits on.
    key: 'y', icon: 'forYou', name: 'forYou',
    in: { codebase: 'tile' },
    rail: { group: 'loop', place: 1, hint: true, badge: true },
  },
  map: {
    address: { to: '/$locale/topology/' },
    key: 'm', icon: 'map', name: 'map',
    in: { codebase: 'tile', wiki: 'tile', example: 'tile' },
    rail: { group: 'read', place: 8, hint: true },
    // `/docs` is its Documents view, `/all-projects` the small maps of what is open together.
    alsoAt: ['/', '/all-projects', '/docs', '/ontology/edit', '/ontology/studio'],
  },
  architecture: {
    // Harness decides where it lands: the tab left open, or its arrival rule.
    address: { to: '/$locale/architecture/' },
    // `a` belongs to Agents; the second consonant keeps Architecture mnemonic.
    key: 'r', icon: 'harness', name: 'architecture',
    in: { codebase: 'tile' },
    rail: { group: 'read', place: 9, hint: true },
  },
  library: {
    address: { to: '/$locale/library/' },
    key: 'l', icon: 'wiki', name: 'library',
    in: { codebase: 'tile', wiki: 'tile', none: 'tile' },
    rail: { group: 'read', place: 10, hint: true },
  },
  // Automation management owns schedules; execution context remains Map or Library. Last on the rail, so
  // its tile coming and going moves no other. Without a tile it keeps its Folder settings row and run doors;
  // an organization folder's automations do not run yet, so its rail does not offer them.
  automations: {
    address: { to: '/$locale/automations/' },
    // `u` — automation is a management utility, and `a` belongs to Agents.
    key: 'u', icon: 'automations', name: 'automations',
    in: { codebase: 'key', wiki: 'tile', organization: 'key' },
    rail: { group: 'setup', place: 4, whileBusy: true },
  },
  // Domains opens from Map's View menu.
  projects: {
    address: { to: '/$locale/projects/' },
    key: 'p', icon: 'overview', name: 'projects',
    in: { codebase: 'key', example: 'key' },
    lights: 'map',
    alsoAt: ['/project/'],
  },
  // Agent setup: install and connect work with progress, kept out of the settings sheet.
  agents: {
    address: { to: '/$locale/agents/' },
    key: 'a', icon: 'agents', name: 'agents',
    in: { codebase: 'tile', wiki: 'tile', organization: 'tile', none: 'tile' },
    rail: { group: 'setup', place: 1, hint: true, badge: true },
    alsoAt: ['/mcp'],
  },
  // Agents' use of this Mac's apps. Only a build with the hand, on a Mac, shows it (`useDestinationsHere`).
  atlasHand: {
    address: { to: '/$locale/atlas-hand/' },
    // `a` belongs to Agents and `h` to Teach the AI; `s` is the next free letter of the name.
    key: 's', icon: 'hand', name: 'atlasHand',
    in: { codebase: 'tile', wiki: 'tile', organization: 'tile', none: 'tile' },
    rail: { group: 'setup', place: 2, hint: true },
  },
  // What this Mac does now: CPU and memory, programs, ports and the disk. Only a Mac shows it (`useDestinationsOnThisSystem`).
  thisComputer: {
    address: { to: '/$locale/this-computer/' },
    // Every letter of its name is taken; `x` is one of the last free ones.
    key: 'x', icon: 'computer', name: 'thisComputer',
    in: { codebase: 'tile', wiki: 'tile', organization: 'tile', none: 'tile' },
    rail: { group: 'setup', place: 3, hint: true },
  },
  // One person's own days and abilities with agents, counted from the repository around a codebase folder.
  myConstellation: {
    address: { to: '/$locale/my-constellation/' },
    // `m` belongs to Map and `c` to MCP; `i` is the person speaking of themselves.
    key: 'i', icon: 'constellation', name: 'myConstellation',
    in: { codebase: 'tile' },
    rail: { group: 'me', place: 1, hint: true },
  },
  changes: {
    address: { to: '/$locale/changes/' },
    key: 'b', icon: 'merged', name: 'changes',
    in: { codebase: 'tile', example: 'tile', none: 'tile' },
    rail: { group: 'loop', place: 4, hint: true },
    alsoAt: ['/unknowns'],
  },
  git: {
    address: { to: '/$locale/git/' },
    key: 'g', icon: 'git', name: 'git',
    in: { codebase: 'tile', wiki: 'tile', organization: 'tile' },
    rail: { group: 'loop', place: 5, hint: true, badge: true },
  },
  // Which agent session works in which worktree; it reads a repository, not the open folder.
  workStatus: {
    address: { to: '/$locale/work-status/' },
    // `w` for worktrees, the rows it draws.
    key: 'w', icon: 'workshop', name: 'workStatus',
    in: { codebase: 'tile', none: 'tile' },
    rail: { group: 'loop', place: 2, hint: true },
  },
  // What each piece of an agent's work set out to do, and what came of it.
  tickets: {
    address: { to: '/$locale/tickets/' },
    // `t` belongs to Today and `c` to MCP; `k` keeps the word's hard sound.
    key: 'k', icon: 'ticket', name: 'tickets',
    in: { codebase: 'tile' },
    rail: { group: 'loop', place: 3, hint: true },
  },
} as const satisfies Record<string, Destination>;

/** Places inside a destination that keep a published `G` key and an address of their own. */
const INNER_DOORS = {
  // Ontology documents live inside Library; `/docs` is a link alias.
  docs: { address: { to: '/$locale/docs/' }, key: 'd', icon: 'wiki', inside: 'library' },
  // The Agents board's MCP lanes. `m` belongs to Map; `c` for the connectors it holds.
  mcp: { address: { to: '/$locale/agents/', search: { tab: 'mcp' } }, key: 'c', icon: 'agents', inside: 'agents' },
  // Review's Unverified tab. `q` for the questions it holds, kept from when it was its own destination.
  unverified: { address: { to: '/$locale/changes/', search: { view: 'unverified' } }, key: 'q', icon: 'merged', inside: 'changes' },
} as const satisfies Record<string, Door & { inside: RailDestinationId }>;

/** A destination of its own, as the rail, the sheet and the palette name it. */
export type RailDestinationId = keyof typeof DESTINATIONS;
/** Whatever a `G` key opens: a destination, or a place inside one. */
export type DestinationId = RailDestinationId | keyof typeof INNER_DOORS;

type IdsWhoseSeat<Seat> = { [Id in RailDestinationId]: (typeof DESTINATIONS)[Id] extends { rail: Seat } ? Id : never }[RailDestinationId];
/** The destinations whose tile counts something: the rail gives each its count. */
export type BadgedDestinationId = IdsWhoseSeat<{ badge: true }>;
/** The destinations whose tile says its job in one line. */
type HintedDestinationId = IdsWhoseSeat<{ hint: true }>;

const DECLARED: Readonly<Record<RailDestinationId, Destination & { lights?: RailDestinationId }>> = DESTINATIONS;
const DOORS: Readonly<Record<DestinationId, Door>> = { ...DESTINATIONS, ...INNER_DOORS };

const idsOf = <Id extends string>(entries: Readonly<Record<Id, unknown>>) => Object.keys(entries) as Id[];
const eachDoor = <Value>(read: (door: Door) => Value) =>
  Object.fromEntries(idsOf(DOORS).map((id) => [id, read(DOORS[id])])) as Record<DestinationId, Value>;

export const DESTINATION_IDS: readonly RailDestinationId[] = idsOf(DESTINATIONS);
export const DESTINATION_ADDRESS = eachDoor((door) => door.address);
export const DESTINATION_KEY = eachDoor((door) => door.key);
/** Each destination's drawing, so the rail, the palette and the settings doors show one icon per place. */
export const DESTINATION_ICON = eachDoor((door) => door.icon);

/** The tile a door is reached through: its own, or that of the destination it stands inside. */
export function destinationOfDoor(id: DestinationId): RailDestinationId {
  return id in INNER_DOORS ? INNER_DOORS[id as keyof typeof INNER_DOORS].inside : (id as RailDestinationId);
}

/** The word of `navRail` that names a destination, or the one a door stands inside. */
export function destinationName(id: DestinationId): Destination['name'] {
  return DECLARED[destinationOfDoor(id)].name;
}

/** The word of `navRail` that says a tile's job in one line; `null` for a tile whose name says it. */
export function destinationHint(id: RailDestinationId): `hints.${keyof typeof navRailWords.hints}` | null {
  return DECLARED[id].rail?.hint ? `hints.${id as HintedDestinationId}` : null;
}

/** The tile a destination's screen lights. */
export function litTileOf(id: RailDestinationId): RailDestinationId {
  return DECLARED[id].lights ?? id;
}

/** Every address prefix that lights a destination, the longest first, so `/organization-map` is not `/organization`. */
const PLACES = DESTINATION_IDS.flatMap((id) => {
  const own = (DECLARED[id].address.to ?? '').replace('/$locale', '').replace(/\/$/, '');
  return [own, ...(DECLARED[id].alsoAt ?? [])].map((at) => ({ at, id }));
}).sort((a, b) => b.at.length - a.at.length);

/** The destination a path without its language belongs to; `null` for a page outside them. O(destinations). */
export function destinationAt(path: string): RailDestinationId | null {
  return PLACES.find(({ at }) => (at === '/' ? path === at : path.startsWith(at)))?.id ?? null;
}

/** The rail's order: by group, then by place. A folder draws the ones it has. */
export const RAIL_ORDER: readonly RailDestinationId[] = RAIL_GROUPS.flatMap((group) =>
  DESTINATION_IDS.filter((id) => DECLARED[id].rail?.group === group).sort((a, b) => DECLARED[a].rail!.place - DECLARED[b].rail!.place),
);

/**
 * The indexes of `ids` where a gap opens: where the group changes after a first tile. A tool group
 * of one tile joins the next one instead, so a lone tool never stands between two gaps; the person's own
 * tile joins none.
 */
export function railGroupStarts(ids: readonly RailDestinationId[]): ReadonlySet<number> {
  const groupOf = (index: number) => DECLARED[ids[index]!].rail?.group ?? 'read';
  const runs = ids.flatMap((_, index) => (index === 0 || groupOf(index) !== groupOf(index - 1) ? [index] : []));
  const starts = new Set(runs.slice(1));
  runs.forEach((start, run) => {
    const next = runs[run + 1];
    if (next !== undefined && next - start === 1 && groupOf(start) !== 'read' && groupOf(next) !== 'me') starts.delete(next);
  });
  return starts;
}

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

export const MCP_CONNECTORS_ADDRESS: AppAddress = { to: '/$locale/agents/', search: { tab: 'mcp', mcp: 'connectors' } };

export const NAV_LEADER_KEY = 'g';

export const NAV_LEADER_WINDOW_MS = 1500;

export const DESTINATION_BY_KEY: Record<string, DestinationId> = Object.fromEntries(idsOf(DOORS).map((id) => [DESTINATION_KEY[id], id]));

function destinationsIn(folder: FolderKind): ReadonlySet<RailDestinationId> {
  return new Set(DESTINATION_IDS.filter((id) => DECLARED[id].in[folder]));
}

function tilesIn(folder: FolderKind, documents = false, busy: ReadonlySet<DestinationId> = new Set()): ReadonlySet<RailDestinationId> {
  const drawn = (id: RailDestinationId) => {
    const presence = DECLARED[id].in[folder];
    if (presence === undefined) return false;
    return presence === 'tile' || (presence === 'tile-with-documents' && documents) || (DECLARED[id].rail?.whileBusy === true && busy.has(id));
  };
  return new Set(DESTINATION_IDS.filter(drawn));
}

/** The destinations that open without a folder: their `G` keys answer, and the rail stays on them. */
export const FOLDER_OPTIONAL_DESTINATIONS = destinationsIn('none');

/** The rail drawn without a folder, on a destination that opens without one. */
export const FOLDER_OPTIONAL_RAIL_DESTINATIONS = tilesIn('none');

/**
 * Where the bundled example's `G` keys lead: what reads a codebase folder. Wiki, Agents, Harness and Git work
 * on a folder of one's own, which the example is not, and no agent waits in it, so no For you.
 */
export const EXAMPLE_DESTINATIONS = destinationsIn('example');

export const EXAMPLE_RAIL_DESTINATIONS = tilesIn('example');

/** The destinations only an organization folder has. */
export const ORGANIZATION_ONLY_DESTINATIONS: ReadonlySet<RailDestinationId> = new Set(
  DESTINATION_IDS.filter((id) => Object.keys(DECLARED[id].in).every((folder) => folder === 'organization')),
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
function folderKindOf(shape: DestinationShape | null | undefined): FolderKind {
  if (!shape || shape.map) return 'codebase';
  if (shape.organization) return 'organization';
  return isWikiShape(shape) ? 'wiki' : 'codebase';
}

/** What the open folder's `G` keys, shortcut sheet and palette reach, in the declared order. */
export function destinationsForVaultShape(shape: DestinationShape | null | undefined): ReadonlySet<RailDestinationId> {
  return destinationsIn(folderKindOf(shape));
}

/**
 * The tiles the rail draws. A left-out destination in `busy`, one with a run going or a result unread,
 * keeps its tile until that settles, so a scheduled run never fails where no tile can say so.
 */
export function railDestinationsForVaultShape(
  shape: DestinationShape | null | undefined,
  busy?: ReadonlySet<DestinationId>,
): ReadonlySet<RailDestinationId> {
  return tilesIn(folderKindOf(shape), shape?.organizationDocuments, busy);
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
