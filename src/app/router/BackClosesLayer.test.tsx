import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createBrowserHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it } from 'vitest';

import en from '../../../messages/en.json';
import { useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Dialog } from '@/shared/ui';

import { BackClosesLayer } from './BackClosesLayer';
import { LeaveQuestion } from './LeaveQuestion';

function Map() {
  const [detail, setDetail] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [dock, setDock] = useState(false);
  const [form, setForm] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  useUnsavedText(unsaved);
  useEscapeLayer({ open: dock, onEscape: () => setDock(false) });
  useEscapeLayer({ open: form, onEscape: () => setForm(false), closesOnBack: true });
  return (
    <>
      <button type="button" onClick={() => setDetail(true)}>Open detail</button>
      <button type="button" onClick={() => setDock(true)}>Open dock</button>
      <button type="button" onClick={() => setForm(true)}>Open form</button>
      {form ? <p>A form</p> : null}
      <button type="button" onClick={() => setUnsaved(true)}>Type</button>
      <Dialog open={detail} onClose={() => setDetail(false)} aria-label="Detail">
        <button type="button" onClick={() => setConfirm(true)}>Delete</button>
      </Dialog>
      <Dialog open={confirm} onClose={() => setConfirm(false)} aria-label="Confirm"><button type="button">Yes</button></Dialog>
    </>
  );
}

async function openMap() {
  window.history.pushState(null, '', '/wiki');
  const root = createRootRoute({
    component: () => (
      <IntlProvider locale="en" messages={en}>
        <LeaveQuestion />
        <BackClosesLayer />
        <Outlet />
      </IntlProvider>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: 'wiki', component: () => <p>Wiki</p> }),
      createRoute({ getParentRoute: () => root, path: 'map', component: Map }),
    ]),
    history: createBrowserHistory(),
  });
  await act(async () => void render(<RouterProvider router={router as never} />));
  await act(() => router.navigate({ to: '/map' as never }));
  await screen.findByText('Open detail');
}
const back = () => act(async () => window.history.back());
const staysOnTheMap = () => waitFor(() => expect(window.location.pathname).toBe('/map'));
const press = (name: string) => fireEvent.click(screen.getByText(name));

afterEach(cleanup);

describe('Back over what is open', () => {
  it('closes one dialog at a time, and only then leaves the screen', async () => {
    await openMap();
    press('Open detail');
    press('Delete');
    await back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Confirm' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Detail' })).toBeTruthy();
    await staysOnTheMap();
    await back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Detail' })).toBeNull());
    await staysOnTheMap();
    await back();
    await screen.findByText('Wiki');
  });

  it('asks about no text behind a dialog it only closes', async () => {
    await openMap();
    press('Type');
    press('Open detail');
    await back();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Detail' })).toBeNull());
    expect(screen.queryByTestId('leave-question')).toBeNull();
    await staysOnTheMap();
  });

  it('leaves the screen when only something beside it is open', async () => {
    await openMap();
    press('Open dock');
    await back();
    await screen.findByText('Wiki');
  });

  it('closes a form that asked for it, and the next Back leaves', async () => {
    await openMap();
    press('Open form');
    await back();
    await waitFor(() => expect(screen.queryByText('A form')).toBeNull());
    await staysOnTheMap();
    await back();
    await waitFor(() => expect(window.location.pathname).toBe('/wiki'));
  });
});
