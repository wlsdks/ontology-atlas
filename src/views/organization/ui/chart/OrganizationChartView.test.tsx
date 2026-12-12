import { fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { OrganizationChart } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import enMessages from '../../../../../messages/en.json';
import golden from '../../../../../src-tauri/crates/organization-documents/tests/fixtures/organization-chart.json';
import { renderInAppRouter } from '../../../../../tests/helpers/app-router';
import { OrganizationChartView } from './OrganizationChartView';

/** The crate's own answer for its committed fixture folder. */
const CHART = golden as OrganizationChart;

async function renderChart(onAddToMeeting: (slug: string) => void = () => undefined, chart: OrganizationChart = CHART) {
  return renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages}>
      <OrganizationChartView
        chart={chart}
        rootPath="/folder"
        turnRunning={false}
        documents={new Map()}
        titleOf={(slug) => slug}
        relationLabel={(says) => says}
        answerLabel={(_says, answer) => answer}
        renderDocument={(target) => <p data-testid="document-detail">{target.slug} {target.relation ?? ''}</p>}
        onAddToMeeting={onAddToMeeting}
      />
    </IntlProvider>,
    { address: '/en/organization/' },
  );
}

const room = (name: string) => screen.getByRole('group', { name });
const seat = (name: RegExp) => screen.getByRole('button', { name });

describe('the org chart drawn from the crate\'s answer', () => {
  it('draws every seat in the room of its unit, the rest in Not placed, and what nobody holds in the tray', async () => {
    await renderChart();
    const claims = within(room('Claims team'));
    expect(claims.getByRole('button', { name: /^Claims team lead · Rui$/ })).toBeTruthy();
    expect(claims.getByRole('button', { name: /^Engineer · No holder on file$/ })).toBeTruthy();
    const finance = within(room('Finance'));
    expect(finance.getByRole('button', { name: /^Finance lead · No holder on file · 1 question to ask about this seat · a promise 7 days past due$/ })).toBeTruthy();
    // The days carry their unit on the tile; the words are its name and its title.
    const pastDue = finance.getByRole('img', { name: 'a promise 7 days past due' });
    expect(pastDue.textContent).toBe('7d');
    expect(pastDue.getAttribute('title')).toBe('a promise 7 days past due');
    expect(finance.getByRole('img', { name: '1 question to ask about this seat' }).getAttribute('title')).toBe('1 question to ask about this seat');

    const notPlaced = within(room('Not placed'));
    expect(notPlaced.getByRole('button', { name: /^Operations manager · No holder on file$/ })).toBeTruthy();
    // An ended unit that holds no seat: hatched, struck and dated, never drawn as "outside".
    expect(notPlaced.getByRole('button', { name: /^Operations office · Ended 2026-03-01$/ })).toBeTruthy();

    const tray = within(room('Held by no one'));
    expect(tray.getByText('2')).toBeTruthy();
    expect(tray.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Decides · Vendor choice', 'Owns · Ledger']);
    expect(screen.getAllByRole('button', { name: /Vendor choice/ })).toHaveLength(1);
  });

  it('names a holding at rest only where accounts differ, on both holders', async () => {
    await renderChart();
    expect(screen.getAllByRole('button', { name: 'Decides · Refund threshold · Accounts differ' })).toHaveLength(2);
    const lead = within(room('Claims team'));
    // Agreeing holdings are their kind's mark alone: named for assistive technology, no visible name.
    expect(lead.getByRole('button', { name: 'Owns · Claims database' }).textContent).toBe('');
    expect(lead.getByRole('button', { name: 'Does · Refund approval' }).textContent).toBe('');
    expect(screen.queryByTestId('organization-chart-line')).toBeNull();
  });

  it('joins the two holders when a seat is pressed, shows the seat in the panel, and returns to rest on Escape', async () => {
    const onAddToMeeting = vi.fn();
    await renderChart(onAddToMeeting);
    const rest = within(screen.getByTestId('organization-chart-panel'));
    expect(rest.getByText('Who sits where and holds what')).toBeTruthy();
    expect(rest.getByText('Wants · Opposes')).toBeTruthy();

    fireEvent.click(seat(/^Claims team lead · Rui$/));
    const lines = screen.getAllByTestId('organization-chart-line');
    expect(lines.map((line) => line.getAttribute('data-tone'))).toEqual(['tension']);
    expect(screen.getByTestId('organization-chart-panel-title').textContent).toBe('Claims team lead');
    const engineer = seat(/^Engineer/).closest('[data-chart-place]')!;
    expect(engineer.getAttribute('data-lit')).toBe('false');
    expect(seat(/^Finance lead/).closest('[data-chart-place]')!.getAttribute('data-lit')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Add to the meeting' }));
    expect(onAddToMeeting).toHaveBeenCalledWith('organization/roles/claims-team-lead');

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('organization-chart-line')).toBeNull();
    expect(engineer.getAttribute('data-lit')).toBeNull();
  });

  it('draws the past-due promise to whom it was made, in the past-due colour', async () => {
    await renderChart();
    fireEvent.click(seat(/^Finance lead/));
    expect(screen.getAllByTestId('organization-chart-line').map((line) => line.getAttribute('data-tone'))).toEqual(['tension', 'pastDue']);
    fireEvent.click(seat(/^Finance lead/));
    expect(screen.queryByTestId('organization-chart-line')).toBeNull();
  });

  it('tells wants, opposes and only heard apart when a goal is pressed', async () => {
    await renderChart();
    fireEvent.click(screen.getByRole('button', { name: /^Faster refunds · Wants 1 · Opposes 2$/ }));
    expect(screen.getAllByTestId('organization-chart-stance').map((mark) => mark.getAttribute('aria-label'))).toEqual([
      'Wants',
      'Opposes · Only heard',
      'Opposes',
    ]);
    expect(screen.getByTestId('document-detail').textContent).toContain('organization/goals/faster-refunds');
    expect(screen.queryByTestId('organization-chart-line')).toBeNull();
  });

  it('opens a holding\'s ordinary detail at the relation that holds it', async () => {
    await renderChart();
    fireEvent.click(within(room('Held by no one')).getByRole('button', { name: 'Owns · Ledger' }));
    expect(screen.getByTestId('document-detail').textContent).toBe('organization/systems/ledger owned_by');
  });

  it('makes the goal strip, the floor and the tray one tab stop each, moved through by arrows in reading order', async () => {
    await renderChart();
    const stops = [...document.querySelectorAll<HTMLElement>('[data-chart-item]')].filter((item) => item.tabIndex === 0);
    expect(stops.map((item) => item.closest<HTMLElement>('[data-chart-region]')!.dataset.chartRegion)).toEqual(['goals', 'floor', 'tray']);
    const floorStop = stops[1];
    expect(floorStop.getAttribute('aria-label')).toBe('Claims team');
    floorStop.focus();
    fireEvent.keyDown(floorStop, { key: 'ArrowRight' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Claims team lead · Rui');
    expect((document.activeElement as HTMLElement).tabIndex).toBe(0);
    expect(floorStop.tabIndex).toBe(-1);
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Operations manager · No holder on file');
  });

  it('folds forty-one seats, opens the first room with a difference, and opening another folds it', async () => {
    const unit = (slug: string, title: string, counts: { seats: number; differ?: number; pastDue?: number }) => ({
      slug, title, partOf: null, partOfDiffers: false, ended: null, holds: [], differ: 0, pastDue: 0, ...counts,
    });
    const units = [unit('organization/units/intake', 'Intake', { seats: 14 }), unit('organization/units/payments', 'Payments', { seats: 14, differ: 1 }), unit('organization/units/review', 'Review', { seats: 13, pastDue: 1 })];
    const seats = Array.from({ length: 41 }, (_, index) => ({
      slug: `organization/roles/seat-${index}`, title: `Seat ${index}`, unit: units[Math.min(2, Math.floor(index / 14))]!.slug,
      holder: `Person ${index}`, ended: null, holds: [], ask: 0, differ: index === 20 ? 1 : 0, pastDue: null, promises: [],
    }));
    await renderChart(undefined, { ...CHART, units, seats } as OrganizationChart);
    const open = () => screen.getAllByTestId('organization-chart-room').filter((element) => !element.hasAttribute('data-folded'));
    expect(screen.getByTestId('organization-chart')).toHaveAttribute('data-chart-folded', 'true');
    expect(open()).toHaveLength(1);
    expect(within(open()[0]!).getAllByTestId('organization-chart-seat')).toHaveLength(14);
    expect(within(open()[0]!).getByRole('button', { name: /^Payments/ })).toBeInTheDocument();
    const intake = screen.getByRole('button', { name: 'Intake · 14 seats' });
    expect(intake).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(intake);
    expect(intake).toHaveAttribute('aria-expanded', 'true');
    expect(open()).toHaveLength(1);
    expect(within(open()[0]!).getByRole('button', { name: /^Intake/ })).toBeInTheDocument();
  });
});
