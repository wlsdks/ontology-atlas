export const rules = [
  {
    order: 5207,
    command: 'pnpm exec playwright test tests/e2e/gateway/download-scroll-budget.spec.ts',
    reason: "the overview's scroll frame budget changed",
    matches: [
      /^src\/views\/download\/ui\/overview\/(?:[\w-]+\/)*(?![^/]*\.test\.)[\w.-]+\.(?:tsx?|css)$/,
      /^src\/views\/download\/lib\/scene\/(?![^/]*\.test\.)[\w-]+\.ts$/,
    ],
  },
  {
    order: 5208,
    command: 'pnpm exec playwright test tests/e2e/gateway/download-still.spec.ts',
    reason: "the overview's reduced-motion and no-script stillness changed",
    matches: [
      /^src\/views\/download\/ui\/overview\/(?:[\w-]+\/)*(?![^/]*\.test\.)[\w.-]+\.(?:tsx?|css)$/,
      /^src\/views\/download\/lib\/scene\/(?![^/]*\.test\.)[\w-]+\.ts$/,
    ],
  },
  {
    order: 5210,
    command: 'pnpm exec playwright test tests/e2e/gateway/overview-scenes.spec.ts',
    reason: "the overview's scenes, their buttons or their turns changed",
    matches: [
      /^src\/views\/download\/ui\/overview\/(?:[\w-]+\/)*(?![^/]*\.test\.)[\w.-]+\.(?:tsx?|css)$/,
      /^src\/views\/download\/lib\/scene\/(?![^/]*\.test\.)[\w-]+\.ts$/,
      /^src\/i18n\/boot-script\.ts$/,
    ],
  },
  {
    order: 5209,
    command: 'pnpm exec playwright test tests/e2e/site/website-page-fit.spec.ts',
    reason: "the website's own pages, their copy or a style they wear changed",
    matches: [
      /^src\/views\/download\/ui\/(?:[\w-]+\/)*(?![^/]*\.test\.)[\w-]+\.tsx$/,
      /^src\/app\/providers\/GatewayShell\.tsx$/,
      /^messages\/[a-z]{2}\/(?:download|overview|gatewayNav|footer)\.json$/,
      /^app\/styles\/(?:site|lang-cjk|base-responsive|base-foundation|tokens)\.css$/,
    ],
  },
  {
    order: 5212,
    command:
      'pnpm exec playwright test tests/e2e/git/git-bar.spec.ts tests/e2e/git/git-commit-detail.spec.ts tests/e2e/git/git-page-box.spec.ts',
    reason: 'the Git screen, its bar or the reader of a commit changed',
    matches: [
      /^src\/views\/git\/(?:ui|model)\/(?:[\w-]+\/)*(?![^/]*\.test\.)[\w-]+\.tsx?$/,
      /^src\/widgets\/git-repository\/ui\/(?:[\w-]+\/)*(?![^/]*\.test\.)[\w-]+\.tsx$/,
      /^src\/widgets\/atlas-git-panel\/ui\/(AtlasGitPanel|GitWorkbench|StepList|PullScopePane|PendingDocumentPane|RestoreResultLine|CommitDetail)\.tsx$/,
      /^src\/widgets\/atlas-git-panel\/ui\/commit-detail\/[^/]+\.tsx$/,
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
      /^src\/shared\/lib\/library\/(?:use-cited-passage|citation-tree|citation-words)\.ts$/,
      /^src\/shared\/ui\/citation\/(?!.*\.test\.tsx?$).+\.tsx?$/,
      /^src\/shared\/lib\/library\/source-text-client\.ts$/,
    ],
  },
  {
    order: 5227,
    command: 'pnpm exec playwright test tests/e2e/library/wiki/library-wiki-citations.spec.ts',
    reason: 'the citation a page, a report and the chat share changed, or one of the places that draw it',
    matches: [
      /^src\/shared\/ui\/citation\/(?!.*\.test\.tsx?$).+\.tsx?$/,
      /^src\/shared\/lib\/library\/(?:use-cited-passage|citation-tree|citation-words)\.ts$/,
      /^src\/widgets\/agent-talk-panel\/ui\/chat-markdown\/(?!.*\.test\.tsx?$).+\.tsx$/,
      /^src\/views\/library\/ui\/questions\/desk\/DeskReport\.tsx$/,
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
]
