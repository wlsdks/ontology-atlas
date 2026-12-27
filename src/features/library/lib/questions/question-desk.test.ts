import { describe, expect, it, vi } from 'vitest';
import { pageProblemsThroughRust } from '@/tests/helpers/page-write-judge-through-rust';
import { noteTextThroughRust } from '@/tests/helpers/text-commands';
import type { VaultDoc } from '@/entities/docs-vault';
import { MAX_VECTOR_PREFIX_BYTES, MAX_VECTOR_PREFIXES } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { countDeskReadablePages, deskBriefEvidence, deskLeadTermRuns, deskPageBits, deskSearchPrefixes, deskSentenceWindow, DESK_SENTENCE_LIMIT, jevClaimEligibility, jevPayloadEligibility, questionDeskReportFileCurrent, questionTermRuns, recentDeskPages, type DeskClaim, type DeskLead } from './question-desk';
import { buildQuestionDeskBrief, buildQuestionDeskReportBrief, questionDeskReportFilename, serializeQuestionDeskReport, splitQuestionDeskReportSections, QUESTION_DESK_BRIEF_MAX_CHARS } from './question-desk-brief';
import { planQuestionDeskReportFile } from './question-desk-brief';
import { buildAnswerPage } from './answer-page';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';

const raw = `---
title: Refund overview
sources: [sources/refund.md]
source_hash:
  sources/refund.md: ${'f'.repeat(64)}
---
## Facts
- Refund approval immediately restores stock. [[src:sources/refund.md#l2]]
## Open questions
- Does the batch ever fail?
`;
const { frontmatter } = await noteTextThroughRust(raw);
const doc = (slug: string): VaultDoc => ({
  slug, path: `${slug}.md`, title: slug, frontmatter,
  tags: [], updatedAt: '', linksOut: [],
});
/** The claim Rust reads from `raw`'s Facts, as a question about refunds and stock finds it. */
const refundClaim: DeskClaim = {
  pageSlug: 'wiki/refund', pageTitle: 'wiki/refund', text: 'Refund approval immediately restores stock. [[src:sources/refund.md#l2]]',
  citations: [{ path: 'sources/refund.md', anchor: 'l2' }], line: 2, score: 1, recordedHashes: { 'sources/refund.md': 'f'.repeat(64) },
};

describe('question desk evidence', () => {
  it('counts only the desk pages the Library has read', () => {
    expect(countDeskReadablePages([doc('wiki/refund'), doc('wiki/_template'), doc('wiki/unread')], new Map([['wiki/refund', raw], ['wiki/_template', raw]]))).toBe(1);
  });

  it('marks the desk pages among the snapshot documents, and of those the ones read, by position', () => {
    const documents = [doc('domains/search'), doc('wiki/refund'), doc('wiki/_template'), doc('wiki/unread')];
    const bits = (text: string) => [...atob(text)].map((character) => character.charCodeAt(0));
    const asked = deskPageBits(documents, documents, new Map([['wiki/refund', raw]]));
    expect(bits(asked.pages)).toEqual([0b1010]);
    expect(bits(asked.read!)).toEqual([0b0010]);
    // Every page read sends no read bits; a page the snapshot does not list is not searched.
    expect(deskPageBits(documents, [doc('wiki/refund'), doc('wiki/elsewhere')], new Map([['wiki/refund', raw]]))).toEqual({ pages: btoa(String.fromCharCode(0b0010)) });
  });

  it('refuses an old folder report even when relative paths and inventory stamps match exactly', () => {
    expect(questionDeskReportFileCurrent('folder-a#1', 'folder-b#2', 'same-listing', 'same-listing')).toBe(false);
    expect(questionDeskReportFileCurrent('folder-a#1', 'folder-a#1', 'old-listing', 'new-listing')).toBe(false);
    expect(questionDeskReportFileCurrent('folder-a#1', 'folder-a#1', 'same-listing', 'same-listing')).toBe(true);
  });

  it('withholds Jev for missing, stale, and unmeasured evidence', () => {
    const claim = refundClaim;
    const citation = claim.citations[0]!;
    const unit = { anchor: 'l2', kind: 'line' as const, text: 'Refund approval queues a stock restoration job.' };
    expect(jevClaimEligibility(claim, citation, { state: 'unresolved', cited: [] }, 'f'.repeat(64), false)).toBe('missing');
    expect(jevClaimEligibility(claim, citation, { state: 'resolved', cited: [unit] }, '1'.repeat(64), false)).toBe('stale');
    expect(jevClaimEligibility(claim, citation, { state: 'resolved', cited: [unit] }, null, false)).toBe('unmeasured');
    expect(jevClaimEligibility(claim, citation, { state: 'resolved', cited: [unit] }, 'f'.repeat(64), false)).toBe('ready');
  });

  it('hands off a read-only question with coverage and original addresses', () => {
    const claim = refundClaim;
    const brief = buildQuestionDeskBrief({
      question: 'When does stock return?', vaultRoot: '/folder', locale: 'en', claims: [claim],
      sourceHits: [{ path: 'sources/refund.md', anchor: 'l2', text: 'A job runs later.', score: 2 }],
      coverage: '1/2 Wiki pages; 1/3 originals',
    });
    expect(brief).toContain('[[src:sources/refund.md#l2]]');
    expect(brief).toContain('1/2 Wiki pages; 1/3 originals');
    expect(brief).toContain('Write nothing in this turn.');
  });

  it('clips a very long source lead while retaining its exact address and re-read direction', () => {
    const brief = buildQuestionDeskBrief({
      question: 'Refund?', vaultRoot: '/folder', locale: 'en', claims: [],
      sourceHits: [{ path: 'sources/refund.md', anchor: 'l2', text: 'x'.repeat(10_000), score: 2 }],
      coverage: '1/1 original',
    });
    expect(brief).toContain('[[src:sources/refund.md#l2]]');
    expect(brief).toContain('[lead clipped; re-read the original]');
    expect(brief).not.toContain('x'.repeat(401));
  });

  it('bounds eight huge Wiki claims and the whole handoff while preserving included addresses', () => {
    const longPath = `sources/${'a'.repeat(160)}.md`;
    const claims = Array.from({ length: 8 }, (_, index) => ({
      pageSlug: `wiki/long-${index}`, pageTitle: `Long ${index}`,
      text: `${'x'.repeat(70_028)} [[src:${longPath}#l2]]`, line: 1, score: 1,
      citations: Array.from({ length: 4 }, (_, offset) => ({ path: longPath, anchor: `l${offset + 2}` })),
      recordedHashes: {},
    }));
    const brief = buildQuestionDeskBrief({
      question: 'Q'.repeat(30_000), vaultRoot: '/folder', locale: 'en', claims,
      sourceHits: Array.from({ length: 8 }, (_, index) => ({ path: longPath, anchor: `l${index + 2}`, text: 'z'.repeat(2_000), score: 1 })),
      coverage: 'c'.repeat(30_000),
    });
    expect(brief.length).toBeLessThanOrEqual(QUESTION_DESK_BRIEF_MAX_CHARS);
    expect(brief).toContain('wiki/long-0.md');
    expect(brief).toContain(`[[src:${longPath}#l2]]`);
    expect(brief).toContain('[Wiki lead clipped; re-read the page]');
    expect(brief).toContain('citations omitted; re-read the page');
    expect(brief).toContain('leads omitted by the brief limit');
    expect(brief).toContain('[question clipped; ask for the full question before answering]');
  });

  it('requests a bounded report draft with four evidence categories and no write authority', () => {
    const claim = refundClaim;
    const report = buildQuestionDeskReportBrief({
      question: 'When does stock return?', vaultRoot: '/folder', locale: 'en', claims: [claim],
      sourceHits: [{ path: 'sources/refund.md', anchor: 'l2', text: 'A job runs later.', score: 2 }],
      coverage: '1/1 pages; 1/1 originals; 0 omitted',
    });
    expect(report).toContain('## Answer');
    expect(report).toContain('## Source-backed evidence');
    expect(report).toContain('## Disagreements or changed claims');
    expect(report).toContain('## Unknowns and search limits');
    expect(report).toContain('[[src:sources/refund.md#l2]]');
    expect(report.length).toBeLessThanOrEqual(QUESTION_DESK_BRIEF_MAX_CHARS);
    expect(report).toContain('Write no files.');
    const korean = buildQuestionDeskReportBrief({
      question: '재고는 언제 돌아오나요?', vaultRoot: '/folder', locale: 'ko', claims: [claim],
      sourceHits: [{ path: 'sources/refund.md', anchor: 'l2', text: '작업은 나중에 실행됩니다.', score: 2 }],
      coverage: '위키 1/1; 자료 1/1',
    });
    for (const heading of ['## 답', '## 자료 근거', '## 불일치하거나 변경된 주장', '## 모르는 점과 검색 한계']) expect(korean).toContain(heading);
  });

  it('separates only exact ordered localized report headings and keeps freeform text raw', () => {
    const korean = '## 답\n승인 뒤 작업이 실행됩니다.\n## 자료 근거\n- 자료는 작업 대기라고 말합니다. [[src:sources/refund.md#l2]]\n## 불일치하거나 변경된 주장\n- 즉시 복구 주장은 어긋납니다.\n## 모르는 점과 검색 한계\n- 실행 시각은 알 수 없습니다.';
    const sections = splitQuestionDeskReportSections(korean, 'ko');
    expect(sections?.map((section) => section.title)).toEqual(['답', '자료 근거', '불일치하거나 변경된 주장', '모르는 점과 검색 한계']);
    expect(sections?.[0]?.markdown).toBe('승인 뒤 작업이 실행됩니다.');
    expect(sections?.[1]?.markdown).toContain('[[src:sources/refund.md#l2]]');
    expect(splitQuestionDeskReportSections('# 자유 형식\n\n모델 답변입니다.', 'ko')).toBeNull();
    expect(splitQuestionDeskReportSections(korean.replace('## 자료 근거', '## 바뀐 근거'), 'ko')).toBeNull();
    expect(splitQuestionDeskReportSections(korean + '\n## 답\n반복', 'ko')).toBeNull();
  });

  it('reserves room for report instructions when the evidence handoff approaches its cap', () => {
    const sourcePath = `sources/${'nested/'.repeat(18)}${'a'.repeat(70)}.md`;
    const input = {
      question: 'q'.repeat(5_000), vaultRoot: `/folder/${'v'.repeat(3_000)}`, locale: 'en',
      coverage: 'c'.repeat(5_000),
      claims: Array.from({ length: 8 }, (_, index) => ({
        pageSlug: `wiki/long-${index}`, pageTitle: `Long ${index}`,
        text: 'w'.repeat(10_000), line: 1, score: 1, recordedHashes: {},
        citations: [2, 3, 4].map((line) => ({ path: sourcePath, anchor: `l${line}` })),
      })),
      sourceHits: Array.from({ length: 8 }, (_, index) => ({ path: sourcePath, anchor: `l${index + 2}`, text: 's'.repeat(10_000), score: 1 })),
    };
    const report = buildQuestionDeskReportBrief(input);
    expect(report.length).toBeLessThanOrEqual(QUESTION_DESK_BRIEF_MAX_CHARS);
    expect(report).toContain('## Unknowns and search limits');
    expect(report).toContain('Write no files.');
    expect(report).toContain(`[[src:${sourcePath}#l2]]`);
    expect(report).toContain('omitted by the brief limit');
  });

  it('exports one unreviewed dossier with the exact answer and portable citations, excluding unrelated secrets', () => {
    const report = {
      question: '../../Who approved refunds?',
      text: 'A later job restores stock. [[src:sources/refund.md#l2]]\n\n## A freeform agent heading',
      coverage: 'Searched 2 of 2 pages and 1 of 2 originals.',
      limits: 'One source unreadable; one lead omitted.',
      generatedAt: '2026-09-27T12:00:00.000Z',
      secret: 'do-not-export', jevAdvice: 'do-not-export-either',
    };
    const markdown = serializeQuestionDeskReport(report, 'en', new Set(['sources/refund.md']));
    expect(markdown).toContain('Agent draft · Unreviewed');
    expect(markdown).toContain('Generated: 2026-09-27T12:00:00.000Z');
    expect(markdown).toContain(report.question);
    expect(markdown).toContain(report.text);
    expect(markdown).toContain(report.coverage);
    expect(markdown).toContain(report.limits);
    expect(markdown).not.toContain(report.secret);
    expect(markdown).not.toContain(report.jevAdvice);
    // The file is dated by the local day, and 12:00 UTC is already the next day east of UTC+12.
    vi.stubEnv('TZ', 'UTC');
    try {
      expect(questionDeskReportFilename(report)).toBe('atlas-question-report-who-approved-refunds-20260927.md');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('dates the report file by the local day, so 08:00 in Seoul is not filed under yesterday', () => {
    // `process.env.TZ = undefined` would leave the string "undefined" (UTC) for every later test.
    vi.stubEnv('TZ', 'Asia/Seoul');
    try {
      const report = { question: 'Who approved?', text: '', coverage: '', limits: '', generatedAt: '2026-11-28T23:00:00.000Z' };
      expect(questionDeskReportFilename(report)).toBe('atlas-question-report-who-approved-20261129.md');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('marks missing and malformed agent citations unavailable in the Markdown dossier', () => {
    const markdown = serializeQuestionDeskReport({
      question: 'Which source?', generatedAt: '2026-09-27T17:00:00Z', coverage: '1/2 sources', limits: 'one missing',
      text: 'Known [[src:sources/refund.md#l2]]. Missing [[src:sources/gone.md#l4]]. Bad [[src:sources/refund.md#bogus]].',
    }, 'en', new Set(['sources/refund.md']));
    expect(markdown).toContain('[[src:sources/refund.md#l2]]');
    expect(markdown).not.toContain('[[src:sources/refund.md#l2]] **[citation unavailable');
    expect(markdown).toContain('[[src:sources/gone.md#l4]] **[citation unavailable in this folder]**');
    expect(markdown).toContain('[[src:sources/refund.md#bogus]] **[citation unavailable in this folder]**');
    expect(markdown).toContain('search-time file inventory');
  });

  it('prints a labelled source citation as an exact portable address in Markdown', () => {
    const markdown = serializeQuestionDeskReport({
      question: 'Which policy?', generatedAt: '2026-09-27T17:00:00Z', coverage: '1/1', limits: 'none',
      text: 'See [[src:sources/refund.md#l2|refund policy]].',
    }, 'en', new Set(['sources/refund.md']));
    expect(markdown).toContain('refund policy [[src:sources/refund.md#l2]]');
    expect(markdown).not.toContain('[citation unavailable');
  });

  it('renders user-supplied Markdown syntax in question and coverage as inert export text', () => {
    const markdown = serializeQuestionDeskReport({
      question: 'Explain ![diagram](https://example.com/image.png)',
      generatedAt: '2026-09-27T17:00:00Z',
      coverage: 'Skipped ![map](//example.com/map.png)', limits: '[read more]( https://example.com)',
      text: 'Original [[src:sources/refund.md#l2]].',
    }, 'en', new Set(['sources/refund.md']));
    expect(markdown).not.toContain('![diagram](');
    expect(markdown).not.toContain('![map](');
    expect(markdown).not.toContain('[read more](');
    expect(markdown).toContain('&#33;&#91;diagram&#93;');
    expect(markdown).toContain('https&#58;//example.com/image.png');
    expect(markdown).toContain('[[src:sources/refund.md#l2]]');
  });

  it('makes external links, remote images, and raw HTML inert in downloaded Markdown', () => {
    const markdown = serializeQuestionDeskReport({
      question: 'Can this be shared?', generatedAt: '2026-09-27T17:00:00Z', coverage: 'one source', limits: 'none',
      text: 'Read [outside](https://example.com/path) and https://example.com/bare. ![remote](https://example.com/image.png) <img src="https://example.com/raw.png"> [[src:sources/refund.md#l2]]',
    }, 'en', new Set(['sources/refund.md']));
    expect(markdown).toContain('` outside ` &#91;external link unavailable&#93;');
    expect(markdown).toContain('` remote ` &#91;external image omitted&#93;');
    expect(markdown).not.toContain('](https://');
    expect(markdown).toContain('` <img src="https://example.com/raw.png"> `');
    expect(markdown).toContain('` https://example.com/bare `');
    expect(markdown).toContain('[[src:sources/refund.md#l2]]');
  });

  it.each([
    '![a [b]](//example.invalid/embedded-request.png)',
    '[![nested](//example.invalid/nested.png)](https://example.invalid)',
    '![reference][remote]\n\n[remote]: //example.invalid/reference.png',
    '[www.example.invalid](https://example.invalid) and <agent@example.invalid>',
    '![a `quoted` label](https://example.invalid/image.png)',
    '<picture>\n<img src="//example.invalid/raw.png">\n</picture>',
    '<https://example.invalid>(//example.invalid/adjacent)',
    'www&#46;example.invalid\n\n```\nkeep the fence inert\n```',
  ])('exports hostile Markdown as text without an active resource: %s', (hostile) => {
    const markdown = serializeQuestionDeskReport({
      question: 'What did the original say?', generatedAt: '2026-09-27T17:00:00Z', coverage: 'one source', limits: 'none',
      text: `${hostile}\n\nOriginal [[src:sources/refund.md#l2]].`,
    }, 'en', new Set(['sources/refund.md']));
    const types: string[] = [];
    const visit = (node: { type: string; children?: readonly { type: string }[] }) => {
      types.push(node.type);
      node.children?.forEach(visit);
    };
    visit(unified().use(remarkParse).use(remarkGfm).parse(markdown));
    expect(types.filter((type) => ['image', 'link', 'imageReference', 'linkReference', 'definition', 'html'].includes(type))).toEqual([]);
    expect(markdown).toContain('[[src:sources/refund.md#l2]]');
  });

  it('files only strictly sectioned evidence as facts, keeping disagreement and unknowns out of Facts', () => {
    const report = {
      question: 'When does stock return?', generatedAt: '2026-09-27T17:00:00Z',
      coverage: 'Searched 2/2 Wiki pages and 1/2 originals.', limits: 'One original unreadable; one lead omitted.',
      text: [
        '## Answer', 'Stock returns after a job, provisionally.',
        '## Source-backed evidence', '- Refund approval queues a job. [[src:sources/refund.md#l2]]',
        '## Disagreements or changed claims', '- One Wiki page claims immediate restoration, while the original queues a job. [[src:sources/refund.md#l2]]',
        '## Unknowns and search limits', '- The job completion date is not in the read originals.',
      ].join('\n'),
    };
    const plan = planQuestionDeskReportFile(report, 'en', new Set(['sources/refund.md']));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const page = buildAnswerPage({ words: { askedWhileReading: String, seeAlso: String },
      question: report.question, answer: plan.answer, askedOn: null, writer: 'agent:test',
      now: new Date('2026-09-27T17:00:00Z'), knownSources: ['sources/refund.md'],
    });
    expect(page.problems).toEqual([]);
    const facts = page.text.split('## Facts\n')[1]!.split('## Decisions')[0]!;
    expect(facts).toContain('Refund approval queues a job');
    expect(facts).not.toContain('claims immediate restoration');
    expect(facts).not.toContain('completion date');
    expect(page.text.split('## Open questions\n')[1]!).toContain('claims immediate restoration');
    expect(page.text.split('## Not in sources\n')[1]!).toContain('One original unreadable; one lead omitted.');
  });

  it('files a realistic Korean agent report with explanatory prose without promoting it to Facts', () => {
    const report = {
      question: '재고는 언제 복구되나요?', generatedAt: '2026-09-27T17:00:00Z',
      coverage: '위키 2/2 · 자료 2/2', limits: '로컬 단어 일치 없음; 다른 언어 문서는 빠질 수 있음',
      text: [
        '## 답', '즉시는 아닙니다. 별도 작업이 실행된 뒤 반영됩니다.',
        '## 자료 근거', '두 영어 자료를 다시 읽었습니다.', '- sources/refund.md',
        '- 환불 승인은 재고 복구 작업을 대기열에 넣습니다. [[src:sources/refund.md#l2]]',
        '이것은 승인 즉시 수량이 바뀐다는 뜻이 아닙니다.',
        '## 불일치하거나 변경된 주장', '위키의 즉시 복구 주장은 자료와 어긋납니다. [[src:sources/refund.md#l2]]',
        '## 모르는 점과 검색 한계', '실제 작업 완료 시각은 문서에 없습니다.',
        '마지막으로 로컬 단어 검색은 한국어 질문과 영어 자료를 연결하지 못했습니다.',
      ].join('\n'),
    };
    const plan = planQuestionDeskReportFile(report, 'ko', new Set(['sources/refund.md']));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const page = buildAnswerPage({ words: { askedWhileReading: String, seeAlso: String }, question: report.question, answer: plan.answer, askedOn: null,
      writer: 'agent:test', now: new Date(report.generatedAt), knownSources: ['sources/refund.md'] });
    expect(page.problems).toEqual([]);
    const facts = page.text.split('## Facts\n')[1]!.split('## Decisions')[0]!;
    expect(facts).toContain('환불 승인은 재고 복구 작업을 대기열에 넣습니다.');
    expect(facts).not.toContain('두 영어 자료를 다시 읽었습니다.');
    expect(facts).not.toContain('즉시 복구 주장은');
    expect(page.text.split('## Open questions\n')[1]!).toContain('즉시 복구 주장은');
    expect(page.text.split('## Not in sources\n')[1]!).toContain('두 영어 자료를 다시 읽었습니다.');
    expect(page.text.split('## Not in sources\n')[1]!).not.toContain('근거 해설 (사실로 승격하지 않음): - sources/refund.md');
    expect(page.text.split('## Not in sources\n')[1]!).toContain('로컬 단어 검색은 한국어 질문');
  });

  /*
   * macOS tools leave Korean file names decomposed (NFD), and an agent copies what it listed: the
   * report cites one file whichever form it writes, and what is filed names it as the folder does.
   */
  it.each(['NFC', 'NFD'] as const)('files a report that writes the name of its source in %s', async (form) => {
    const listed = 'sources/회의록 12월.docx';
    const written = `[[src:${listed.normalize(form)}#p3]]`;
    const plan = planQuestionDeskReportFile({
      question: '언제 열어?', generatedAt: '2026-12-24T17:00:00Z', coverage: '1/1', limits: 'none',
      text: `## 답\n아홉 시에 열어. ${written}\n## 자료 근거\n- 아홉 시에 열어. ${written}\n## 불일치하거나 변경된 주장\n- 없음\n## 모르는 점과 검색 한계\n- 없음`,
    }, 'ko', new Set([listed]));
    if (!plan.ok) throw new Error(plan.reason);
    expect(new Set(plan.citations.map(({ path }) => path))).toEqual(new Set([listed]));
    const page = buildAnswerPage({
      question: '언제 열어?', answer: `아홉 시에 열어. ${written}`, askedOn: null, writer: 'agent:claude', now: new Date('2026-12-24T17:00:00Z'),
      knownSources: [listed], observations: new Map([[listed, 'a'.repeat(64)]]), words: { askedWhileReading: String, seeAlso: String },
    });
    expect(page.text).toContain(`sources:\n  - ${listed}\n`);
    expect(page.text).toContain(`[[src:${listed}#p3]]`);
    expect(page.text).toContain(`  ${listed}: ${'a'.repeat(64)}`);
    expect(await pageProblemsThroughRust(page.path, page.text.normalize(form), [listed])).toEqual([]);
  });

  it('refuses freeform, duplicate/mixed headings, uncited evidence, and unavailable citations before filing', () => {
    const base = {
      question: 'When?', generatedAt: '2026-09-27T17:00:00Z', coverage: '1/1', limits: 'none',
      text: '## Answer\nLater.\n## Source-backed evidence\n- Job runs later. [[src:sources/refund.md#l2]]\n## Disagreements or changed claims\n- No known disagreement.\n## Unknowns and search limits\n- Completion hour unknown.',
    };
    const known = new Set(['sources/refund.md']);
    expect(planQuestionDeskReportFile({ ...base, text: '# Freeform\nA claim. [[src:sources/refund.md#l2]]' }, 'en', known)).toMatchObject({ ok: false, reason: 'shape' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text + '\n## Answer\nAgain' }, 'en', known)).toMatchObject({ ok: false, reason: 'shape' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('## Answer', '## 답') }, 'en', known)).toMatchObject({ ok: false, reason: 'shape' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('Job runs later. [[src:sources/refund.md#l2]]', 'Job runs later.') }, 'en', known)).toMatchObject({ ok: false, reason: 'no-evidence' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('sources/refund.md', 'sources/gone.md') }, 'en', known)).toMatchObject({ ok: false, reason: 'source' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('#l2', '#bogus') }, 'en', known)).toMatchObject({ ok: false, reason: 'citation' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('Later.', '[outside](https://example.com)') }, 'en', known)).toMatchObject({ ok: false, reason: 'unsafe' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('Later.', '![remote](//example.com/x.png)') }, 'en', known)).toMatchObject({ ok: false, reason: 'unsafe' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('Later.', '[outside]( https://example.com)') }, 'en', known)).toMatchObject({ ok: false, reason: 'unsafe' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('Later.', '![a [b]](https://example.com/image.png)') }, 'en', known)).toMatchObject({ ok: false, reason: 'unsafe' });
    expect(planQuestionDeskReportFile({ ...base, text: base.text.replace('Later.', '[see][remote]\n[remote]: https://example.com') }, 'en', known)).toMatchObject({ ok: false, reason: 'unsafe' });
    const korean = { ...base, text: base.text.replace('## Answer', '## 답').replace('## Source-backed evidence', '## 자료 근거').replace('## Disagreements or changed claims', '## 불일치하거나 변경된 주장').replace('## Unknowns and search limits', '## 모르는 점과 검색 한계') };
    expect(planQuestionDeskReportFile(korean, 'ko', known)).toMatchObject({ ok: true });
  });

  it('refuses Jev lengths before opening a consent preview', () => {
    expect(jevPayloadEligibility('a'.repeat(2_001), 'evidence', '{}')).toBe('too-long');
    expect(jevPayloadEligibility('claim', 'e'.repeat(8_001), '{}')).toBe('too-long');
    expect(jevPayloadEligibility('claim', '한'.repeat(6_000), JSON.stringify({ claim: 'claim', evidence: '한'.repeat(6_000) }))).toBe('too-long');
    expect(jevPayloadEligibility('claim', 'evidence', '{}')).toBe('ready');
  });
});

describe('question desk home and lead order', () => {
  const page = (slug: string, updatedAt: string, extra: VaultDoc['frontmatter'] = {}): VaultDoc => ({
    ...doc(slug), frontmatter: { title: slug, sources: ['sources/a.md', 'sources/b.md'], ...extra }, updatedAt,
  });

  it('lists the five newest wiki pages, newest first, without saved questions or concept documents', () => {
    const docs = [
      page('wiki/a', '2026-11-01T00:00:00Z'), page('wiki/b', '2026-11-05T00:00:00Z'), page('wiki/c', '2026-11-03T00:00:00Z'),
      page('wiki/d', '2026-11-07T00:00:00Z'), page('wiki/e', '2026-11-02T00:00:00Z'), page('wiki/f', '2026-11-06T00:00:00Z'),
      page('wiki/answers/kept', '2026-11-20T00:00:00Z'), page('wiki/concept', '2026-11-19T00:00:00Z', { kind: 'capability' }),
    ];
    const recent = recentDeskPages(docs, 5);
    expect(recent.map((row) => row.slug)).toEqual(['wiki/d', 'wiki/f', 'wiki/b', 'wiki/c', 'wiki/e']);
    expect(recent[0]!.sourcePaths).toEqual(['sources/a.md', 'sources/b.md']);
  });

  it('carries a page summary so the home can show what each page is about', () => {
    const [withSummary, without] = recentDeskPages([
      page('wiki/a', '2026-11-02T00:00:00Z', { summary: '  Refunds close after seven days.  ' }),
      page('wiki/b', '2026-11-01T00:00:00Z'),
    ], 2);
    expect(withSummary!.summary).toBe('Refunds close after seven days.');
    expect(without!.summary).toBeNull();
  });

  it('shows no summary where it only repeats the title', () => {
    const [repeated] = recentDeskPages([page('wiki/a', '2026-11-02T00:00:00Z', { summary: ' wiki/a. ' })], 1);
    expect(repeated).toMatchObject({ title: 'wiki/a', summary: null });
  });

  it('orders pages written on the same day by slug, so the list does not shuffle', () => {
    const day = '2026-11-01T00:00:00Z';
    expect(recentDeskPages([page('wiki/b', day), page('wiki/c', day), page('wiki/a', day)], 2).map((row) => row.slug)).toEqual(['wiki/a', 'wiki/b']);
  });

  it('dates and orders recent pages by their recorded compiled_at, falling back to the listed day only when it is missing', () => {
    const docs = [
      page('wiki/old-run', '2026-11-21T09:00:00Z', { compiled_at: '2026-11-16T14:48:55Z' }),
      page('wiki/new-run', '2026-11-21T08:00:00Z', { compiled_at: '2026-11-20T14:48:55Z' }),
      page('wiki/unrecorded', '2026-11-18T00:00:00Z'),
    ];
    const recent = recentDeskPages(docs, 3);
    expect(recent.map((row) => row.slug)).toEqual(['wiki/new-run', 'wiki/unrecorded', 'wiki/old-run']);
    expect(recent.map((row) => row.writtenAtMs)).toEqual([
      Date.parse('2026-11-20T14:48:55Z'), Date.parse('2026-11-18T00:00:00Z'), Date.parse('2026-11-16T14:48:55Z'),
    ]);
  });

  it('marks every place each matched piece appears, nothing else', () => {
    const runs = questionTermRuns('배송 후 15일 안에는 반품할 수 있다. refund ok', ['안에', '반품', 'refund']);
    expect(runs.filter((run) => run.strong).map((run) => run.text)).toEqual(['안에', '반품', 'refund']);
    expect(runs.map((run) => run.text).join('')).toBe('배송 후 15일 안에는 반품할 수 있다. refund ok');
  });

  it('shows a sentence that fits whole and a longer one as a window around its first matched piece', () => {
    const short = 'Refund approval queues a stock restoration job.';
    expect(deskSentenceWindow(short, ['refund'])).toBe(short);
    const long = `${'Before the refund clause. '.repeat(40)}${'Stock waits. '.repeat(40)}`;
    expect(deskSentenceWindow(long, ['refund'])).toMatch(/^Before the refund clause\..*…$/u);
    const late = `${'padding words here. '.repeat(60)}The refund is queued.${' trailing words.'.repeat(60)}`;
    const window = deskSentenceWindow(late, ['refund']);
    expect(window.length).toBeLessThanOrEqual(DESK_SENTENCE_LIMIT + 2);
    expect(window.startsWith('…') && window.endsWith('…')).toBe(true);
    expect(window).toContain('The refund is queued.');
    // Rust hands a Hangul stem word's matched piece, which the window centres on.
    expect(deskSentenceWindow(`${'가나다라 '.repeat(100)}반품할 수 있다${' 마바사'.repeat(100)}`, ['반품']))
      .toContain('반품할 수 있다');
  });

  it('cuts a window between graphemes, never inside one', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    const accent = 'e\u0301';
    const text = `${family.repeat(40)}${accent.repeat(31)} refund ${accent.repeat(31)}${family.repeat(40)}`;
    const window = deskSentenceWindow(text, ['refund']);
    expect(window.length).toBeLessThanOrEqual(DESK_SENTENCE_LIMIT + 2);
    const graphemes = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(window.slice(1, -1).trim())]
      .map((part) => part.segment);
    for (const grapheme of graphemes) expect([family, accent, ' ', ...'refund']).toContain(grapheme);
  });
});

describe('question desk rows found by meaning', () => {
  const opened: DeskLead = {
    kind: 'source', key: 'source:sources/returns.md#l5', reason: 'meaning', pieces: ['opened', 'back'],
    hit: { path: 'sources/returns.md', anchor: 'l5', text: 'Opened items cannot go back.', score: 0 },
  };

  it('marks no word of a row only meaning found, and the matched pieces of one words found', () => {
    expect(deskLeadTermRuns(opened, 'Opened items cannot go back.').filter((run) => run.strong)).toEqual([]);
    expect(deskLeadTermRuns({ ...opened, reason: 'words' }, 'Opened items cannot go back.').filter((run) => run.strong).map((run) => run.text)).toEqual(['Opened', 'back']);
  });

  it('reaches the report brief as a row of the list, in the order the list shows', () => {
    const words: DeskLead = {
      kind: 'source', key: 'source:sources/returns.md#l2', reason: 'words', pieces: ['refund', 'window'],
      hit: { path: 'sources/returns.md', anchor: 'l2', text: 'Refund window is 15 days.', score: 1 },
    };
    const evidence = deskBriefEvidence([words, opened]);
    expect(evidence.sourceHits.map((hit) => hit.anchor)).toEqual(['l2', 'l5']);
    const brief = buildQuestionDeskReportBrief({ question: 'Can I return an opened box?', vaultRoot: '/folder', locale: 'en', ...evidence, coverage: 'Searched 1 of 1 source files.' });
    expect(brief).toContain('[[src:sources/returns.md#l5]]: Opened items cannot go back.');
    expect(brief.indexOf('#l2]]')).toBeLessThan(brief.indexOf('#l5]]'));
  });
});

describe('question desk search by meaning prefixes', () => {
  it('names the top folder of each searched file once, in composed and decomposed form, and a top-level file by itself', () => {
    expect(deskSearchPrefixes(['wiki/returns.md', 'wiki/team/a.md', 'sources/a.md', 'sources/b/c.md', 'project.md']))
      .toEqual(['wiki/', 'sources/', 'project.md']);
    const prefixes = deskSearchPrefixes(['원문/회의록.md', 'wiki/a.md']);
    expect(prefixes).toEqual(['원문/', '원문/'.normalize('NFD'), 'wiki/']);
    expect(new Set(prefixes).size).toBe(3);
  });

  it("asks over every file when the folders would pass the app's limits", () => {
    const many = Array.from({ length: MAX_VECTOR_PREFIXES + 1 }, (_, index) => `folder-${index}/a.md`);
    expect(deskSearchPrefixes(many.slice(0, MAX_VECTOR_PREFIXES))).toHaveLength(MAX_VECTOR_PREFIXES);
    expect(deskSearchPrefixes(many)).toEqual([]);
    const longest = `${'a'.repeat(MAX_VECTOR_PREFIX_BYTES - 1)}/`;
    expect(deskSearchPrefixes([`${longest}a.md`])).toEqual([longest]);
    expect(deskSearchPrefixes([`b${longest}a.md`, 'wiki/a.md'])).toEqual([]);
  });
});
