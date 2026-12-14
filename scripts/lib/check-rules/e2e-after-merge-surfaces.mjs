export const rules = [
  {
    order: 5207,
    command: 'pnpm exec playwright test tests/e2e/gateway/download-scroll-budget.spec.ts',
    reason: "the download page's scroll frame budget changed",
    matches: [
      /^src\/views\/download\/ui\/DownloadPage\.tsx$/,
      /^src\/views\/download\/ui\/(?:MapSteps|store\/(?:StoreCommit|OpenFeature))\.tsx$/,
      /^src\/views\/download\/ui\/(?:hero\/)?[A-Za-z]+Section\.tsx$/,
      /^app\/styles\/gateway\.css$/,
      /^src\/views\/download\/ui\/release\/[A-Za-z]+\.tsx$/,
    ],
  },
  {
    order: 5208,
    command: 'pnpm exec playwright test tests/e2e/gateway/download-still.spec.ts',
    reason: "the download page's reduced-motion and no-script stillness changed",
    matches: [
      /^src\/views\/download\/ui\/DownloadPage\.tsx$/,
      /^src\/views\/download\/ui\/(?:MapSteps|store\/(?:StoreCommit|OpenFeature))\.tsx$/,
      /^src\/views\/download\/ui\/(?:hero\/)?[A-Za-z]+Section\.tsx$/,
      /^app\/styles\/gateway\.css$/,
      /^src\/views\/download\/ui\/release\/[A-Za-z]+\.tsx$/,
    ],
  },
  {
    order: 5211,
    command: 'pnpm exec playwright test tests/e2e/gateway/gateway-reading-reach.spec.ts',
    reason: "the guide chapter picker's reach on narrow screens changed",
    matches: [
      /^src\/views\/gateway-doc\/ui\/GatewayDocPage\.tsx$/,
      /^src\/widgets\/gateway-chrome\/ui\/GatewayNav\.tsx$/,
    ],
  },
  {
    order: 5212,
    command: 'pnpm exec playwright test tests/e2e/git/git-workbench-stacked-floor.spec.ts tests/e2e/git/git-track-geometry.spec.ts',
    reason: 'the Git workbench at the window floor or its sync track changed',
    matches: [
      /^src\/widgets\/atlas-git-panel\/ui\/(AtlasGitPanel|DesktopBody|GitWorkbench|StepList|PullScopePane|PendingDocumentPane|remote-controls|setup-panels)\.tsx$/,
      /^src\/widgets\/atlas-git-panel\/ui\/sync-track\/[^/]+\.tsx$/,
      /^src\/widgets\/atlas-git-panel\/model\/track-model\.ts$/,
      /^src\/widgets\/atlas-git-panel\/ui\/CommitDetail\.tsx$/,
      /^src\/widgets\/atlas-git-panel\/ui\/commit-detail\/[^/]+\.tsx$/,
    ],
  },
  {
    order: 5219,
    command: 'pnpm exec playwright test tests/e2e/library/sources-home.spec.ts',
    reason: "the Sources home overview changed; this spec presses its rows and measures its overflow, and other library specs that draw it keep the smoke sweep",
    additive: true,
    matches: [
      /^src\/widgets\/library-sources-overview\/.+(?<!\.test)\.tsx?$/,
    ],
  },
  {
    order: 5222,
    command: 'pnpm exec playwright test tests/e2e/library/answers/library-question-desk.spec.ts',
    reason: 'the library question desk changed',
    matches: [
      /^src\/views\/library\/ui\/questions\/LibraryQuestionDesk\.tsx$/,
      /^src\/views\/library\/ui\/questions\/desk\/[^/]+\.tsx?$/,
    ],
  },
  {
    order: 5223,
    command: 'pnpm exec playwright test tests/e2e/library/library-renderer-disposal.spec.ts',
    reason: "the library constellation renderer's disposal changed",
    matches: [
      /^src\/views\/library\/ui\/LibraryConstellations\.tsx$/,
      /^src\/views\/library\/ui\/first-run\/LibraryConstellation\.tsx$/,
    ],
  },
  {
    order: 5224,
    command: 'pnpm exec playwright test tests/e2e/library/wiki/library-wiki-reader.spec.ts',
    reason: 'the library wiki reader or the source passage it reads on a press changed',
    matches: [
      /^src\/views\/library\/ui\/(?:check-report|wiki)\/[^/]+\.tsx?$/,
      /^src\/views\/library\/model\/reader\/(?:reader-landing|wiki-reader-facts|use-wiki-reader-facts)[^/]*\.tsx?$/,
      /^src\/views\/library\/lib\/sources\/use-cited-passage\.ts$/,
      /^src\/shared\/lib\/library\/source-(?:passage|units|zip|markup-scan)\.ts$/,
    ],
  },
  {
    order: 5225,
    command: 'pnpm exec playwright test tests/e2e/automations/automation-builder-widths.spec.ts',
    reason: "the automation builder's chain, inset or blocks changed",
    matches: [
      /^src\/views\/automations\/ui\/(?:AutomationBuilder|AutomationChain|AutomationBlockInset|AutomationBlockGlyph)\.tsx$/,
      /^src\/views\/automations\/ui\/automation-builder\.module\.css$/,
    ],
  },
  {
    order: 5226,
    command: 'pnpm exec playwright test tests/e2e/app-shell/page-header-meta-line.spec.ts',
    reason: "the page header bar's row or its meta's place changed",
    matches: [
      /^src\/shared\/ui\/layout\/page-header-(?:bar\.tsx|meta-fit\.ts)$/,
    ],
  },
  {
    order: 5227,
    command: 'pnpm exec playwright test tests/e2e/vault-session/door-namesake-place.spec.ts',
    reason: "the door's place line under a folder name changed",
    matches: [
      /^src\/features\/vault-switch\/ui\/(?:DoorPlaceLine|DoorRecentVaultList)\.tsx$/,
      /^src\/features\/vault-switch\/lib\/(?:place-fit|recent-vault-row)\.ts$/,
    ],
  },
]
