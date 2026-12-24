import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import {
  prepareAnswerRefresh,
  type AnswerRevisionStore,
} from '@/features/library/lib/questions/answer-revision-store';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import type { AnswerReview } from '@/shared/lib/open-vault/library-protocol';

import type { AnswerRewrite } from '../../lib/questions/answer-rewrites';
import type { AnswerBandState } from '../../model/questions/answer-band';
import { AnswerBand } from './AnswerBand';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) =>
  (await import('@/tests/helpers/text-commands')).textCommandRuntime(importOriginal));

const BAND = koMessages.library.answers.band;
const FAILURES: Record<string, string> = koMessages.failures;
const NEW = 'sources/2026/환불 결정.md';
const asks = (moved: Partial<AnswerReview> = { arrived: [NEW] }): AnswerReview => (
  { slug: 'wiki/answers/a', changed: [], missing: [], pages: [], arrived: [], ...moved });

type Ready = Extract<AnswerRewrite, { phase: 'ready' }>;
const ready = (over: Partial<Ready> = {}, sentences: Ready['draft']['sentences'] = { before: '7일 안에 돼요. [[src:sources/a.md#l1]]', after: '14일 안에 돼요. [[src:sources/a.md#l2]]' }): Ready => ({
  phase: 'ready', startedAt: 0, asks: asks(), saving: false, error: null, outdated: false, draft: { sentences } as Ready['draft'], ...over,
});

/** Three Latin words in a row are a sentence nobody translated; two may be a name (`Claude Code`). */
const englishSentences = (text: string | null) =>
  text?.match(/(?:\b[A-Za-z][A-Za-z'-]*\b[ ,]+){2,}\b[A-Za-z][A-Za-z'-]*\b/g) ?? [];

function draw(state: AnswerBandState | null, acts: Partial<Parameters<typeof AnswerBand>[0]> = {}) {
  const spies = { onRewrite: vi.fn(), onStop: vi.fn(), onUse: vi.fn(), onKeep: vi.fn(), onSeeSaved: vi.fn(), onSeeDraft: vi.fn(), onOpenCurrent: vi.fn(), onCitationPress: vi.fn() };
  const tree = (now: AnswerBandState | null) => (
    <IntlProvider locale="ko" messages={koMessages}>
      <AnswerBand state={now} agentDoor={false} busy={false} pageTitle={(slug) => `${slug} 제목`} knownOriginalPaths={new Set(['sources/a.md'])} {...spies} {...acts} />
    </IntlProvider>
  );
  const view = render(tree(state));
  return { ...spies, to: (next: AnswerBandState | null) => view.rerender(tree(next)) };
}

describe('the band over a saved answer', () => {
  it('names two of the sources that came in, counts the rest, and asks for a rewrite on one press', () => {
    const { onRewrite } = draw({ kind: 'asks', asks: asks({ arrived: [NEW, 'b.md', 'c.md', 'd.md'] }) });
    expect(screen.getByTestId('answer-band')).toHaveTextContent(`${BAND.asks.arrived}환불 결정, b 외 2개`);
    fireEvent.click(screen.getByTestId('answer-refresh-start'));
    expect(onRewrite).toHaveBeenCalledOnce();
  });

  it('offers no press it would refuse: none without an agent, a waiting one while the agent is at other work', () => {
    draw({ kind: 'asks', asks: asks() }, { onRewrite: null });
    expect(screen.queryByTestId('answer-refresh-start')).toBeNull();
    draw({ kind: 'asks', asks: asks() }, { busy: true });
    expect(screen.getByTestId('answer-refresh-start')).toBeDisabled();
  });

  it('stops from here only while no conversation beside it has the Stop', () => {
    const writing = { kind: 'writing', asks: asks(), startedAt: Date.now() } as const;
    const { onStop } = draw(writing);
    fireEvent.click(screen.getByTestId('answer-refresh-stop'));
    expect(onStop).toHaveBeenCalledOnce();
    draw(writing, { onStop: null });
    expect(screen.getAllByTestId('answer-refresh-stop')).toHaveLength(1);
  });

  it('puts the two first sentences together with their citations, named after the source that was read', () => {
    const { onUse, onKeep, onSeeSaved, onCitationPress } = draw({ kind: 'ready', ready: ready() });
    expect(screen.getByTestId('answer-band-read')).toHaveTextContent('새 자료 환불 결정을 읽고 답을 다시 썼어요');
    expect(screen.getByTestId('answer-band-before')).toHaveTextContent('7일 안에 돼요.');
    expect(screen.getByTestId('answer-band-after')).toHaveTextContent('14일 안에 돼요.');
    fireEvent.click(screen.getByTestId('answer-band-after').querySelector('button')!);
    expect(onCitationPress.mock.calls[0]![0]).toMatchObject({ path: 'sources/a.md', anchor: 'l2' });
    fireEvent.click(screen.getByTestId('answer-use-new'));
    fireEvent.click(screen.getByTestId('answer-keep-saved'));
    fireEvent.click(screen.getByTestId('answer-see-saved'));
    for (const act of [onUse, onKeep, onSeeSaved]) expect(act).toHaveBeenCalledOnce();
  });

  it('says the answer is the same instead of showing one sentence twice', () => {
    draw({ kind: 'ready', ready: ready({}, null) });
    expect(screen.getByTestId('answer-band')).toHaveTextContent(BAND.sameNew);
    expect(screen.queryByTestId('answer-band-before')).toBeNull();
  });

  it('has only a rewrite to offer once the answer it was compared with is another text', () => {
    draw({ kind: 'ready', ready: ready({ outdated: true, error: { sentence: '그사이 바뀌었어요.', detail: 'changed' } }) });
    expect(screen.getByRole('alert')).toHaveTextContent('그사이 바뀌었어요.');
    expect(screen.queryByTestId('answer-use-new')).toBeNull();
    expect(screen.getByTestId('answer-refresh-start')).toBeEnabled();
  });

  it('leads from an earlier answer to the current one, and to the new one while it waits', () => {
    const { onOpenCurrent } = draw({ kind: 'replaced', slug: 'wiki/answers/b', says: '14일 안에 돼요.' });
    expect(screen.getByTestId('answer-band')).toHaveTextContent('이전 답이에요지금 답: 14일 안에 돼요.');
    fireEvent.click(screen.getByTestId('answer-open-current'));
    expect(onOpenCurrent).toHaveBeenCalledWith('wiki/answers/b');
    const { onSeeDraft } = draw({ kind: 'waits', ready: ready() });
    expect(screen.getAllByTestId('answer-band')[1]).toHaveTextContent('새 답: 14일 안에 돼요.');
    fireEvent.click(screen.getByTestId('answer-see-draft'));
    expect(onSeeDraft).toHaveBeenCalledOnce();
  });

  it('keeps the focus in the band when the pressed button leaves with its state', () => {
    const { to } = draw({ kind: 'asks', asks: asks() });
    screen.getByTestId('answer-refresh-start').focus();
    to({ kind: 'writing', asks: asks(), startedAt: Date.now() });
    expect(screen.getByTestId('answer-band')).toHaveFocus();
  });
});

/* A Korean reader once pressed the redraft and read "The retained question or its history cannot be read."
   on the page: the sentence a module threw for its developer. */
describe('a rewrite that fails speaks the reader\'s language', () => {
  const SLUG = 'wiki/answers/original';
  const SOURCE = 'sources/plan.md';
  const page = (thread: string) => `---\ntitle: When?\nsources: [${SOURCE}]\n${thread}---\n## Summary\nSeptember\n`;
  const store = (text: string, hashes: Map<string, string>): AnswerRevisionStore => ({
    read: async () => text, observe: async () => hashes, create: async () => true, problemsOf: async () => [],
  });

  function Failed({ thrown }: { thrown: unknown }) {
    const { sentence, detail } = useFailureSentence()(thrown, '답을 다시 써 달라고 요청하지 못했어요.');
    return (
      <AnswerBand state={{ kind: 'failed', reason: sentence, detail }} agentDoor={false} busy={false} pageTitle={String} knownOriginalPaths={new Set()}
        onRewrite={() => {}} onStop={null} onUse={() => {}} onKeep={() => {}} onSeeSaved={() => {}} onSeeDraft={() => {}} onOpenCurrent={() => {}} onCitationPress={() => {}} />
    );
  }

  it.each([
    ['a malformed thread', page('answer_thread: "dispute-records"\n'), new Map([[SOURCE, 'a'.repeat(64)]]), 'answer-history-unreadable'],
    ['an unreadable original', page(''), new Map<string, string>(), 'answer-sources-unmeasured'],
  ])('%s', async (_, text, hashes, code) => {
    const thrown = await prepareAnswerRefresh(store(text, hashes), SLUG, [SOURCE]).then(() => null, (error: unknown) => error);
    render(<IntlProvider locale="ko" messages={koMessages}><Failed thrown={thrown} /></IntlProvider>);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(FAILURES[code]!);
    expect(alert).toHaveTextContent('이전 답은 그대로예요.');
    expect(englishSentences(alert.textContent)).toEqual([]);
    expect(alert.getAttribute('data-failure-detail')).toBeTruthy();
  });

  it('a failure nobody named falls back to this screen\'s own sentence', () => {
    render(<IntlProvider locale="ko" messages={koMessages}><Failed thrown={new Error('ENOSPC: no space left on device')} /></IntlProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent('답을 다시 써 달라고 요청하지 못했어요. 이전 답은 그대로예요.');
  });
});
