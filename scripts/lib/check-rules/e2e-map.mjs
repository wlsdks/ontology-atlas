/** Playwright specs that drive the map and its ontology panels. */

export const rules = [
  {
    order: 800,
    command: 'pnpm exec playwright test tests/e2e/contextual-meaning-editor.spec.ts',
    reason: 'ontology change-review rendering changed',
    matches: [
      /^src\/features\/ontology-change-review\/ui\/OntologyChangeReview\.tsx$/,
    ],
  },
  {
    order: 810,
    command: 'pnpm exec playwright test tests/e2e/gateway/touch-target-contract.spec.ts',
    reason: 'selected-node panel touch targets changed',
    matches: [
      /^src\/widgets\/ontology-map\/ui\/OntologyMapDetailPanel\.tsx$/,
      /^src\/widgets\/ontology-map\/ui\/detail-panel\/[\w-]+\.tsx?$/,
    ],
  },
  {
    order: 820,
    command: 'pnpm exec playwright test tests/e2e/map/map-arrange-recovery.spec.ts',
    reason: 'how the map asks for its layout, keeps the last one, or recovers from a refused one changed',
    matches: [
      /^src\/shared\/lib\/open-vault\/(?:flat-layout-client|view-layout\/[\w-]+)\.ts$/,
      /^src\/widgets\/ontology-map\/flat-graph\/(?:flat-layout-request|running-layout|scene)\.ts$/,
      /^src\/widgets\/ontology-map\/model\/(?:map-model|board\/hex-board-answer)\.ts$/,
      /^src\/widgets\/ontology-map\/ui\/world\/(?:lifecycle|assembly)\/(?!.*\.test\.)[\w-]+\.ts$/,
      /^src-tauri\/crates\/vault-screens\/src\/open_vault\/layout\.rs$/,
      /^tests\/e2e\/fake-layout-command\.ts$/,
    ],
  },
];
