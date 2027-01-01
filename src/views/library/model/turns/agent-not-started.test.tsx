import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider, useTranslations } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LintNodeCandidate } from '@/features/library';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import { useWikiTemplateProblems } from '../reader/use-wiki-template-problems';
import { useCompileSender } from '../sources/use-compile-sender';
import { useLibraryTurns } from './use-library-turns';

const mocks = vi.hoisted(() => ({ log: vi.fn() }));
vi.mock('@/shared/lib/failures/report-webview-error', () => ({ reportWebviewError: mocks.log }));
vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => ({ useIsScreenOnShow: () => () => true }));

const thrown = new Error("Cannot read properties of undefined (reading 'slug')");
const show = vi.fn();
const PAGE = { slug: 'wiki/records', title: 'Records' };
const agent = { route: 'agent', runtime: null, localModel: null, localCompile: { status: 'idle' }, openingRequest: null, start: () => { throw thrown; } };
const model = { wikiPages: [], sources: [], hashes: new Map(), pagesBySlug: new Map(), needsCompileCount: 0, log: { lastLint: null }, structural: { findingCount: 0, groups: [] },
  verdicts: new Map([[PAGE.slug, { ok: false, problems: [{ code: 'uncited-fact', message: '', detail: { key: 'uncited-line', values: { text: '' } } }] }]]) };
const shared = (t: unknown) => ({ t, locale: 'en', toast: { show }, nativeVaultRootPath: '/folder', isCurrent: () => true, agent, model });

afterEach(() => vi.clearAllMocks());

describe.each([['en', en], ['ko', ko]] as const)('an agent that did not start (%s)', (locale, words) => {
  const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale={locale} messages={words} timeZone="UTC">{children}</IntlProvider>;
  const saidOnce = () => {
    expect(show.mock.calls).toEqual([[words.library.wiki.compileFailed, 'error']]);
    expect(mocks.log.mock.calls).toEqual([['error', thrown]]);
  };

  it('Compile says one sentence, keeps the batch unmarked and logs the text', () => {
    const { result } = renderHook(() => useCompileSender(shared(useTranslations('library')) as unknown as Parameters<typeof useCompileSender>[0]), { wrapper });
    expect(result.current.send([], false, null)).toBe(false);
    saidOnce();
  });

  it("a page's Fix says one sentence and logs the text", () => {
    const { result } = renderHook(() => useWikiTemplateProblems({
      ...shared(useTranslations('library')), turnRunning: false, busy: false, choose: vi.fn(),
      reader: { selectedWikiDoc: PAGE, outlineHeadings: [], handleHeadingNavigate: vi.fn() },
      turns: { writeMode: 'ask', pendingFixRef: { current: null } },
    } as unknown as Parameters<typeof useWikiTemplateProblems>[0]), { wrapper });
    act(() => result.current.wikiProblemFix!.onPress());
    saidOnce();
  });

  it.each(['handleLint', 'handlePropose'] as const)('%s says one sentence and logs the text', (press) => {
    const { result } = renderHook(() => useLibraryTurns({
      ...shared(useTranslations('library')), failureSentence: vi.fn(), markSelfWrite: vi.fn(), unmarkSelfWrite: vi.fn(), workVaultScope: 'folder:a',
      latestWorkVaultScopeRef: { current: 'folder:a' }, handle: null, setSelected: vi.fn(), latestSelectedRef: { current: null },
      skipReaderFocusRef: { current: false }, setTurnRunning: vi.fn(), setCompileRunning: vi.fn(), choose: vi.fn(), docs: [],
      currentDeskListingVersion: '1', latestDeskListingVersionRef: { current: '1' }, captureAnswerRefresh: vi.fn(), receiveAnswerRefresh: vi.fn(),
      knownSlugs: new Set(), workActivity: { libraryWorkActivity: { current: null, recent: [] }, setLibraryWorkActivity: vi.fn() },
    } as unknown as Parameters<typeof useLibraryTurns>[0]), { wrapper });
    act(() => { result.current[press]({ name: 'Payments', kind: 'domain', pages: [], why: '' } satisfies LintNodeCandidate, 'Payments'); });
    saidOnce();
  });
});
