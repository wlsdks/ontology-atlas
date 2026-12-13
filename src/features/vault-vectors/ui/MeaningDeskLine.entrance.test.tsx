import { act, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import type { HTMLAttributes, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import { OFF_VECTOR_STATUS, type VectorStatus, type VectorStatusEvent } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { vaultVectorSource } from '@/shared/lib/vault-folder/vault-vectors/vault-vector-source';

const bridge = vi.hoisted(() => ({
  emit: null as ((event: VectorStatusEvent) => void) | null,
  first: new Map<string, unknown>(),
  entrances: [] as unknown[],
}));

vi.mock('@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors', async (original) => ({
  ...(await original<typeof import('@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors')>()),
  vectorStatus: async (rootPath: string) => bridge.first.get(rootPath),
  subscribeVectorStatus: (listener: (event: VectorStatusEvent) => void) => {
    bridge.emit = listener;
    return () => undefined;
  },
}));
/* The box is stood in for; its wrapper's own entrance is what is read. */
vi.mock('./MeaningRunStage', () => ({ MeaningRunStage: () => <div data-testid="box" /> }));
vi.mock('framer-motion', async (original) => {
  const { useState } = await import('react');
  const Div = ({ initial, animate, transition, exit, children, ...rest }: HTMLAttributes<HTMLDivElement> & Record<string, unknown>) => {
    const [from] = useState(initial);
    void animate; void transition; void exit;
    return <div {...rest} data-from={JSON.stringify(from)}>{children as ReactNode}</div>;
  };
  return { ...(await original<typeof import('framer-motion')>()), motion: { div: Div, span: Div } };
});

import { MeaningDeskLine } from './MeaningDeskLine';

const PREPARING: VectorStatus = { ...OFF_VECTOR_STATUS, phase: 'preparing', filesTotal: 400, passagesTotal: 4000 };
const READY: VectorStatus = { ...OFF_VECTOR_STATUS, phase: 'ready', filesTotal: 400, filesDone: 400 };

function desk(rootPath: string) {
  return (
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <MeaningDeskLine rootPath={rootPath} markdownFiles={400} onAsk={() => {}} />
    </IntlProvider>
  );
}
const entrance = () => screen.getByTestId('box').parentElement!.dataset.from;

beforeEach(() => {
  bridge.first.clear();
});

describe('how the preparing box arrives', () => {
  it('takes its full height at once when the folder opens on it', async () => {
    vaultVectorSource.write('/opens-on-it', { kind: 'builtin' });
    bridge.first.set('/opens-on-it', PREPARING);
    render(desk('/opens-on-it'));
    await act(async () => {});
    expect(entrance()).toBe('{"opacity":0}');
  });

  it('grows when it comes later', async () => {
    vaultVectorSource.write('/comes-later', { kind: 'builtin' });
    bridge.first.set('/comes-later', READY);
    render(desk('/comes-later'));
    await act(async () => {});
    expect(screen.queryByTestId('box')).toBeNull();
    act(() => bridge.emit!({ rootPath: '/comes-later', status: PREPARING }));
    expect(entrance()).toBe('{"opacity":0,"height":0}');
  });

  it('grows when the first status comes after the list stopped waiting', async () => {
    vi.useFakeTimers();
    vaultVectorSource.write('/comes-slowly', { kind: 'builtin' });
    bridge.first.set('/comes-slowly', new Promise(() => undefined));
    render(desk('/comes-slowly'));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    act(() => bridge.emit!({ rootPath: '/comes-slowly', status: PREPARING }));
    expect(entrance()).toBe('{"opacity":0,"height":0}');
    vi.useRealTimers();
  });

  it('judges each folder on its own first status', async () => {
    for (const root of ['/first', '/second']) vaultVectorSource.write(root, { kind: 'builtin' });
    bridge.first.set('/first', READY).set('/second', PREPARING);
    const view = render(desk('/first'));
    await act(async () => {});
    view.rerender(desk('/second'));
    await act(async () => {});
    expect(entrance()).toBe('{"opacity":0}');
  });
});
