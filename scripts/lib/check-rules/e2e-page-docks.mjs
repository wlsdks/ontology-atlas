/** Playwright specs for a page's conversation dock, Moru who stands for it, and what the conversation shows. */

const SPECS = [
  'agents/moru-on-the-map', 'agents/moru-on-the-title-line', 'agents/conversation-door', 'agents/talk-beside-a-page',
  'agents/permission-card-in-view', 'agents/permission-decision-paint', 'agents/chat-wiki-rows',
  'agents/agent-turn-survives-navigation', 'library/compile/writing-list',
];

export const rules = [
  {
    order: 887,
    command: `pnpm exec playwright test ${SPECS.map((name) => `tests/e2e/${name}.spec.ts`).join(' ')}`,
    reason: 'where Moru stands, how a dock opens or shuts, or what the conversation shows changed',
    // These files reach more than the specs named here, so the merge smoke set runs beside them.
    additive: true,
    matches: [
      /^src\/features\/(?:moru|agent-undo)\/.+(?<!\.test)\.tsx?$/,
      /^src\/app\/talk\/.+(?<!\.test)\.tsx?$/,
      /^src\/shared\/ui\/agent-dock\/.+(?<!\.test)\.tsx?$/,
      /^src\/widgets\/agent-talk-panel\/.+(?<!\.test)\.tsx?$/,
      /^src\/views\/library\/ui\/(?:LibraryPage\.tsx|agent\/.+(?<!\.test)\.tsx?)$/,
      /^tests\/e2e\/(?:library-work-harness|agents\/wiki-turn|agents\/agent-turn-on-map)\.ts$/,
    ],
  },
];
