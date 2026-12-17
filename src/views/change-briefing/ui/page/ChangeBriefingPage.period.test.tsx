import { choosePeriod, datesDialog, openChanges, openOriginals, setAnchor } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const range = () => screen.getByTestId('briefing-range');

async function enterMixed() {
  const page = await openChanges();
  await openOriginals();
  fireEvent.click(await screen.findByTestId('briefing-mixed'));
  await screen.findByTestId('briefing-narrative');
  return page;
}

describe('Changes page periods', () => {
  it('returns focus to the date control after Escape, from a key or a pointer that never focused it', async () => {
    await enterMixed();
    const opener = screen.getByRole('button', { name: 'Choose dates' });
    for (const press of [() => { opener.focus(); fireEvent.click(opener); }, () => { (document.activeElement as HTMLElement | null)?.blur(); fireEvent.click(opener); }]) {
      press();
      await waitFor(() => expect(screen.getByLabelText('Date in this period')).toHaveFocus());
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      await waitFor(() => expect(datesDialog()).toBeNull());
      await waitFor(() => expect(opener).toHaveFocus());
    }
  });

  it.each([
    ['Day', '2024-02-20', '2024-02-20', 'Tuesday, February 20, 2024', 'Feb 20, 2024'],
    ['Week', '2024-02-19', '2024-02-25', 'Feb 19 – 25, 2024', 'Feb 19 – 25, 2024'],
    ['Month', '2024-02-01', '2024-02-29', 'February 2024', 'Feb 1 – 29, 2024'],
    ['Year', '2024-01-01', '2024-12-31', '2024', 'Jan 1 – Dec 31, 2024'],
  ])('starts the first custom interval from the displayed %s range', async (period, start, end, preset, custom) => {
    const page = await enterMixed();
    await choosePeriod(period);
    setAnchor('2024-02-20');
    expect(range()).toHaveTextContent(preset);
    await choosePeriod('Custom dates');
    expect(screen.getByLabelText('Start date')).toHaveValue(start);
    expect(screen.getByLabelText('End date')).toHaveValue(end);
    expect(range()).toHaveTextContent(custom);
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(0);
  });

  it('keeps an applied custom range and an unfinished invalid draft when returning from a preset', async () => {
    await enterMixed();
    await choosePeriod('Custom dates');
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2024-02-10' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2024-02-12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show this period' }));
    expect(range()).toHaveTextContent('Feb 10 – 12, 2024');
    fireEvent.click(screen.getByRole('button', { name: 'Choose dates' }));
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2024-02-09' } });
    expect(within(datesDialog()!).getByRole('alert')).toBeInTheDocument();
    await choosePeriod('Day');
    setAnchor('2025-07-18');
    await choosePeriod('Custom dates');
    expect(screen.getByLabelText('Start date')).toHaveValue('2024-02-10');
    expect(screen.getByLabelText('End date')).toHaveValue('2024-02-09');
    expect(within(datesDialog()!).getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show this period' }));
    expect(range()).toHaveTextContent('Feb 10 – 12, 2024');
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2024-02-13' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show this period' }));
    expect(range()).toHaveTextContent('Feb 10 – 13, 2024');
  });

  it('does not replace an empty preset date with the launch date on first custom entry', async () => {
    await enterMixed();
    setAnchor('');
    await screen.findByTestId('briefing-status');
    await choosePeriod('Custom dates');
    expect(screen.getByLabelText('Start date')).toHaveValue('');
    expect(screen.getByLabelText('End date')).toHaveValue('');
    expect(within(datesDialog()!).getByRole('alert')).toBeInTheDocument();
  });

  it('keeps an open original when first custom entry describes the same period', async () => {
    await enterMixed();
    await choosePeriod('Day');
    setAnchor('2024-02-20');
    fireEvent.click(await screen.findByTestId('briefing-originals'));
    fireEvent.click(within(await screen.findByTestId('briefing-sources')).getAllByRole('button').find(row => row.getAttribute('data-control') === 'row')!);
    const original = await screen.findByTestId('briefing-original');
    const title = within(original).getAllByRole('heading')[0].textContent;
    await choosePeriod('Custom dates');
    expect(within(screen.getByTestId('briefing-original')).getAllByRole('heading')[0]).toHaveTextContent(title!);
    await waitFor(() => expect(screen.getByLabelText('Start date')).toHaveFocus());
    expect(screen.getByLabelText('Start date')).toHaveValue('2024-02-20');
  });

  it('navigates calendar periods and reads an inclusive custom interval', async () => {
    const page = await openChanges();
    await openOriginals();
    await choosePeriod('Month');
    setAnchor('2024-02-20');
    expect(range()).toHaveTextContent('February 2024');
    fireEvent.click(screen.getByRole('button', { name: 'Next period' }));
    expect(range()).toHaveTextContent('March 2024');
    await choosePeriod('Custom dates');
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2024-02-29' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2024-02-28' } });
    expect(within(datesDialog()!).getByRole('alert')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2024-02-29' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show this period' }));
    expect(range()).toHaveTextContent('Feb 29, 2024');
    await waitFor(() => {
      const last = page.bridge.probe.calls.filter(call => typeof call.args.startEpoch === 'number').at(-1)!.args;
      expect([last.startEpoch, last.endEpoch]).toEqual([Date.UTC(2024, 1, 29) / 1000, Date.UTC(2024, 2, 1) / 1000]);
    });
  });
});
