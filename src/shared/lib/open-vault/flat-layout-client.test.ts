import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installInvoke as installInvokeCalls, resetTauriApiMock } from '../../../../tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import type { FlatLayoutRequest, FlatLayoutSource } from './flat-layout-client';
import { FLAT_VIEW } from './view-layout/map-wire';

const tokens: FlatLayoutRequest['tokens'] = {
  capSpacing: 36, domainClearance: 58, clusterGap: 56, hubClearance: 110, aspect: 1.6, elementPitch: 13, elementHole: 22,
  orphanPitch: 22, flowWeight: 0.6, anchorWeight: 0.12, anchorReach: 3, domainIterations: 400, capabilityIterations: 240,
  relaxRounds: 60, titleDropPx: 46, titleHalfPx: 84, projectChannelPx: 96, projectBlockAirPx: 56, projectHeldPx: 64,
};

const about: FlatLayoutRequest['about'] = { graph: { nodes: [], edges: [] }, places: new Map(), picture: {} };

/** A request for one picture; `picture` changes a token. */
const request = (picture: number): FlatLayoutRequest => ({ about, only: null, tokens: { ...tokens, capSpacing: 36 + picture }, frame: null, pins: null });

const SETTLED = 0;
const SEEDED = 1;

/** A reply placing nothing, answering request `number` with `outcome`. */
function replyBytes(number: number, outcome = SETTLED): ArrayBuffer {
  const bytes = new Uint8Array(1 + 4 + 1 + 4 + 1 + 1 + 4 * 8 + 4 + 4 + 4 + 4);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, FLAT_VIEW);
  view.setUint32(1, number, true);
  view.setUint8(5, outcome);
  return bytes.buffer;
}

const numberOf = (body: unknown) => new DataView((body as Uint8Array).buffer, (body as Uint8Array).byteOffset).getUint32(1, true);

interface Pending {
  number: number;
  answer: (outcome?: number) => void;
  refuse: (code: string) => void;
}

/** Holds every invoke until the test answers it. */
function holdInvokes(): Pending[] {
  const pending: Pending[] = [];
  installInvokeCalls(tauriApiMock, ({ args }) => new Promise((resolve, reject) => {
    const number = numberOf(args);
    pending.push({ number, answer: (outcome = SETTLED) => resolve(replyBytes(number, outcome)), refuse: reject });
  }));
  return pending;
}

// A fresh page each case: the client's numbering and kept replies live as long as its module.
let askRustForFlatLayout: FlatLayoutSource;
let failureCodeOf: (error: unknown) => string | null;

beforeEach(async () => {
  vi.resetModules();
  ({ askRustForFlatLayout } = await import('./flat-layout-client'));
  ({ failureCodeOf } = await import('@/shared/lib/failures/failure-code'));
});

afterEach(() => resetTauriApiMock(tauriApiMock));

describe('askRustForFlatLayout', () => {
  it('numbers what it sends from 1 for the page', async () => {
    const pending = holdInvokes();

    const first = askRustForFlatLayout(request(1));
    const second = askRustForFlatLayout(request(2));
    pending[1]!.answer();
    pending[0]!.answer();

    expect(pending.map((p) => p.number)).toEqual([1, 2]);
    expect((await second).requestNumber).toBe(2);
    expect(failureCodeOf(await first.catch((error: unknown) => error))).toBe('outdated');
  });

  it('shares the answer of the newest request in flight for the same picture and sends it once', async () => {
    const pending = holdInvokes();

    const map = askRustForFlatLayout(request(1));
    const morph = askRustForFlatLayout(request(1));
    pending[0]!.answer();

    expect(pending).toHaveLength(1);
    expect(await morph).toBe(await map);
  });

  it('asks again for a picture whose request a newer one outdated, instead of sharing its cancellation', async () => {
    const pending = holdInvokes();

    const outdated = askRustForFlatLayout(request(1));
    void askRustForFlatLayout(request(2));
    const again = askRustForFlatLayout(request(1));
    pending[0]!.refuse('cancelled');
    pending[2]!.answer();

    expect(pending.map((p) => p.number)).toEqual([1, 2, 3]);
    expect(failureCodeOf(await outdated.catch((error: unknown) => error))).toBe('outdated');
    expect((await again).requestNumber).toBe(3);
  });

  it('answers a repeat of one of the last four settled pictures without sending, and asks again for an older one', async () => {
    const pending = holdInvokes();
    const settle = async (picture: number) => {
      const reply = askRustForFlatLayout(request(picture));
      pending.at(-1)!.answer();
      return reply;
    };
    const firstReply = await settle(1);
    for (const picture of [2, 3, 4]) await settle(picture);

    expect(await askRustForFlatLayout(request(1))).toBe(firstReply);
    expect(pending).toHaveLength(4);

    await settle(5);
    void askRustForFlatLayout(request(2));
    expect(pending).toHaveLength(6);
  });

  it('tells apart what the folder says and which of its concepts are drawn', async () => {
    const pending = holdInvokes();
    const nodes = [{ id: 'project:p', label: 'P', kind: 'project' as const }];
    const named = { graph: { nodes, edges: [] }, places: new Map([['project:p', 0]]), picture: {} };
    for (const asked of [request(1), { ...request(1), about: { ...about, picture: {} } }, { ...request(1), about: named, only: ['project:p'] }, { ...request(1), about: named, only: null }]) {
      const reply = askRustForFlatLayout(asked);
      pending.at(-1)!.answer();
      await reply;
    }
    expect(pending).toHaveLength(4);
    await askRustForFlatLayout({ ...request(1), about: { ...named, graph: { nodes: [...nodes], edges: [] } }, only: ['project:p'] });
    expect(pending).toHaveLength(4);
  });

  it('keeps no seeded reply, so asking again lays the picture out again', async () => {
    const pending = holdInvokes();

    const seeded = askRustForFlatLayout(request(1));
    pending[0]!.answer(SEEDED);
    expect((await seeded).outcome).toBe('seeded');
    void askRustForFlatLayout(request(1));

    expect(pending).toHaveLength(2);
  });

  it('tells a request a newer one cancelled, outdated, from the newest one cancelled at the deadline', async () => {
    const pending = holdInvokes();

    const older = askRustForFlatLayout(request(1)).catch((error: unknown) => error);
    const newest = askRustForFlatLayout(request(2)).catch((error: unknown) => error);
    pending[0]!.refuse('cancelled');
    pending[1]!.refuse('cancelled');

    expect(failureCodeOf(await older)).toBe('outdated');
    expect(failureCodeOf(await newest)).toBe('cancelled');
  });

  it('rejects with the code Rust refused with and keeps nothing', async () => {
    const pending = holdInvokes();

    const refused = askRustForFlatLayout(request(1));
    pending[0]!.refuse('layout-failed');

    expect(failureCodeOf(await refused.catch((error: unknown) => error))).toBe('layout-failed');
    void askRustForFlatLayout(request(1));
    expect(pending).toHaveLength(2);
  });

  it('rejects a reply it cannot read, or one for another number, with layout-malformed', async () => {
    installInvokeCalls(tauriApiMock, ({ args }) => (numberOf(args) === 1 ? new Uint8Array([1, 2, 3]).buffer : replyBytes(numberOf(args) + 1)));

    const unreadable = await askRustForFlatLayout(request(1)).catch((error: unknown) => error);
    const misnumbered = await askRustForFlatLayout(request(2)).catch((error: unknown) => error);

    expect(failureCodeOf(unreadable)).toBe('layout-malformed');
    expect(failureCodeOf(misnumbered)).toBe('layout-malformed');
  });

  it('rejects with no-runtime outside the app', async () => {
    const refusal = await askRustForFlatLayout(request(1)).catch((error: unknown) => error);

    expect(failureCodeOf(refusal)).toBe('no-runtime');
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });
});
