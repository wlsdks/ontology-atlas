/**
 * The message namespaces each part of the installed app reads, one `messages/<locale>/<namespace>.json`
 * file each: the layout's, and what each screen reads beyond them. The layout's route fetches its own and
 * the matched screen's together, before either renders (`src/app/routes/$locale/_app/route.tsx`).
 * `workbench-namespaces.contract.test.ts` walks the import graph from the layout and from each screen route and
 * fails when a list and the namespaces that code reads differ in either direction.
 */
export const LAYOUT_NAMESPACES = [
  'acpChat',
  'agentActivity',
  'agentAttention',
  'agentDefaults',
  'agentUndo',
  'appOnly',
  'appUpdate',
  'edgeTypes',
  'edgeTypesPlain',
  'failures',
  'featuresMisc',
  'firstRun',
  'firstRunStarter',
  'grayArea',
  'kinds',
  'leaveQuestion',
  'library',
  'locale',
  'mapEntry',
  'nav',
  'navRail',
  'ontologyBlocks',
  'ontologyChangeReview',
  'organization',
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
  'topology',
  'unknowns',
  'vaultSwitch',
  'workCard',
] as const;

const MAP_NAMESPACES = [
  'agentSetup',
  'analysisWorkbench',
  'atlasGit',
  'codeReader',
  'conceptIndex',
  'conceptPanel',
  'conceptReach',
  'constellations',
  'copyFilePath',
  'docsVault',
  'editProvenance',
  'fullDetail',
  'mapAnalysis',
  'mapDial',
  'mapRelief',
  'meaningEditor',
  'metadata',
  'projectFreshness',
  'publicQuickActions',
  'saveTextFile',
  'summaryFreshness',
  'topologyWidgets',
  'vaultAgentPanel',
  'vaultOpenGuide',
  'vaultWidgets',
] as const;

/** Keyed by the screen's route id. */
export const SCREEN_NAMESPACES = {
  '/$locale/_app/agents': ['agentConnect', 'agentSetup', 'agents', 'connectors', 'docsVault', 'gitBriefing', 'metadata', 'nativeErrors', 'openVaultCta', 'termHints'],
  '/$locale/_app/architecture': ['agentConnect', 'agentSetup', 'agents', 'connectors', 'docsVault', 'gitBriefing', 'harness', 'harnessConflicts', 'harnessExperiments', 'harnessImprove', 'harnessSkipAsking', 'metadata', 'nativeErrors', 'openVaultCta', 'previewStage', 'termHints'],
  '/$locale/_app/automations': ['automations', 'metadata', 'openVaultCta'],
  '/$locale/_app/changes': ['agentConnect', 'branchReview', 'changeBriefing', 'changeDigest', 'fullDetail', 'gitBriefing', 'metadata', 'nativeErrors', 'openVaultCta', 'prBriefing', 'previewStage', 'releases'],
  '/$locale/_app/docs': ['agentFiles', 'copyFilePath', 'docsVault', 'editProvenance', 'metadata', 'ontologyRelations', 'saveTextFile', 'skillParity', 'vaultWidgets'],
  '/$locale/_app/for-you': ['forYou', 'harnessImprove', 'metadata', 'openVaultCta'],
  '/$locale/_app/git': ['atlasGit', 'metadata', 'nativeErrors'],
  // The root address chooses between the first run and the map, so it reads both.
  '/$locale/_app/': [...MAP_NAMESPACES, 'gitBriefing'],
  '/$locale/_app/library': ['docsVault', 'libraryImport', 'metadata', 'nativeErrors', 'openVaultCta', 'saveTextFile', 'vaultWidgets'],
  '/$locale/_app/deliverables': ['agentConnect', 'download', 'gatewayNav', 'metadata', 'nativeErrors', 'notFound', 'openVaultCta'],
  '/$locale/_app/flow': ['agentConnect', 'download', 'gatewayNav', 'metadata', 'notFound', 'openVaultCta'],
  '/$locale/_app/measures': ['agentConnect', 'download', 'gatewayNav', 'metadata', 'notFound', 'openVaultCta'],
  '/$locale/_app/organization': ['agentConnect', 'download', 'gatewayNav', 'libraryImport', 'metadata', 'nativeErrors', 'notFound', 'openVaultCta'],
  '/$locale/_app/organization-map': ['download', 'gatewayNav', 'metadata', 'notFound'],
  '/$locale/_app/project/fallback': ['copyFilePath', 'editProvenance', 'metadata', 'openVaultCta', 'projectFreshness', 'projectPages'],
  '/$locale/_app/project/new': ['metadata', 'openVaultCta', 'projectFreshness', 'projectPages'],
  '/$locale/_app/projects': ['metadata', 'openVaultCta', 'projectPages'],
  '/$locale/_app/today': ['download', 'gatewayNav', 'metadata', 'nativeErrors', 'notFound', 'openVaultCta'],
  '/$locale/_app/topology': MAP_NAMESPACES,
  '/$locale/_app/work-status': ['atlasGit', 'metadata', 'previewStage', 'workStatus'],
} as const satisfies Record<string, readonly string[]>;

/** The layout's namespaces and those of every screen among the matched routes. */
export function workbenchNamespacesFor(routeIds: readonly string[]): string[] {
  const screens = routeIds.flatMap((routeId) => (Object.hasOwn(SCREEN_NAMESPACES, routeId) ? SCREEN_NAMESPACES[routeId as keyof typeof SCREEN_NAMESPACES] : []));
  return [...new Set([...LAYOUT_NAMESPACES, ...screens])];
}
