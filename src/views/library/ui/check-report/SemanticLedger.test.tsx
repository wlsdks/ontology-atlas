import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LintFinding, LintNodeCandidate } from '@/features/library';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';
import ko from '../../../../../messages/ko.json';
import { findingKey } from '../../model/check-report/check-report-outline';
import { SemanticLedger } from './SemanticLedger';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: native.invoke }));
beforeEach(() => {
  native.invoke.mockImplementation(invokeOf({ talk_words_shown: ({ texts }) => ({ shown: texts.map((text) => (text.includes('hunter2x') ? text.replace('hunter2x', '••••') : null)) }) }));
});

const link = (a: string, b: string): LintFinding => ({ code: 'missing-link', pages: [a, b], summary: `${a}와 ${b}는 같은 주제예요` });
const LINKS = [link('wiki/a', 'wiki/b'), link('wiki/b', 'wiki/c'), link('wiki/c', 'wiki/d')];

function Ledger(props: Partial<Parameters<typeof SemanticLedger>[0]>) {
  return <SemanticLedger findings={[]} candidates={[]} lastLint={null} checkRun={null} checkRunning={false} busy={false}
    conversationOpen={false} candidatesOpen={false} onToggleCandidates={() => {}} onFix={() => {}} onRewriteAnswer={() => {}}
    onPropose={null} onOpenPage={() => {}} {...props} t={useTranslations('library')} />;
}
const draw = (props: Parameters<typeof Ledger>[0]) => render(<IntlProvider locale="ko" messages={ko}><Ledger {...props} /></IntlProvider>);

describe('missing links', () => {
  it('are added by one press, or one at a time', () => {
    const onFix = vi.fn();
    draw({ findings: LINKS, onFix });
    fireEvent.click(screen.getByRole('button', { name: '링크 3개 모두 잇기' }));
    expect(onFix).toHaveBeenLastCalledWith(LINKS);
    fireEvent.click(screen.getAllByTestId('library-finding-fix')[1]!);
    expect(onFix).toHaveBeenLastCalledWith([LINKS[1]]);
  });

  it('leaves the ones already added out of the one press, and offers none for a single one', () => {
    const onFix = vi.fn();
    const { rerender } = draw({ findings: LINKS, onFix, fixedKeys: new Set([findingKey(LINKS[0]!)]) });
    fireEvent.click(screen.getByRole('button', { name: '링크 2개 모두 잇기' }));
    expect(onFix).toHaveBeenLastCalledWith(LINKS.slice(1));
    rerender(<IntlProvider locale="ko" messages={ko}><Ledger findings={LINKS} fixedKeys={new Set(LINKS.slice(1).map(findingKey))} /></IntlProvider>);
    expect(screen.queryByTestId('library-findings-link-all')).toBeNull();
  });
});

describe('a pair of pages', () => {
  it('ends the first with its dot, so a wrapped line never opens on a lone one', () => {
    draw({ findings: [LINKS[0]!] });
    const [first, second] = screen.getAllByTestId('library-finding-page').map((door) => door.parentElement!.textContent);
    expect([first, second]).toEqual(['a·', 'b']);
  });
});

describe('a finding on a saved answer', () => {
  const stale: LintFinding = { code: 'superseded', pages: ['wiki/answers/refund', 'wiki/refund'], summary: '답이 옛 기한을 말해요' };

  it('offers the rewrite, never a fix', () => {
    const onRewriteAnswer = vi.fn();
    draw({ findings: [stale], onRewriteAnswer });
    expect(screen.queryByTestId('library-finding-fix')).toBeNull();
    fireEvent.click(screen.getByTestId('library-finding-rewrite-answer'));
    expect(onRewriteAnswer).toHaveBeenCalledWith('wiki/answers/refund');
  });

  it('is fixed on the page where the page is the one left behind', () => {
    draw({ findings: [{ ...stale, pages: ['wiki/refund', 'wiki/answers/refund'] }] });
    expect(screen.getByTestId('library-finding-fix')).toBeVisible();
    expect(screen.queryByTestId('library-finding-rewrite-answer')).toBeNull();
  });
});

describe('what may be a secret', () => {
  const finding: LintFinding = { code: 'missing-link', pages: ['wiki/a', 'wiki/b'], summary: '한쪽은 비밀번호가 hunter2x라고 해요' };
  const candidate: LintNodeCandidate = { name: 'hunter2x', kind: 'domain', pages: ['wiki/a'], why: '비밀번호 hunter2x가 나와요' };

  it('is masked wherever the row tells it, and the press hands on the finding as it was read', async () => {
    const [onFix, onPropose] = [vi.fn(), vi.fn()];
    const { container } = draw({ findings: [finding], candidates: [candidate], onFix, onPropose });
    await waitFor(() => expect(screen.getByTestId('library-finding')).toHaveTextContent('한쪽은 비밀번호가 ••••라고 해요'));
    expect(container.innerHTML).not.toContain('hunter2x');
    fireEvent.click(screen.getByTestId('library-finding-fix'));
    expect(onFix).toHaveBeenCalledWith([finding]);
    fireEvent.click(screen.getByTestId('library-candidate-propose'));
    expect(onPropose).toHaveBeenCalledWith(candidate, '••••');
  });

  it('is shown for the one finding whose press was used', async () => {
    const other = { ...finding, pages: ['wiki/c', 'wiki/d'] };
    draw({ findings: [finding, LINKS[0]!, other] });
    const presses = await screen.findAllByTestId('show-original');
    expect(presses).toHaveLength(2);
    fireEvent.click(presses[0]!);
    const [pressed, , masked] = screen.getAllByTestId('library-finding');
    expect(pressed).toHaveTextContent('한쪽은 비밀번호가 hunter2x라고 해요');
    expect(masked).toHaveTextContent('한쪽은 비밀번호가 ••••라고 해요');
  });
});
