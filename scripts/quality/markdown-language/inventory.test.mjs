import assert from 'node:assert/strict';
import test from 'node:test';

import {
  auditMarkdownEntries,
  classifyMarkdownPath,
} from './inventory.mjs';
import { evaluateMarkdownLanguageGate } from './check.mjs';

test('classifies canonical Markdown by migration scope', () => {
  assert.equal(classifyMarkdownPath('AGENTS.md').kind, 'canonical');
  assert.equal(classifyMarkdownPath('AGENTS.md').scope, 'operational');
  assert.equal(classifyMarkdownPath('.claude/rules/documentation.md').scope, 'operational');
  assert.equal(classifyMarkdownPath('docs/guide/cli.md').scope, 'current');
  assert.equal(classifyMarkdownPath('docs/DECISIONS.md').scope, 'historical');
});

test('scans independent harness files and skips only generated docs', () => {
  assert.equal(classifyMarkdownPath('public/docs-vault/guide/cli.md').kind, 'generated');
  assert.equal(classifyMarkdownPath('.agents/skills/example/SKILL.md').kind, 'canonical');
  assert.equal(classifyMarkdownPath('.agents/skills/example/SKILL.md').scope, 'operational');
});

test('allows the intentionally Korean vault template as locale content', () => {
  assert.equal(classifyMarkdownPath('templates/starter-vault/ko/README.md').kind, 'locale-template');
  assert.equal(classifyMarkdownPath('templates/organization/ko/automations/handover.md').kind, 'locale-template');
  // Only a two-letter locale folder is localized data: the English files beside it stay canonical.
  assert.equal(classifyMarkdownPath('templates/organization/automations/handover.md').kind, 'canonical');
  assert.equal(classifyMarkdownPath('templates/organization/_template.md').kind, 'canonical');
  assert.equal(classifyMarkdownPath('templates/starter-vault/en/README.md').kind, 'canonical');

  const result = auditMarkdownEntries([
    { path: 'templates/starter-vault/ko/README.md', content: '# 내 온톨로지 문서함\n' },
  ]);

  assert.equal(result.unexpectedLanguageCodePoints, 0);
  assert.equal(result.localeTemplateFiles, 1);
});

test('allows a bundled sample overlay in a reader language, and not the sample itself', () => {
  assert.equal(classifyMarkdownPath('samples/storefront.ko/storefront.md').kind, 'locale-sample');
  assert.equal(classifyMarkdownPath('samples/storefront.ko/domains/order.md').kind, 'locale-sample');
  // The English sample beside the overlay, an `.en` folder, and a locale-looking folder inside the sample stay canonical.
  for (const path of [
    'samples/storefront/storefront.md',
    'samples/storefront/domains/order.md',
    'samples/storefront.en/storefront.md',
    'samples/storefront/ko/order.md',
    'samples/ko/storefront.md',
  ]) {
    assert.equal(classifyMarkdownPath(path).kind, 'canonical', path);
  }

  const result = auditMarkdownEntries([
    { path: 'samples/storefront.ko/storefront.md', content: '# 온라인 쇼핑몰\n실제 회사가 아닙니다.\n' },
    { path: 'samples/storefront/storefront.md', content: '# 온라인 쇼핑몰\n' },
  ]);
  assert.equal(result.localeSampleFiles, 1);
  assert.deepEqual(result.violations.map(({ path }) => path), ['samples/storefront/storefront.md']);
});

test('allows the three localized root READMEs as locale content, and no other path', () => {
  for (const path of ['README.ko.md', 'README.ja.md', 'README.zh.md']) {
    assert.equal(classifyMarkdownPath(path).kind, 'localized-readme', path);
  }
  for (const path of ['README.md', 'README.kr.md', 'docs/README.ko.md', 'mcp/README.ko.md']) {
    assert.equal(classifyMarkdownPath(path).kind, 'canonical', path);
  }

  const result = auditMarkdownEntries([
    { path: 'README.ko.md', content: '# 온톨로지 아틀라스\n코드가 바뀌어도 시스템을 이해하세요.\n' },
    { path: 'docs/README.ko.md', content: '# 한국어 문서\n' },
  ]);
  assert.equal(result.localizedReadmeFiles, 1);
  assert.deepEqual(result.violations.map(({ path }) => path), ['docs/README.ko.md']);
});

test('allows the root README language switcher, and only its link labels', () => {
  const switcher = '[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)';
  const allowed = auditMarkdownEntries([{ path: 'README.md', content: `${switcher}\n# Atlas\n` }]);
  assert.equal(allowed.languageSwitcherLines, 1);
  assert.equal(allowed.unexpectedLanguageCodePoints, 0);

  const refused = auditMarkdownEntries([
    { path: 'docs/GUIDE.md', content: `${switcher}\n` },
    { path: 'README.md', content: '[한국어](README.ko.md) 한국어 산문\n' },
    { path: 'README.md', content: '[한국어로 된 아주 긴 설명 문장](README.ko.md)\n' },
    { path: 'README.md', content: '[한국어](README.kr.md)\n' },
    { path: 'README.md', content: '---\n[한국어](README.ko.md)\n---\n' },
  ]);
  assert.equal(refused.languageSwitcherLines, 0);
  assert.equal(refused.unexpectedLines, 5);
});

test('allows display_ko only inside the leading frontmatter block', () => {
  const result = auditMarkdownEntries([
    {
      path: 'docs/ontology/example.md',
      content: [
        '---',
        'title: Example',
        'display_ko: 예시',
        '---',
        '',
        '# Example',
      ].join('\n'),
    },
  ]);

  assert.equal(result.unexpectedLanguageCodePoints, 0);
  assert.equal(result.allowedLocaleLines, 1);
});

test('allows a localized architecture role summary, and only by locale shape', () => {
  const result = auditMarkdownEntries([
    {
      path: 'docs/ontology/architecture/example.md',
      content: [
        '---',
        'summary_views: One module per screen a route can open.',
        'summary_views_ko: 라우트가 열 수 있는 화면 하나마다 모듈 하나입니다.',
        'summary_views_kor: 로케일이 아닌 접미사입니다.',
        '---',
        '',
        '# Example',
      ].join('\n'),
    },
  ]);

  assert.equal(result.allowedLocaleLines, 1);
  assert.equal(result.unexpectedLines, 1);
  assert.equal(result.violations[0].line, 4);
});

test('reports Korean prose, owner quotes, and display_ko outside frontmatter', () => {
  const result = auditMarkdownEntries([
    { path: 'AGENTS.md', content: '# Guide\n한국어 산문\n' },
    { path: 'docs/GUIDE.md', content: 'Owner: "그대로 해줘"\n' },
    { path: 'docs/BAD.md', content: '# Body\ndisplay_ko: 본문에서는 허용되지 않음\n' },
  ]);

  assert.equal(result.unexpectedFiles, 3);
  assert.equal(result.unexpectedLines, 3);
  assert.ok(result.unexpectedLanguageCodePoints > 0);
  assert.deepEqual(
    result.violations.map(({ path, line }) => [path, line]),
    [
      ['AGENTS.md', 2],
      ['docs/GUIDE.md', 1],
      ['docs/BAD.md', 2],
    ],
  );
});

test('counts a Korean focused-test title quoted in an Evidence coordinate apart from prose', () => {
  const result = auditMarkdownEntries([
    {
      path: 'docs/ontology/elements/search-palette.md',
      content: [
        '---',
        'kind: element',
        '---',
        '## Evidence',
        '- Primary implementation: `src/widgets/search-palette/ui/SearchPalette.tsx#SearchPalette`',
        '- Focused test: `src/widgets/search-palette/ui/SearchPalette.test.tsx#열리면 role=dialog 로 렌더된다`',
        '- Focused test: `src/a.test.ts#타이틀` 그리고 설명',
        '- Supporting implementation: `src/x.ts#한글`',
        '한국어 산문',
        '',
      ].join('\n'),
    },
  ]);
  assert.equal(result.quotedEvidenceLines, 1);
  assert.equal(result.scopes.current.quotedEvidenceLines, 1);
  assert.equal(result.unexpectedLines, 3);
  assert.deepEqual(result.violations.map((row) => row.line), [7, 8, 9]);
});

test('fails closed when no canonical Markdown is scanned', () => {
  const result = auditMarkdownEntries([
    { path: 'public/docs-vault/README.md', content: '# Generated\n' },
  ]);

  assert.equal(result.skippedFiles, 1);
  assert.match(evaluateMarkdownLanguageGate(result, {}).join('\n'), /scanned zero canonical files/);
});

test('refuses a rise in a migration scope and accepts a fall', () => {
  const audit = auditMarkdownEntries([
    { path: 'AGENTS.md', content: '규칙\n' },
    { path: 'docs/GUIDE.md', content: '현재 문서\n' },
    { path: 'docs/DECISIONS.md', content: '과거 기록\n' },
    {
      path: 'docs/ontology/example.md',
      content: '---\ndisplay_ko: 예시\n---\n# Example\n',
    },
    { path: 'templates/starter-vault/ko/README.md', content: '# 한국어 템플릿\n' },
    { path: '.agents/agents/example.md', content: '# Codex\n' },
    { path: '.claude/agents/example.md', content: '# Claude\n' },
  ]);
  const exact = Object.fromEntries(
    Object.entries(audit.scopes).map(([scope, value]) => [
      scope,
      {
        unexpectedFiles: value.unexpectedFiles,
        unexpectedLanguageCodePoints: value.unexpectedLanguageCodePoints,
      },
    ]),
  );

  assert.equal(audit.generatedFiles, 0);
  assert.deepEqual(evaluateMarkdownLanguageGate(audit, exact), []);

  const tooLow = structuredClone(exact);
  tooLow.operational.unexpectedLanguageCodePoints -= 1;
  assert.match(evaluateMarkdownLanguageGate(audit, tooLow).join('\n'), /regressed/);

  const tooHigh = structuredClone(exact);
  tooHigh.current.unexpectedLanguageCodePoints += 1;
  assert.deepEqual(evaluateMarkdownLanguageGate(audit, tooHigh), [], 'a baseline above the tree is not a failure');
});


test('counts language violations in each independent harness and detects an idle side', () => {
  const audit = auditMarkdownEntries([
    { path: '.agents/skills/example/SKILL.md', content: '한글' },
    { path: '.claude/skills/example/SKILL.md', content: '한글' },
  ]);
  assert.deepEqual(audit.harnessFiles, { codex: 1, claude: 1 });
  assert.equal(audit.unexpectedFiles, 2);
  assert.equal(audit.scopes.operational.unexpectedFiles, 2);
  audit.harnessFiles.codex = 0;
  assert.match(evaluateMarkdownLanguageGate(audit).join('\n'), /did not scan codex/);
});

test('treats Han, kana and Hangul alike for every locale, in prose and in typed fields', () => {
  const locales = [
    ['ko', '한국어'],
    ['ja', '日本語かな'],
    ['zh', '简体中文'],
  ];
  for (const [locale, text] of locales) {
    const template = auditMarkdownEntries([
      { path: `templates/starter-vault/${locale}/README.md`, content: `# ${text}\n` },
    ]);
    assert.equal(template.localeTemplateFiles, 1, locale);
    assert.equal(template.unexpectedLanguageCodePoints, 0, locale);

    const typed = auditMarkdownEntries([
      { path: 'docs/ontology/example.md', content: `---\ndisplay_${locale}: ${text}\n---\n# Example\n` },
    ]);
    assert.equal(typed.allowedLocaleLines, 1, locale);
    assert.equal(typed.unexpectedLanguageCodePoints, 0, locale);

    const prose = auditMarkdownEntries([{ path: 'docs/GUIDE.md', content: `${text}\n` }]);
    assert.equal(prose.unexpectedLanguageCodePoints, [...text].length, locale);
  }
  assert.equal(classifyMarkdownPath('templates/starter-vault/en/README.md').kind, 'canonical');
  assert.equal(classifyMarkdownPath('templates/starter-vault/english/README.md').kind, 'canonical');
});

test('allows guide chapters in the three reader languages, and no other path beside them', () => {
  for (const path of ['docs-i18n/guide/ko/relations.md', 'docs-i18n/guide/ja/cli.md', 'docs-i18n/guide/zh/what-is-an-ontology.md']) {
    assert.equal(classifyMarkdownPath(path).kind, 'localized-guide', path);
  }
  for (const path of ['docs/guide/relations.md', 'docs-i18n/guide/en/cli.md', 'docs-i18n/notes/ko/a.md', 'docs-i18n/guide/ko/nested/a.md']) {
    assert.notEqual(classifyMarkdownPath(path).kind, 'localized-guide', path);
  }
});
