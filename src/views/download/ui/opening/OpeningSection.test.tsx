import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../../messages/en.json';
import type { Opening } from '../../lib/scene/openings';
import { OpeningStage, type StageOpening } from './OpeningStage';

const root = document.documentElement;
const destroyed: Opening[] = [];
const stageOpening = vi.fn<StageOpening>(async (opening, stage) => {
  stage.append(opening);
  return { total: 1000, draw: () => {}, destroy: () => void destroyed.push(opening) };
});

beforeEach(() => {
  root.dataset.opening = 'compass';
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } });
});
afterEach(() => {
  delete root.dataset.opening;
  destroyed.length = 0;
  stageOpening.mockClear();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'fonts');
});

const open = (stage: StageOpening = stageOpening) =>
  act(async () => {
    render(
      <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
        <OpeningStage stageOpening={stage} text={createRef()} />
      </IntlProvider>,
    );
  });

describe('OpeningStage', () => {
  it('fetches only the opening the page chose, and frees it for the next one', async () => {
    await open();
    expect(stageOpening.mock.calls.map(([opening]) => opening)).toEqual(['compass']);
    expect(screen.getByTestId('download-stage')).toHaveTextContent('compass');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Another scene' })));
    expect(destroyed).toEqual(['compass']);
    expect(screen.getByTestId('download-stage').textContent).toBe('map');
  });

  it('stops and goes on with one button', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('shows no control for a scene that could not be fetched', async () => {
    await open(() => Promise.reject(new Error('offline')));
    expect(screen.queryByRole('button')).toBeNull();
  });
});
