import { act as rendered, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en/failures.json';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { invokeOf, type ActFake } from '@/tests/helpers/fake-operations';

import { offer, press, type Became, type Pressed, type Step } from './act';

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
    expect(asked(), '[R-PAGE-16] two presses of one offer are one call').toEqual(['offer', 'press']);
    running.resolve([done('Emma')]);
    const [first, second] = await Promise.all(both);
    expect(second).toBe(first);
    await press(made);
    expect(asked()).toEqual(['offer', 'press', 'press']);
  });
});

describe('what a press leaves open', () => {
  it('is unknown when the change was made and its reply was lost', async () => {
    const labelled: string[] = [];
    app({
      press: () => {
        labelled.push('Emma');
        throw new Error('the reply could not cross');
      },
    });
    expect(await press(await offered()), '[R-PAGE-19] a press whose answer was lost is unknown').toEqual({ kind: 'unknown' });
    expect(labelled).toEqual(['Emma']);
  });

  it('is unknown after a defect of the app, and a refusal says its code', async () => {
    const defect = { code: 'atlas-defect', class: 'defect', retry: { kind: 'never' } } as const;
    app({ press: () => ({ refused: defect }) });
    expect(await press(await offered())).toEqual({ kind: 'unknown' });
    app({ press: () => ({ refused: isFull }) });
    expect(await press(await offered())).toEqual({ kind: 'failed', failure: isFull });
  });

  it.each(['act-on-record', 'act-cut-off'] as const)('is unknown where an earlier Atlas had the press: %s', async (code) => {
    app({ press: () => ({ refused: { code, class: 'changed', retry: { kind: 'never' } } }) });
    expect(await press(await offered()), '[R-STATE-2] a press that may have run was told as a refusal').toEqual({ kind: 'unknown' });
  });

  it('is a refusal where only the offer was asked, as an offer changes nothing', async () => {
    native.invoke.mockRejectedValueOnce('command not found');
    expect(await offer('shelf_label', { book: 'Emma' })).toMatchObject({ kind: 'failed', failure: { code: 'bridge-broken' } });
  });
});

it('hears no step after the answer', async () => {
  let tellLate = (_: Step<'shelf_label'>) => {};
  app({ press: (tell) => ((tellLate = tell), [done('Emma')]) });
  const heard: Step<'shelf_label'>[] = [];
  await press(await offered(), (step) => heard.push(step));
  tellLate({ n: 0, became: null });
  expect(heard).toEqual([]);
});

function LabelButton() {
  const [ended, setEnded] = useState<Pressed<'shelf_label'>>();
  const sentence = useFailureSentence();
  return (
    <>
      <button onClick={() => void offered().then((made) => press(made)).then(setEnded)}>Label</button>
      {ended?.kind === 'failed' && <p>{sentence(ended.failure, 'No label was made.').sentence}</p>}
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
