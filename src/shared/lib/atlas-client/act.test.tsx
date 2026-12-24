import { act as rendered, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en/failures.json';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { invokeOf, type ActFake } from '@/tests/helpers/fake-operations';

import { act, offer, press, type Became, type Step } from './act';

declare module './call' {
  interface Acts {
    /** An act of these tests alone. */
    shelf_label: { kind: 'act'; input: { book: string }; shown: string[]; did: string; code: 'shelf-full' };
  }
}

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke,
  Channel: class {
    onmessage: (step: unknown) => void;
    constructor(onmessage: (step: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => null }));

type Ended = Became<'shelf_label'>;
const done = (did: string): Ended => ({ kind: 'done', did });
const isFull = { code: 'shelf-full', class: 'changed', retry: { kind: 'never' } } as const;
const app = (fake: Partial<ActFake<'shelf_label'>>) =>
  native.invoke.mockImplementation(invokeOf({ shelf_label: { offer: ({ book }) => ({ shown: [book] }), press: () => [done('Emma')], ...fake } }));
const asked = () => native.invoke.mock.calls.map(([, sent]) => (sent as { ask: string }).ask);

beforeEach(() => {
  native.invoke.mockReset();
});

async function offered() {
  const answer = await offer('shelf_label', { book: 'Emma' });
  if (answer.kind === 'failed') throw new Error('the offer was refused');
  return answer.value;
}

describe('an act asked in two calls', () => {
  it('shows what it would change, then tells each step and how every target ended', async () => {
    const steps: Step<'shelf_label'>[] = [{ n: 0, became: null }, { n: 0, became: done('Emma') }];
    app({ press: (tell) => (steps.forEach(tell), [done('Emma')]) });
    const made = await offered();
    expect(made).toMatchObject({ act: 'shelf_label', shown: ['Emma'] });
    const heard: Step<'shelf_label'>[] = [];
    expect(await press(made, (step) => heard.push(step))).toEqual({ kind: 'ok', value: [done('Emma')] });
    expect(heard).toEqual(steps);
  });

  it('sends one call for one offer pressed twice, and another once it has ended', async () => {
    const running = Promise.withResolvers<Ended[]>();
    app({ press: () => running.promise });
    const made = await offered();
    const both = [press(made), press(made)];
    expect(asked()).toEqual(['offer', 'press']);
    running.resolve([done('Emma')]);
    const [first, second] = await Promise.all(both);
    expect(second).toBe(first);
    await press(made);
    expect(asked()).toEqual(['offer', 'press', 'press']);
  });
});

describe('an act asked at once', () => {
  it('waits for the one before it, and is offered when its turn comes', async () => {
    const first = Promise.withResolvers<Ended[]>();
    const endings = [first.promise, Promise.resolve([done('second')])];
    app({ press: () => endings.shift()! });
    const both = [act('shelf_label', { book: 'one' }), act('shelf_label', { book: 'two' })];
    await vi.waitFor(() => expect(asked()).toEqual(['offer', 'press']));
    first.resolve([done('first')]);
    expect(await Promise.all(both)).toEqual([done('first'), done('second')]);
    expect(asked()).toEqual(['offer', 'press', 'offer', 'press']);
  });

  it('goes on to the next after one that was refused or never reached the app', async () => {
    app({ offer: ({ book }) => (book === 'Emma' ? { refused: isFull } : { shown: [book] }) });
    native.invoke.mockRejectedValueOnce('command not found');
    const ended = await Promise.all(['any', 'Emma', 'Middlemarch'].map((book) => act('shelf_label', { book })));
    expect(ended).toEqual([
      { kind: 'not-done', failure: expect.objectContaining({ code: 'bridge-broken' }) },
      { kind: 'not-done', failure: isFull },
      done('Emma'),
    ]);
  });
});

function LabelButton() {
  const [ended, setEnded] = useState<Ended>();
  const sentence = useFailureSentence();
  return (
    <>
      <button onClick={() => void act('shelf_label', { book: 'Emma' }).then(setEnded)}>Label</button>
      {ended?.kind === 'not-done' && <p>{sentence(ended.failure, 'No label was made.').sentence}</p>}
    </>
  );
}

it.each(['app-closing', 'act-busy', 'cannot-record', 'offer-expired'] as const)('a screen says %s in its sentence', async (code) => {
  const refused = { code, class: 'outside', retry: { kind: 'ask' } } as const;
  app({ press: () => ({ refused }) });
  render(
    <IntlProvider locale="en" messages={{ failures: messages }}>
      <LabelButton />
    </IntlProvider>,
  );
  await rendered(async () => screen.getByRole('button').click());
  expect(await screen.findByText(messages[code])).toBeTruthy();
});
