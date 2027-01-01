/**
 * The message namespaces each part of the installed app reads, one `messages/<locale>/<namespace>.json`
 * file each: the layout's, and what each screen reads beyond them. The layout's route fetches its own and
 * the matched screen's together, before either renders (`src/app/routes/$locale/_app/route.tsx`). A feature
 * that keeps its words in its own folder is on neither list (`FEATURE_NAMESPACES`).
 * `workbench-namespaces.contract.test.ts` walks the import graph from the layout and from each screen route and
 * fails when a list and the namespaces that code reads differ in either direction.
 */
export const LAYOUT_NAMESPACES = [
  'agentTalk',
  'agentActivity',
  'agentDefaults',
  'agentUndo',
  'appOnly',
  'appUpdate',
  'atlasGit',
  'edgeTypes',
  'edgeTypesPlain',
  'failures',
  'featuresMisc',
  'firstRun',
  'firstRunStarter',
  'kinds',
  'leaveQuestion',
  'library',
  'locale',
  'macHandRecord',
  'macHandTalk',
  'mapEntry',
  'messagePictures',
  'moru',
  'nav',
  'navRail',
  'ontologyBlocks',
  'ontologyChangeReview',
  'organization',
  'projects',
  'searchWidgets',
  'settings',
  'settingsAbout',
  'settingsAgents',
  'settingsFolder',
  'settingsGathered',
  'settingsPrivacy',
  'settingsScreen',
  'settingsSearch',
  'settingsSheet',
  'statusBar',
  'talkBox',
  'terminal',
  'topology',
  'unknowns',
  'vaultSwitch',
  'workCard',
] as const;

/** What the app's talk reads beyond the layout: its words come with its code, after the first screen (`src/app/talk/talk-piece.ts`). */
export const TALK_NAMESPACES = ['agentSetup', 'analysisWorkbench', 'saveTextFile', 'vaultAgentPanel'] as const;

/** What the panel of this computer reads beyond the layout on a screen that is not Work, brought at its first press (`src/app/providers/StatusBarSeat.tsx`). */
export const COMPUTER_NAMESPACES = ['codeFolder', 'workStatus'] as const;

/** What the window for a new worktree reads beyond the layout on a screen that is not Work, brought at its first press (`src/app/providers/NewWorktreeSeat.tsx`). */
export const NEW_WORKTREE_NAMESPACES = ['codeFolder', 'ruleVersions', 'workStatus'] as const;

/** What the list of scopes tickets went beyond reads beyond the map, brought as its lens opens (`src/views/home/ui/map-panels/OutsideLensApart.tsx`). */
export const OUTSIDE_LENS_NAMESPACES = ['tickets'] as const;

const MAP_NAMESPACES = [
  'analysisWorkbench',
  'codeFolder',
  'codeReader',
  'conceptIndex',
  'conceptPanel',
  'conceptReach',
  'conceptSections',
  'constellations',
  'copyFilePath',
  'docsVault',
  'editProvenance',
  'fullDetail',
  'mapAnalysis',
  'mapDial',
  'mapRelief',
  'mapStart',
  'meaningEditor',
  'metadata',
  'projectFreshness',
  'publicQuickActions',
  'summaryFreshness',
  'topologyWidgets',
  'vaultAgentPanel',
  'vaultOpenGuide',
  'vaultWidgets',
] as const;

/** Keyed by the screen's route id. */
export const SCREEN_NAMESPACES = {
  '/$locale/_app/agents': ['agentConnect', 'agentSetup', 'agents', 'connectors', 'docsVault', 'gitBriefing', 'metadata', 'openVaultCta', 'pageList', 'termHints'],
  '/$locale/_app/all-projects': ['metadata'],
  '/$locale/_app/architecture': ['codeFolder', 'conceptSections', 'harness', 'harnessConflicts', 'harnessExperiments', 'harnessImprove', 'harnessSkipAsking', 'harnessStart', 'metadata', 'pageList', 'previewStage', 'ruleVersions', 'vaultWidgets'],
  '/$locale/_app/atlas-hand': ['macHand', 'metadata'],
  '/$locale/_app/automations': ['automations', 'changeBriefing', 'codeFolder', 'metadata', 'openVaultCta'],
  '/$locale/_app/changes': ['agentConnect', 'askedDocument', 'branchReview', 'changeBriefing', 'changeDigest', 'codeFolder', 'conceptReach', 'conceptSections', 'docsVault', 'fullDetail', 'gitBriefing', 'metadata', 'openVaultCta', 'pageList', 'prBriefing', 'releases', 'vaultWidgets'],
  '/$locale/_app/docs': ['agentFiles', 'conceptSections', 'constellations', 'copyFilePath', 'docsVault', 'editProvenance', 'metadata', 'ontologyRelations', 'saveTextFile', 'skillParity', 'vaultWidgets'],
  '/$locale/_app/for-you': ['askedDocument', 'codeFolder', 'conceptReach', 'conceptSections', 'docsVault', 'forYou', 'metadata', 'openVaultCta', 'pageList', 'vaultWidgets', 'workStatus'],
  '/$locale/_app/git': ['codeReader', 'metadata', 'pageList'],
  // The root address chooses between the first run and the map, so it reads both.
  '/$locale/_app/': [...MAP_NAMESPACES, 'gitBriefing'],
  '/$locale/_app/library': ['codeFolder', 'conceptSections', 'docsVault', 'libraryImport', 'metadata', 'ontologyRelations', 'openVaultCta', 'pageList', 'saveTextFile', 'vaultWidgets', 'wikiParts'],
  '/$locale/_app/deliverables': ['agentConnect', 'download', 'gatewayNav', 'metadata', 'notFound', 'openVaultCta'],
  '/$locale/_app/flow': ['agentConnect', 'download', 'gatewayNav', 'metadata', 'notFound', 'openVaultCta'],
  '/$locale/_app/measures': ['agentConnect', 'download', 'gatewayNav', 'metadata', 'notFound', 'openVaultCta'],
  '/$locale/_app/my-constellation': ['metadata', 'myConstellation', 'openVaultCta'],
  '/$locale/_app/organization': ['agentConnect', 'download', 'gatewayNav', 'libraryImport', 'metadata', 'notFound', 'openVaultCta', 'teachAi'],
  '/$locale/_app/organization-map': ['download', 'gatewayNav', 'metadata', 'notFound', 'vaultWidgets'],
  '/$locale/_app/project/fallback': ['copyFilePath', 'editProvenance', 'metadata', 'openVaultCta', 'projectFreshness', 'projectPages', 'vaultWidgets'],
  '/$locale/_app/project/new': ['metadata', 'openVaultCta', 'projectFreshness', 'projectPages', 'vaultWidgets'],
  '/$locale/_app/projects': ['metadata', 'openVaultCta', 'projectPages'],
  '/$locale/_app/teach': ['agentSetup', 'download', 'gatewayNav', 'metadata', 'notFound', 'openVaultCta', 'pageList', 'teachAi'],
  '/$locale/_app/tickets': ['codeFolder', 'metadata', 'pageList', 'tickets', 'workStatus'],
  '/$locale/_app/today': ['download', 'gatewayNav', 'metadata', 'notFound', 'openVaultCta'],
  '/$locale/_app/this-computer': ['codeFolder', 'metadata', 'thisComputer', 'workStatus'],
  '/$locale/_app/topology': MAP_NAMESPACES,
  '/$locale/_app/work-status': ['codeFolder', 'metadata', 'ruleVersions', 'vaultWidgets', 'workStatus'],
} as const satisfies Record<string, readonly string[]>;

/** The layout's namespaces and those of every screen among the matched routes. */
export function workbenchNamespacesFor(routeIds: readonly string[]): string[] {
  const screens = routeIds.flatMap((routeId) => (Object.hasOwn(SCREEN_NAMESPACES, routeId) ? SCREEN_NAMESPACES[routeId as keyof typeof SCREEN_NAMESPACES] : []));
  return [...new Set([...LAYOUT_NAMESPACES, ...screens])];
}
