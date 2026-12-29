export const VOCABULARY = {
  folderSecondNames: {
    applies: ['ko'],
    notApplicable: {
      ja: "the glossary fixes フォルダ as the only name for the person's folder; no second name existed to ban",
      zh: "the glossary fixes 文件夹 as the only name for the person's folder; no second name existed to ban",
    },
    ko: {
      words: ['볼트', '워크스페이스', 'vault'],
      identifier: /(?:pnpm\s+[a-z:-]*vault[a-z:-]*|[a-z_]*vault[a-z_]*\s*\(|validate_vault|workspace_brief)/i,
    },
  },
  rendererName: {
    applies: ['ko'],
    notApplicable: {
      ja: 'マップ is the only name for the map screen in the glossary; no loanword variant exists to ban',
      zh: '地图 is the only name for the map screen in the glossary; no loanword variant exists to ban',
    },
    ko: { words: ['토폴로지'] },
  },
  projectKindWord: {
    applies: ['ko'],
    notApplicable: {
      ja: 'the empty-map check reads a Korean overload of the project word; プロジェクト is one term in the glossary',
      zh: 'the empty-map check reads a Korean overload of the project word; 项目 is one term in the glossary',
    },
    ko: { word: '프로젝트' },
  },
  nodeWord: {
    applies: ['ko'],
    notApplicable: {
      ja: 'the glossary writes 概念 and never lists ノード as a candidate, so there is no second name to ban',
      zh: 'the glossary writes 概念 and never lists 节点 as a candidate, so there is no second name to ban',
    },
    ko: { banned: ['노드'] },
  },
  internalTerms: {
    applies: ['ko'],
    notApplicable: {
      ja: 'the list is Korean team jargon that leaked into labels; ja has no measured leak',
      zh: 'the list is Korean team jargon that leaked into labels; zh has no measured leak',
    },
    ko: {
      terms: [
        // Stop is one word: a sentence that says to press it must find the button.
        { term: '멈추기', tolerated: [], inLabels: true },
        { term: '인계문', tolerated: [], inLabels: true },
        { term: '핸드오프', tolerated: [], inLabels: true },
        { term: '담는 것', tolerated: [], inLabels: true },
        { term: '속한 곳', tolerated: [], inLabels: true },
        { term: '기대는 곳', tolerated: [], inLabels: true },
        { term: '이것만 보기', tolerated: [], inLabels: true },
        { term: '전체 상세', tolerated: [], inLabels: true },
        { term: '수리 큐', tolerated: [] },
        { term: '정본', tolerated: [] },
        { term: '관문', tolerated: [] },
        { term: '래칫', tolerated: [] },
        { term: '게이트', tolerated: [] },
        { term: '계약', not: /계약서/, tolerated: [] },
        { term: '영수증', not: /현금영수증/, tolerated: ['download.openings.receipt.title'] },
        { term: '위반', tolerated: [] },
        { term: '미분류 의존', tolerated: [] },
        { term: '원소', tolerated: [] },
      ],
    },
  },
  ownScript: {
    applies: ['ko'],
    notApplicable: {
      ja: 'ownScript is a Hangul test; the ja and zh script checks live in check-translation-coverage typography rules',
      zh: 'ownScript is a Hangul test; the ja and zh script checks live in check-translation-coverage typography rules',
    },
    ko: { pattern: /[가-힣]/ },
  },
  untranslatedEnglish: {
    applies: ['ko'],
    notApplicable: {
      ja: 'check-translation-coverage owns the residue check for ja with its ACCEPTED table',
      zh: 'check-translation-coverage owns the residue check for zh with its ACCEPTED table',
    },
    ko: {
      intentional: {
        'harness.checks.path.stage.pullRequest.name': 'the name Git hosts give it',
        'harness.checks.path.event.pull_request': 'the name Git hosts give it',
        'metadata.siteName': "the product's name",
        'projectPages.detail.documentTitleSuffix': "the product's name",
        'searchWidgets.shortcuts.rows.newBranch': "a Git term kept as developers say it",
        'atlasGit.act.newBranch': "a Git term kept as developers say it",
        'atlasGit.act.newBranchAsks': "a Git term kept as developers say it",
        'atlasGit.finder.new': "a Git term kept as developers say it",
        'footer.license': "the licence's own name",
        'footer.stack': "technology names",
        'overview.sections.start.today.tasksWith': 'product names',
        'overview.sections.start.today.chatWith': 'product names',
        'overview.tiles.menubar.only': 'system names',
        'overview.tiles.account.only': 'system names',
        'overview.tiles.harness.only': 'system names',
        'overview.tiles.computer.only': 'system names',
        'docsVault.agentSetup.connectionClaudeCursor': "product names",
        'agentConnect.claudeCode': "a product name and a file name",
        'settings.projectForm.fields.linksPlaceholder': "example URLs",
        'settings.projectForm.fields.stackPlaceholder': "technology names",
        'settings.projectForm.fields.tagsPlaceholder': "example tags",
        'agents.models.providerGemini': "a product name",
        'download.openings.receipt.agent': "a product name",
        'macHand.name': "the hand's own name, as macOS lists it",
        'navRail.atlasHand': "the hand's own name",
        'settingsAgents.handLabel': "the hand's own name, as macOS lists it",
        'vaultAgentPanel.provider.gemini': "a product name, as Agents → Models prints it",
        'vaultAgentPanel.connection.badgeKey': "the badge says API key as Agents → Models does; one word per thing across the two screens",
        'harness.checks.path.ci': "a product name and its abbreviation",
        'harnessSkipAsking.value.mode.acceptEdits': "Claude Code's own name for the mode, as its /permissions screen prints it",
        'harnessSkipAsking.value.mode.bypassPermissions': "Claude Code's own name for the mode, as its /permissions screen prints it",
        'harnessSkipAsking.value.mode.dontAsk': "Claude Code's own name for the mode, as its /permissions screen prints it",
        'workStatus.tool.claudeCode': "a product name",
        'workStatus.load.tool.node': "a runtime's own name",
        'workStatus.terminal.vscode': "a terminal app's own name, shown as written",
        'workStatus.computer.rowMemory': 'a figure and its unit, GB',
        'workStatus.resources.usedOf': 'two figures and their unit',
        'agents.models.localBaseUrlPlaceholder': "a URL",
        'agents.models.runnerLmStudio': "a product name",
        'agents.models.runnerLlamaCpp': "a product name",
        'library.rounds.sheet.wherePlaceholder': "example locations, spelled the way each service spells them",
        'agents.accounts.key': "stands in the address's place where a key signs in; one word per thing with the Models tab",
        'agents.models.keysTitle': "a term kept as developers say it; the TermHint beside it carries the explanation",
        'agents.models.keyLabel': "a term kept as developers say it; the TermHint beside it carries the explanation",
        'agents.models.jev.keyLabel': "a term kept as developers say it; the TermHint beside it carries the explanation",
        'termHints.mcp.expansion': "a term kept as developers say it; the TermHint beside it carries the explanation",
        'termHints.apiKey.expansion': "a term kept as developers say it; the TermHint beside it carries the explanation",
        'termHints.cli.expansion': "a term kept as developers say it; the TermHint beside it carries the explanation",
      },
      baseline: ['settings.projectForm.fields.nameEnPlaceholder'],
    },
  },
  codeStyleWords: {
    applies: ['ko'],
    notApplicable: {
      ja: 'the list holds Korean loanwords for developer terms; ja wording is governed by GLOSSARY-LOCK and the coverage keep-terms',
      zh: 'the list holds Korean loanwords for developer terms; zh wording is governed by GLOSSARY-LOCK and the coverage keep-terms',
    },
    ko: {
      words: [
        { word: /프론트매터/, use: 'frontmatter, as developers write it' },
        { word: /문서 상단 속성|문서 속성/, use: 'frontmatter — 같은 것을 세 이름으로 부르고 있었다' },
        { word: /엣지/, use: '연결' },
        { word: /렌더링/, use: '화면에 그리다' },
        { word: /파싱/, use: '읽어 들이다' },
        { word: /쿼리/, use: '검색어' },
        { word: /메타데이터/, use: '기본 정보' },
        { word: /(^|[^가-힣])인덱스/, use: '검색 준비' },
      ],
    },
  },
  // A Library source (a file under sources/). docs/specs/2026-11-21-library-words-and-first-run.md
  sourceWord: {
    applies: ['ko', 'ja'],
    notApplicable: {
      zh: 'zh keeps 来源 for a source and 源码 for code, so no second word for a source exists to ban',
    },
    ko: {
      word: '자료',
      banned: /원문/,
      kept: {
        'agentTalk.checkAnswerFull': "the agent's report quoted verbatim",
        'agentTalk.permission.taskReview.detailsPointer': 'the request exactly as sent',
        'agentTalk.permission.taskReview.reason.source_basis_unavailable': "the task's starting code basis, not a Library file",
        'gatewayNav.bodyLanguageNote': 'the English original of a translated page',
        'gatewayNav.emptyBody': 'the original document in the repository',
        'topology.createNode.primaryLocaleRequired': 'the untranslated title',
      },
    },
    ja: {
      word: '資料',
      banned: /ソース(?!コード)|原文|原本/,
      namespaces: ['library', 'libraryImport'],
      keys: [
        'agentTalk.tool.readSource',
        'automations.documents.facts.runs.body',
        'automations.documents.facts.writes.body',
        'failures.answer-previous-changed',
        'failures.answer-sources-unmeasured',
        'metadata.descriptions.library',
        'projectPages.detail.libraryCounts',
        'projectPages.detail.surfaceFolderScope',
        'settings.workspaceReset.dialogBody',
        'topology.bootstrap.libraryFiles',
        'docsVault.documentEnd.offMap.wiki',
        'library.citation.missing',
        'library.citation.open',
        'library.citation.openAt',
        'library.citation.unavailable',
        'workCard.scheduled.staleBody',
      ],
      kept: {},
    },
  },
  // The kinds' display words follow developer usage (decision "Display words follow developer
  // usage"): Korean screens use the developers' words for capability and component, while files keep `element`.
  kindWord: {
    applies: ['ko'],
    notApplicable: {
      ja: 'ja kept ケイパビリティ and moved 要素 to コンポーネント in the same change; no second ja word was measured to ban',
      zh: 'zh kept 能力 and moved 元素 to 组件 in the same change; no second zh word was measured to ban',
    },
    ko: {
      banned: ['역량', '요소'],
      // An agent reads these, not a person; their words follow the MCP contract and its field trials.
      agentFacing: /(?:prompt|Prompt|Request)$/,
    },
  },
  // The Review destination's Korean name is the developers' loanword (decision "Display words
  // follow developer usage"); the labels that name the screen may not go back to the older word.
  reviewWord: {
    applies: ['ko'],
    notApplicable: {
      ja: 'ja already names the screen レビュー; no second word was in use',
      zh: 'zh names the screen 审阅 and the research measured no second word',
    },
    ko: {
      banned: '검토',
      labels: [
        'navRail.changes',
        'changeBriefing.title',
        'changeBriefing.tabs.recheck',
        'changeBriefing.tabs.label',
        'changeBriefing.recheck.title',
        'gitBriefing.title',
        'searchWidgets.shortcuts.rows.goTo_changes',
      ],
    },
  },
  // The screen that connects agents and sets up models is named one way everywhere (decision
  // "Agent setup moves into Harness"): the bare agents word now names the Working list, so a
  // pointer to the setup screen that says only that word sends people to the wrong page. The ko
  // and ja rail tiles keep the short word: the full name passes the rail's label width, and the
  // wiki and organization rails that draw this tile have no Working tile beside it.
  setupWord: {
    applies: ['ko', 'en', 'ja', 'zh'],
    en: { name: 'Agent setup', banned: /\bAgents\s*[→›]\s*Models\b|\bAgents setup\b/ },
    ko: { name: '에이전트 설정', banned: /에이전트\s*[→›]\s*모델/ },
    ja: { name: 'エージェント設定', banned: /エージェント\s*[→›]\s*モデル|「エージェント」の「モデル」/ },
    zh: { name: '智能体设置', banned: /智能体\s*[→›]\s*模型|“智能体”的“模型”/ },
    labels: ['navRail.agents', 'agents.title', 'searchWidgets.shortcuts.rows.goTo_agents'],
    shortTile: { ko: 'navRail.agents', ja: 'navRail.agents' },
  },
  // Technical words stay as developers say them (decision 187bca02 and "Display words follow
  // developer usage"): frontmatter, and in Korean the loanwords for commit, merge and review. Git's commands Fetch, Push, Pull and Stash keep their own names. The words Atlas coined
  // in their place, and status labels that blur review into checking, may not come back. An agent
  // reads a prompt in the model's own words, so prompt keys are exempt.
  developerWords: {
    applies: ['ko', 'en'],
    notApplicable: {
      ja: 'ja and zh change only where the same word was wrong; their info-block renderings moved to frontmatter unresearched, so no ban is measured yet',
      zh: 'ja and zh change only where the same word was wrong; their info-block renderings moved to frontmatter unresearched, so no ban is measured yet',
    },
    ko: {
      banned: [/정보칸/, /시작 시드/, /병합/],
      // A whole short label reading "needs checking", with or without one noun before it; a sentence that uses the words passes.
      statusLabel: /^(?:\S+ )?(?:검토|점검|확인) 필요$/,
      gitCommandInHangul: /페치|푸시|스태시|풀 리퀘스트|(?<![가-힣])풀(?=$|[을이은]|하[다면는고지기]|할|한)/,
      // What a person may type into the search.
      searchedWords: /\.words\./,
    },
    en: { banned: [/info block/i] },
    agentFacing: /(?:prompt|Prompt|Request|\.request)$/,
  },
  folderWord: {
    applies: ['ko', 'en', 'ja', 'zh'],
    ko: { pattern: /폴더/ },
    ja: { pattern: /フォルダ/ },
    zh: { pattern: /文件夹/ },
    en: { pattern: /folder/i },
  },
};

function concept(id, table = VOCABULARY) {
  const entry = table[id];
  if (!entry) throw new Error(`unknown vocabulary concept "${id}"`);
  return entry;
}

export function appliesTo(id, locale, table = VOCABULARY) {
  return concept(id, table).applies.includes(locale);
}

export function column(id, locale, table = VOCABULARY) {
  const entry = concept(id, table);
  if (!entry.applies.includes(locale) || !entry[locale]) {
    throw new Error(`vocabulary concept "${id}" has no column for "${locale}"`);
  }
  return entry[locale];
}

export function matches(id, locale, text, table = VOCABULARY) {
  return column(id, locale, table).pattern.test(text);
}

/**
 * Keys whose text still uses an old word for a Library source. ko is checked across the whole
 * catalog; ja only where a key means a Library source, because ja also names source code with that loanword.
 */
export function sourceWordOffenders(locale, entries, table = VOCABULARY) {
  const { banned, kept, namespaces, keys } = column('sourceWord', locale, table);
  const scoped = (path) =>
    !namespaces || namespaces.includes(path.split('.')[0]) || keys.includes(path);
  return entries
    .filter(({ path, text }) => scoped(path) && !(path in kept) && banned.test(text))
    .map(({ path }) => path);
}

export function missingColumns(locales, table = VOCABULARY) {
  const gaps = [];
  for (const [id, entry] of Object.entries(table)) {
    for (const locale of locales) {
      if (locale === 'en') continue;
      const reason = entry.notApplicable?.[locale];
      if (reason !== undefined) {
        if (typeof reason !== 'string' || reason.trim() === '' || entry.applies.includes(locale)) {
          gaps.push(`${id}:${locale} notApplicable needs a reason and must not also apply`);
        }
      } else if (!entry.applies.includes(locale)) {
        gaps.push(`${id}:${locale} has no column and no notApplicable reason`);
      } else if (!entry[locale]) {
        gaps.push(`${id}:${locale} applies but holds no forms`);
      }
    }
  }
  return gaps;
}
