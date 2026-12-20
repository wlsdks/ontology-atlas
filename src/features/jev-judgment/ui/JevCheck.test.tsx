import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import { JevCheck } from './JevCheck';

const jev = vi.hoisted(() => ({ judge: vi.fn() }));
vi.mock('@/shared/lib/llm-connection/tauri-jev', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/llm-connection/tauri-jev')>()),
  jevJudge: jev.judge,
}));

function renderCheck(vaultPath: string | null, onSent = vi.fn()) {
  render(
    <IntlProvider locale="ko" messages={ko}>
      <JevCheck vaultPath={vaultPath} onSent={onSent} />
    </IntlProvider>,
  );
  return onSent;
}

afterEach(() => {
  jev.judge.mockReset();
});

describe('JevCheck', () => {
  it('shows the request before the one press, and that press sends exactly what was shown', async () => {
    jev.judge.mockResolvedValue({
      choice: 'contradicted', confidence: 0.9, probabilities: { supported: 0.05, contradicted: 0.9, insufficient: 0.05 },
      responseModel: 'jev-latest', loggedAt: '2026-12-18T00:00:00.000Z',
    });
    const onSent = renderCheck('/vault');
    expect(screen.getByTestId('jev-send')).toBeDisabled();

    fireEvent.change(screen.getByTestId('jev-claim'), { target: { value: '환불 요청만으로 재고가 바로 돌아온다.' } });
    fireEvent.change(screen.getByTestId('jev-evidence'), { target: { value: '환불이 승인되면 재고 복원 작업을 대기열에 넣는다.' } });
    const shown = screen.getByTestId('jev-request-preview').textContent;
    expect(shown).toContain('환불 요청만으로 재고가 바로 돌아온다.');
    expect(jev.judge).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('jev-send'));
    expect(await screen.findByTestId('jev-result')).toHaveAttribute('data-choice', 'contradicted');
    expect(jev.judge).toHaveBeenCalledTimes(1);
    expect(jev.judge).toHaveBeenCalledWith('/vault', shown);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('sends nothing without an open folder to record the transfer in', () => {
    renderCheck(null);
    fireEvent.change(screen.getByTestId('jev-claim'), { target: { value: 'A claim' } });
    fireEvent.change(screen.getByTestId('jev-evidence'), { target: { value: 'Some evidence' } });
    expect(screen.getByTestId('jev-send')).toBeDisabled();
    expect(screen.getByTestId('jev-send-blocked')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('jev-send'));
    expect(jev.judge).not.toHaveBeenCalled();
  });

  it('gives focus back to the send button in the commit that enables it again', async () => {
    let answer!: (judgment: unknown) => void;
    jev.judge.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    renderCheck('/vault');
    fireEvent.change(screen.getByTestId('jev-claim'), { target: { value: 'A claim' } });
    fireEvent.change(screen.getByTestId('jev-evidence'), { target: { value: 'Some evidence' } });
    const send = screen.getByTestId('jev-send');
    fireEvent.click(send);
    // The disabled button lost focus to the page, as Chromium and WebKit drop it.
    expect(document.activeElement).toBe(document.body);
    await act(async () => {
      answer({
        choice: 'supported', confidence: 0.8, probabilities: { supported: 0.8, contradicted: 0.1, insufficient: 0.1 },
        responseModel: 'jev-latest', loggedAt: '2026-12-18T00:00:00.000Z',
      });
    });
    expect(document.activeElement).toBe(send);
  });
});
