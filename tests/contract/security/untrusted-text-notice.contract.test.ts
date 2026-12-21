import { describe, expect, it } from 'vitest';

import { buildCompileBrief } from '@/features/library/lib/wiki/compile/compile-brief';
import { buildLintBrief } from '@/features/library/lib/wiki/lint-brief';
import { buildWikiShapeFixBrief } from '@/features/library/lib/wiki/wiki-fix-brief';
import { buildAskBrief } from '@/features/library/lib/questions/ask-brief';
import { buildQuestionDeskBrief } from '@/features/library/lib/questions/question-desk-brief';
import { buildServiceRoundBrief } from '@/features/library-rounds/model/service-round-brief';
import { untrustedTextNotice } from '@/shared/lib/agent-request/untrusted-text';
import type { OrganizationOverview, OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { buildSkillParityHandoff } from '@/views/docs-vault/lib/agent-files/skill-parity-handoff';
import { buildFixDeliverableRequest, buildFixShapeRequest, buildWriteDeliverableRequest } from '@/views/organization/lib/deliverables/deliverable-requests';
import { buildReadSourcesRequest } from '@/views/organization/lib/read-sources-request';
import { buildRepairRequest } from '@/views/organization/lib/repair-request';
import { buildFindFlowRequest } from '@/views/organization-flow/lib/find-flow-request';
import { buildFindMeasuresRequest } from '@/views/organization-measures/lib/find-measures-request';
import { buildAnswerRequest } from '@/views/unknowns/lib/answer-request';
import { buildSettleRequest } from '@/views/unknowns/lib/settle-request';
import { buildImportBrief } from '@/widgets/library-import/model/import-flow';

import fixtureOverview from '../../e2e/organization/fixture-overview.json';

/*
 * Every request that hands an agent outside text (folder names, page and source text, a person's
 * typed answer) states the one prompt-injection boundary, before the request's first instruction.
 * `first` is where that first instruction starts in each language the request speaks.
 */
type Language = 'en' | 'ko';
interface Row {
  name: string;
  build: (locale: Language) => string;
  first: Partial<Record<Language, string>>;
}

const ROOT = '/Users/me/acme';
const OVERVIEW = fixtureOverview as unknown as OrganizationOverview;
const SOURCE = { path: 'sources/plan.md', state: 'not-compiled', needsCompile: true } as never;
const UNKNOWN = { slug: 'capabilities/a', line: 3, state: 'unread', statement: 'Not traced.', paths: [] } as RecordedUnknown;
const PROBLEM = { where: 'organization/roles/lead claim 2', code: 'quote-not-in-source', detail: 'x' } as OrganizationProblem;
const BOTH = (en: string, ko: string) => ({ en, ko });

const ROWS: readonly Row[] = [
  {
    name: 'Lint',
    build: (locale) => buildLintBrief({ pages: [{ slug: 'wiki/plan', title: 'Plan', sourcePaths: [], createdBy: 'human', compiledAt: null }], locale, vaultRoot: ROOT }),
    first: BOTH('Read every page under', '아래 문서를 전부 읽어'),
  },
  {
    name: 'wiki page fix',
    build: (locale) => buildWikiShapeFixBrief({ page: 'wiki/plan', findings: [{ code: 'uncited-fact', message: 'm', line: 3 }], locale, vaultRoot: ROOT }),
    first: BOTH('What the check found', '점검이 찾은 것'),
  },
  {
    name: 'Compile through ACP',
    build: (locale) => buildCompileBrief({ sources: [SOURCE], locale, writerId: 'agent:claude', vaultRoot: ROOT, execution: 'acp' }),
    first: BOTH('Files to read', '읽을 파일'),
  },
  {
    name: 'Compile on the local route',
    build: (locale) => buildCompileBrief({ sources: [SOURCE], locale, writerId: 'model:local', vaultRoot: ROOT, execution: 'local' }),
    first: BOTH('Files to read', '읽을 파일'),
  },
  {
    name: 'Ask about a passage',
    build: (locale) => buildAskBrief({ selection: 'A passage.', pageSlug: 'wiki/plan', vaultRoot: ROOT, locale, question: 'evidence' }),
    first: BOTH('Selected passage:', '선택한 문장:'),
  },
  {
    name: 'question desk',
    build: (locale) => buildQuestionDeskBrief({ question: 'When?', vaultRoot: ROOT, locale, claims: [], sourceHits: [], coverage: 'c' }),
    first: BOTH('Question: ', '질문: '),
  },
  {
    name: "a person's answer",
    build: (locale) => buildAnswerRequest({ slug: 'capabilities/a', question: 'q', answer: 'a', today: '2026-12-04', vaultRoot: ROOT, locale }),
    first: BOTH('Do this:', '이렇게 해:'),
  },
  {
    name: "a run's result",
    build: (locale) => buildAnswerRequest({ slug: 'capabilities/a', question: 'q', answer: 'a', subject: 'run', today: '2026-12-04', vaultRoot: ROOT, locale }),
    first: BOTH('Do this:', '이렇게 해:'),
  },
  {
    name: 'settle unknowns',
    build: (locale) => buildSettleRequest({ rows: [UNKNOWN], vaultRoot: ROOT, today: '2026-12-04', locale }),
    first: BOTH('For each line, read', '줄마다 그 개념 문서를 읽고'),
  },
  {
    name: 'organization repair',
    build: (locale) => buildRepairRequest({ vaultRoot: ROOT, problems: [PROBLEM], locale }),
    first: BOTH('## How to correct', '## 고치는 법'),
  },
  {
    name: 'organization read',
    build: (locale) => buildReadSourcesRequest({ vaultRoot: ROOT, sources: ['sources/a.md'], documents: [], locale }),
    first: BOTH('## What to do', '## 할 일'),
  },
  {
    name: 'find a flow',
    build: (locale) => buildFindFlowRequest({ vaultRoot: ROOT, process: { slug: 'organization/work/refunds', title: 'Refunds', steps: [] }, sources: ['sources/a.md'], locale }),
    first: BOTH('## What to do', '## 할 일'),
  },
  {
    name: 'find measures',
    build: (locale) => buildFindMeasuresRequest({ vaultRoot: ROOT, goals: [{ slug: 'organization/goals/g', title: 'G', measures: [] }], sources: ['sources/a.md'], locale }),
    first: BOTH('## What to do', '## 할 일'),
  },
  {
    name: 'write a deliverable',
    build: (locale) => buildWriteDeliverableRequest({ vaultRoot: ROOT, kind: 'weekly', path: 'deliverables/x.md', today: '2026-12-04', overview: OVERVIEW, locale }),
    first: BOTH('## The document', '## 쓸 문서'),
  },
  {
    name: "fix a deliverable's lines",
    build: (locale) => buildFixDeliverableRequest({ vaultRoot: ROOT, kind: 'weekly', path: 'deliverables/x.md', overview: OVERVIEW, lines: [], locale }),
    first: BOTH('## Lines to fix', '## 고칠 줄'),
  },
  {
    name: "fix a deliverable's shape",
    build: (locale) => buildFixShapeRequest({ vaultRoot: ROOT, path: 'deliverables/x.md', kind: 'weekly', problem: { code: 'badType', detail: 'd' }, locale }),
    first: BOTH('## The shape', '## 형식'),
  },
  {
    name: 'service round',
    build: () => buildServiceRoundBrief({
      places: [{ kind: 'service', connectorId: 'c1', connectorName: 'confluence', location: 'ENG', query: 'q' }],
      vaultRoot: ROOT,
      knownSources: [],
      compileBrief: null,
      now: new Date('2026-12-04T00:00:00Z'),
    }),
    first: { en: '1. Refresh' },
  },
  {
    name: 'import from a service',
    build: () => buildImportBrief({ serviceLabel: 'Notion', connectorName: 'notion', folder: 'sources/notion', request: { what: 'x', limit: 5 } }),
    first: { en: '1. Search' },
  },
  {
    name: 'skill copies handoff',
    build: () => buildSkillParityHandoff([{ name: 's', verdict: 'diverged', presentIn: ['.agents/skills', '.claude/skills'], files: ['SKILL.md'] }], ROOT),
    first: { ko: '아래 스킬의' },
  },
];

const CASES = ROWS.flatMap((row) =>
  (Object.entries(row.first) as [Language, string][]).map(([language, first]) => ({ name: row.name, language, first, build: row.build })));

describe('the untrusted-text notice', () => {
  it.each(CASES)('$name ($language) states it once, before its first instruction', ({ language, first, build }) => {
    const text = build(language);
    const notice = untrustedTextNotice(language);
    expect(text.split(notice)).toHaveLength(2);
    expect(text.indexOf(first)).toBeGreaterThan(-1);
    expect(text.indexOf(notice)).toBeLessThan(text.indexOf(first));
  });
});
