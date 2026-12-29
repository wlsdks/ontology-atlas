import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../../messages/en.json';
import { nextOpening, type Opening } from '../../lib/scene/openings';
import { OpeningSection } from './OpeningSection';
import { fetchScene } from './scenes';

vi.mock('./scenes', () => ({ fetchScene: vi.fn() }));

const root = document.documentElement;
const destroyed: Opening[] = [];
const heard: string[] = [];

beforeEach(() => {
  root.dataset.opening = 'compass';
  Element.prototype.scrollIntoView = () => {};
  vi.mocked(fetchScene).mockImplementation(async (opening, { text }) => (stage) => {
    stage.append(opening);
    heard.push(text('left'));
    return { total: 1000, draw: () => {}, destroy: () => void destroyed.push(opening) };
  });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => {
  // First, or a page still mounted reads the opening once more and asks for another scene.
  cleanup();
  delete root.dataset.opening;
  destroyed.length = 0;
  heard.length = 0;
  vi.mocked(fetchScene).mockReset();
  vi.unstubAllGlobals();
});

const open = () =>
  act(async () => {
    render(
      <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
        <OpeningSection>
          <a href="#file">The file</a>
        </OpeningSection>
      </IntlProvider>,
    );
  });

describe('OpeningSection', () => {
  it('fetches only the opening the page chose, and frees it for the next one', async () => {
    await open();
    expect(vi.mocked(fetchScene).mock.calls.map(([opening]) => opening)).toEqual(['compass']);
    expect(heard).toEqual([enMessages.download.openings.compass.left]);
    expect(screen.getByTestId('download-stage')).toHaveTextContent('compass');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Another scene' })));
    expect(destroyed).toEqual(['compass']);
    expect(screen.getByTestId('download-stage').textContent).toBe('map');
  });

  it('never stages a scene that arrives after the visitor went on', async () => {
    let arrive = () => {};
    vi.mocked(fetchScene).mockImplementationOnce(
      () => new Promise((resolve) => (arrive = () => resolve((stage) => (stage.append('late'), { total: 1, draw: () => {} })))),
    );
    await open();
    await act(async () => void nextOpening('compass'));
    await act(async () => arrive());
    expect(screen.getByTestId('download-stage').textContent).toBe('map');
  });

  it('fetches no scene for the opening made of the app\'s own pictures, and offers only another', async () => {
    root.dataset.opening = 'window';
    await open();
    expect(fetchScene).not.toHaveBeenCalled();
    expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Another scene' })]);
    await act(async () => fireEvent.click(screen.getByRole('button')));
    expect(screen.getByTestId('download-stage').textContent).toBe('compass');
    await act(async () => void nextOpening('word'));
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
  });

  it('stops and goes on with one button', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    // Not on the screen, so it waits; the press is remembered as a wish to play.
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('keeps the file and the way to another scene when this one cannot be fetched', async () => {
    vi.mocked(fetchScene).mockRejectedValueOnce(new Error('offline'));
    await open();
    expect(screen.getByRole('link', { name: 'The file' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Another scene' })]);
    await act(async () => fireEvent.click(screen.getByRole('button')));
    expect(screen.getByTestId('download-stage').textContent).toBe('map');
    expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled();
  });

  it('clears what a scene that breaks on the stage left there', async () => {
    vi.mocked(fetchScene).mockResolvedValueOnce((stage) => {
      stage.append('half');
      throw new Error('no such canvas call');
    });
    await open();
    expect(screen.getByTestId('download-stage')).toBeEmptyDOMElement();
    expect(screen.getByRole('button', { name: 'Another scene' })).toBeInTheDocument();
  });

  it('answers no press while the next scene is on its way, and ignores one that fails after it was left', async () => {
    await open();
    let fail = () => {};
    vi.mocked(fetchScene).mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(new Error('late')))));
    const another = screen.getByRole('button', { name: 'Another scene' });
    await act(async () => fireEvent.click(another));
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
    await act(async () => fireEvent.click(another));
    await act(async () => fail());
    expect(screen.getByTestId('download-stage').textContent).toBe('receipt');
    expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled();
  });
});
