/** Playwright specs for the other screens: architecture, docs, agents, web surface, routes, gateway. */

export const rules = [
  {
    order: 415,
    command: 'pnpm test:e2e:sleeps && pnpm e2e:sleeps:check',
    reason: 'an e2e spec or the fixed-sleep gate changed; a spec may not add a waitForTimeout without a measurement-window note',
    matches: [/^tests\/e2e\/.+\.ts$/, /^scripts\/quality\/check-e2e-sleeps(?:\.test)?\.mjs$/],
  },
  {
    order: 430,
    command: 'pnpm exec playwright test tests/e2e/harness/harness-tab.spec.ts',
    reason: 'the Harness screen, its views or their addresses changed',
    matches: [/^src\/views\/architecture\//, /^tests\/e2e\/harness\/harness-tab\.spec\.ts$/],
  },
  {
    order: 760,
    // A control present on one screen only is invisible to a gate that loads a bare route.
    command: 'pnpm exec playwright test tests/e2e/gateway/touch-target-contract.spec.ts',
    reason: 'a shared tab or segmented control primitive changed',
    matches: [
      /^src\/shared\/ui\/controls\/tab-bar\.tsx$/,
      /^src\/shared\/ui\/fields\/segmented-control\.tsx$/,
    ],
  },
  {
    order: 720,
    command: 'pnpm exec playwright test tests/e2e/vault-session/vault-launch-chooser.spec.ts',
    reason: 'Playwright config or webServer behavior changed',
    matches: [/^playwright\.config\.ts$/],
  },
  {
    order: 730,
    command: 'pnpm exec playwright test tests/e2e/design-audits/overflow-sweep.spec.ts',
    reason: 'global CSS or Tailwind styling behavior changed',
    matches: [/^app\/(?:globals|styles\/[^/]+)\.css$/],
  },
  {
    order: 820,
    /*
     * Editing the docs surface must run the e2e specs that drive it (`.claude/rules/testing.md`: sweep
     * a screen's specs with the screen).
     */
    command:
      'pnpm exec playwright test tests/e2e/library/docs/docs-deeplink.spec.ts tests/e2e/design-audits/document-scroll-lock.spec.ts',
    reason: 'the docs surface changed — its e2e specs drive that screen by role and testid',
    matches: [
      /^src\/views\/docs-vault\/.+\.tsx?$/,
      /^src\/widgets\/docs-vault\/.+\.tsx?$/,
    ],
  },
  {
    order: 830,
    /*
     * Each spec drives these files: `agent-dock-interaction` via the rail and tab strip (its connect
     * panel census), `web-surface-smoke` for the degradation cards and tab address.
     */
    command:
      'pnpm exec playwright test tests/e2e/agents/agent-dock-interaction.spec.ts tests/e2e/web-surface-smoke.spec.ts',
    reason: 'the Agents destination changed — two e2e specs drive its tabs and its degradation cards',
    matches: [
      /^src\/views\/agents\/.+\.tsx?$/,
      /^src\/app\/agents-workspace\/.+\.tsx?$/,
      /^src\/features\/mcp-connectors\/.+\.tsx?$/,
      /^src\/widgets\/app-settings-menu\/ui\/agent-setup\/(?:AgentSetupSection|AgentSetupSectionLabel|VaultAgentSetupPanel|AgentSetupTroubleshooting|AgentSetupInspection|AgentConnectionStatus)\.tsx$/,
      /^src\/widgets\/app-settings-menu\/ui\/agent-setup\/agent-setup-chips\.ts$/,
      /^src\/widgets\/app-settings-menu\/model\/agent-setup\/[^/.]+\.ts$/,
    ],
  },
  {
    order: 850,
    // The web does not follow the app, so touching a capability bridge must also suggest the web smoke
    // test; the web is an unattended surface.
    command: 'pnpm exec playwright test tests/e2e/web-surface-smoke.spec.ts',
    reason: 'desktop capability bridge or local-vault entry changed — the web surface is unattended',
    matches: [
      /^src\/shared\/lib\/(?:vault-folder\/native-vault\/tauri-[a-z-]+|git\/tauri-git|llm-connection\/tauri-(?:secrets|llm))\.ts$/,
      /^src\/shared\/lib\/desktop-shell\/desktop-shell\.ts$/,
      /^src\/entities\/vault-session\/model\/local-vault\/[^/]+(?<!\.test)\.ts$/,
      /^src\/features\/first-run-starter\/ui\/FirstRunStarterModule\.tsx$/,
      /^src-tauri\//,
    ],
  },
  {
    order: 860,
    command: 'pnpm exec playwright test tests/e2e/vault-session/vault-switch-release.spec.ts',
    reason: 'a callback that can outlive a folder switch changed; no earlier folder may stay alive',
    matches: [
      /^src\/entities\/vault-session\/model\/local-vault\/use-(?:local-vault|vault-choice|vault-doc-writes)\.ts$/,
      /^src\/features\/vault-switch\//,
      /^src\/app\/talk\/Talk(?:Frame|Piece|Provider|Seat)\.tsx$/,
      /^src\/widgets\/acp-chat-panel\/model\/app-talk\/talk-(?:context|screens)\.ts$/,
      /^src\/views\/home\/ui\/HomePage\.tsx$/,
      /^src\/views\/home\/model\/(?:agent\/use-topology-agent-orchestration|keyboard\/use-topology-keyboard-tour|use-topology-vault-read-model|trail\/session-trail-store|trail\/use-footprint-trail)\.tsx?$/,
      /^src\/views\/library\/lib\/rounds\/use-rounds-runner\.ts$/,
      /^src\/shared\/lib\/use-latest-ref\.ts$/,
      /^src\/widgets\/ontology-map\/ui\/camera\/use-topology-(?:camera-navigation|overview-navigation|viewport-lifecycle)\.ts$/,
      /^tests\/e2e\/(?:vault-session\/vault-switch-release\.spec|heap-census)\.ts$/,
    ],
  },
  {
    order: 862,
    command: 'pnpm exec playwright test tests/e2e/first-run/example-folder.spec.ts',
    reason: 'the example folder or something kept per folder changed; reading the example stores nothing',
    matches: [
      /^src\/features\/vault-ontology\/ui\/OntologyLiveBaselineInit\.tsx$/,
      /^src\/entities\/knowledge-graph\/lib\/ontology-tree\/changes\//,
      /^src\/views\/home\/model\/map-canvas\/(?:hex-board-placement-store|use-flat-placed-store)\.ts$/,
      /^samples\/storefront(?:\.ko)?\//,
      /^tests\/e2e\/first-run\/example-folder\.spec\.ts$/,
    ],
  },
  {
    order: 870,
    // One spec measures the Unknowns pipeline's row and one its list at 3,150 rows; the reader's rows are
    // their input.
    command:
      'pnpm exec playwright test tests/e2e/unknowns/unknowns-screen.spec.ts tests/e2e/unknowns/unknowns-list-window.spec.ts',
    reason: 'the Unknowns screen or its reader changed — two e2e specs measure its pipeline row and long list',
    matches: [
      /^src\/views\/unknowns\//,
      /^src-tauri\/crates\/(?:vault-screens\/src\/open_vault|vault-document\/src)\/recorded_unknowns\.rs$/,
    ],
  },
  {
    order: 880,
    // Two specs drive the organization folder's door, screen and turns, and one measures its list at
    // 3,000 documents; the crate's overview and the write judge are their input.
    command:
      'pnpm exec playwright test tests/e2e/organization/organization-folder-door.spec.ts tests/e2e/organization/organization-screen.spec.ts tests/e2e/organization/organization-list-window.spec.ts',
    reason: 'the Organization screen, its judge or its reader changed — three e2e specs drive its door, rows, turns and long list',
    matches: [
      /^src\/views\/organization\//,
      /^src\/features\/acp-session\/model\/permissions\/(?:organization-write-judge|request-verdict)\.ts$/,
      /^src\/shared\/lib\/vault-folder\/native-vault\/tauri-organization\.ts$/,
      /^src-tauri\/crates\/open-folder\/src\/contents\.rs$/,
      /^src-tauri\/crates\/(?:vault-screens\/src\/organization|organization-documents\/src)\//,
    ],
  },
  {
    order: 882,
    command: 'pnpm exec playwright test tests/e2e/organization/teach-job.spec.ts',
    reason: 'Teach the AI, its quiet turn or its files changed — one spec teaches a job, leaves, returns and goes on after a failure',
    matches: [
      /^src\/views\/teach-ai\//,
      /^src\/features\/acp-session\/model\/quiet-turn\//,
      /^src\/shared\/lib\/organization\/taught-jobs\.ts$/,
      /^tests\/e2e\/organization\/teach-job\.spec\.ts$/,
    ],
  },
  {
    order: 885,
    command: 'pnpm exec playwright test tests/e2e/app-shell/title-band-moves-window.spec.ts',
    reason: "what a press on the window's title band reaches changed, on the maps or on a page's bar",
    matches: [
      /^src\/shared\/ui\/layout\/(?:title-bar-drag-strip|page-header-bar)\.tsx$/,
      /^src\/views\/home\/ui\/HomePage\.tsx$/,
      /^src\/views\/organization-map\/ui\/OrganizationMapPage\.tsx$/,
      /^src\/widgets\/app-nav-rail\/ui\/AppNavRail\.tsx$/,
      /^tests\/e2e\/app-shell\/title-band-moves-window\.spec\.ts$/,
    ],
  },
  {
    order: 886,
    command: 'pnpm exec playwright test tests/e2e/library/library.spec.ts tests/e2e/agents/agents-page-box.spec.ts',
    reason: "the page bar or its toolbar row changed — two e2e specs measure where a page's actions stand in it",
    matches: [/^src\/shared\/ui\/layout\/page-header-bar\.tsx$/],
  },
  {
    order: 1020,
    // A route is the input of three gates: the decision ledger (`decisions:check`), accessibility
    // classification (`audited-route-coverage`), and the two ratchets that measure contrast.
    command:
      'pnpm exec playwright test tests/e2e/design-audits/a11y-ratchet.spec.ts tests/e2e/design-audits/contrast-ratchet.spec.ts',
    reason: 'a route was added or changed — it must be classified into the a11y/contrast ratchets',
    matches: [/^src\/app\/routes\/(?:[^/-][^/]*\/)*[^/-][^/]*(?<!\.test)\.tsx$/],
  },
];
