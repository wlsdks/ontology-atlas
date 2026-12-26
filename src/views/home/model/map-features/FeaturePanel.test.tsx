import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import topology from '../../../../../messages/en/topology.json';
import type { MapPanelProps } from '@/shared/lib/features/map-seat';
import { FeaturePanel } from './FeaturePanel';

const words = topology.widgetError;
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

const standsOnReturn = vi.fn();
/** The seat as the map holds it: Close closes, and the concept's own panel stands where none is open. */
function Seat({ load, opening = 'first' }: { load: () => Promise<React.ComponentType<MapPanelProps>>; opening?: string }) {
  const [open, setOpen] = useState(true);
  const map = { close: () => setOpen(false), standsOnReturn } as unknown as MapPanelProps['map'];
  return (
    <IntlProvider locale="en" messages={{ topology }}>
      {open ? null : <p>the concept itself</p>}
      <FeaturePanel id="deskLamp" load={load} open={open} opening={{ key: opening, chosen: { documents: ['a'], setName: null }, kept: null }} map={map} onExited={() => {}} />
    </IntlProvider>
  );
}
const Lamp = () => <p>a lamp</p>;
const drawn = async (ui: React.ReactElement) => { let view!: ReturnType<typeof render>; await act(async () => { view = render(ui); }); return view; };
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

/** Each way a panel fails, once. */
const FAILS_ONCE = {
  'a file that does not load': () => vi.fn<() => Promise<React.ComponentType<MapPanelProps>>>().mockRejectedValueOnce(new Error('no file')).mockResolvedValue(Lamp),
  'a panel that throws': () => {
    let isBroken = true;
    const Throws = () => { if (isBroken) throw new Error('no bulb'); return <Lamp />; };
    standsOnReturn.mockImplementation((stands: boolean) => { if (stands) isBroken = false; });
    return vi.fn(async () => Throws);
  },
};
it.each(Object.entries(FAILS_ONCE))('says %s, and draws the panel at one press', async (_, failing) => {
  await drawn(<Seat load={failing()} />);
  expect(screen.getByRole('alert')).toHaveTextContent(words.panelTitle);
  expect(screen.getByRole('button', { name: words.retry })).toHaveFocus();
  expect(standsOnReturn).toHaveBeenLastCalledWith(false);
  await press(words.retry);
  expect(screen.getByText('a lamp')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('gives the place back to the concept once closed, and starts anew for the next opening', async () => {
  const load = vi.fn<() => Promise<React.ComponentType<MapPanelProps>>>().mockRejectedValueOnce(new Error('no file')).mockResolvedValue(Lamp);
  const view = await drawn(<Seat load={load} />);
  await press(words.close);
  expect(screen.getByText('the concept itself')).toBeVisible();
  await act(async () => { view.rerender(<Seat load={load} opening="second" />); });
  expect(screen.getByText('a lamp')).toBeInTheDocument();
});
