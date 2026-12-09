import { useState, type ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import {
  groupSettingsResults,
  searchSettings,
  type SettingsSearchItem,
} from '../model/settings-search';
import {
  SettingsChangedOnlyToggle,
  SettingsResetAllChanged,
  SettingsSearchField,
  SettingsSearchResults,
  orderedSettingsResults,
  useSettingsSearchCursor,
} from './settings-search-controls';
import { SettingsChangedList } from './settings-changed-list';

const items: SettingsSearchItem[] = [
  { id: 'text-size', section: 'screen', label: 'Text size', keywords: 'zoom', sectionLabel: 'Screen · language', scopeLabel: 'This computer' },
  { id: 'door-models', section: 'agents', label: 'Models · API keys', keywords: 'key', sectionLabel: 'Agents', scopeLabel: 'This computer', opensLabel: 'Agents' },
  { id: 'version', section: 'about', label: 'Running build', keywords: 'version', sectionLabel: 'About', scopeLabel: 'App' },
];

function Harness({ onOpen, onClose }: { onOpen: (item: SettingsSearchItem) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const groups = groupSettingsResults(searchSettings(items, query));
  const ordered = orderedSettingsResults(groups);
  const cursor = useSettingsSearchCursor(ordered);
  return (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <SettingsSearchField
        value={query}
        onValueChange={setQuery}
        listId="settings-results"
        activeId={cursor.active?.id ?? null}
        expanded={query.trim() !== ''}
        onMove={cursor.move}
        onOpen={() => {
          if (cursor.active) onOpen(cursor.active);
        }}
      />
      {query.trim() !== '' ? (
        <SettingsSearchResults
          query={query}
          groups={groups}
          listId="settings-results"
          activeId={cursor.active?.id ?? null}
          onOpen={onOpen}
          onPoint={cursor.point}
        />
      ) : null}
    </div>
  );
}

function renderHarness() {
  const onOpen = vi.fn();
  const onClose = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <Harness onOpen={onOpen} onClose={onClose} />
    </IntlProvider>,
  );
  return { onOpen, onClose, field: screen.getByTestId('app-settings-search') };
}

describe('SettingsSearch', () => {
  it('shows each result with its pane and scope, and marks a link with where it opens', () => {
    const { field } = renderHarness();
    fireEvent.change(field, { target: { value: 'e' } });
    const results = screen.getByTestId('app-settings-search-results');
    expect(results).toHaveTextContent('Screen · language · This computer');
    expect(results).toHaveTextContent('About · App');
    const door = results.querySelector('[data-setting-result="door-models"]');
    expect(door).toHaveTextContent('Opens Agents');
    expect(results.querySelector('[data-setting-result="version"]')).not.toHaveTextContent('Opens');
  });

  it('gives a door result its destination, not the scope of the pane it sits in', () => {
    const { field } = renderHarness();
    fireEvent.change(field, { target: { value: 'models' } });
    const door = screen.getByTestId('app-settings-search-results').querySelector('[data-setting-result="door-models"]');
    expect(door).toHaveTextContent('Opens Agents');
    expect(door).not.toHaveTextContent('This computer');
  });

  it('moves with the arrows, wraps, and opens the active result with Enter', () => {
    const { field, onOpen } = renderHarness();
    fireEvent.change(field, { target: { value: 'e' } });
    expect(field).toHaveAttribute('aria-activedescendant', 'settings-results-text-size');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field).toHaveAttribute('aria-activedescendant', 'settings-results-door-models');
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(field).toHaveAttribute('aria-activedescendant', 'settings-results-version');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'version' }));
  });

  it('opens a result on click', () => {
    const { field, onOpen } = renderHarness();
    fireEvent.change(field, { target: { value: 'api' } });
    fireEvent.click(screen.getByText('Models · API keys'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'door-models' }));
  });

  it('clears the query on the first Escape and lets the second close the sheet', () => {
    const { field, onClose } = renderHarness();
    fireEvent.change(field, { target: { value: 'size' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field).toHaveValue('');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says plainly when nothing matches', () => {
    const { field, onOpen } = renderHarness();
    fireEvent.change(field, { target: { value: 'zzz' } });
    expect(screen.getByTestId('app-settings-search-empty')).toHaveTextContent('No setting matches “zzz”.');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe('Changed only', () => {
  function wrap(node: ReactNode) {
    return render(<IntlProvider locale="en" messages={en}>{node}</IntlProvider>);
  }

  it('the toggle states its pressed state and the changed count', () => {
    const onToggle = vi.fn();
    const { rerender } = wrap(<SettingsChangedOnlyToggle on={false} count={2} onToggle={onToggle} />);
    const toggle = screen.getByTestId('app-settings-changed-only');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveTextContent('Changed2');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(
      <IntlProvider locale="en" messages={en}>
        <SettingsChangedOnlyToggle on count={2} onToggle={onToggle} />
      </IntlProvider>,
    );
    expect(screen.getByTestId('app-settings-changed-only')).toHaveAttribute('aria-pressed', 'true');
  });

  it('says every setting is at its default when nothing is changed, and names the query otherwise', () => {
    const props = { items: [], listId: 'changed', onOpen: vi.fn(), onResetAll: vi.fn(), onRowReset: vi.fn() };
    const { rerender } = wrap(<SettingsChangedList query="" {...props} />);
    expect(screen.getByTestId('app-settings-changed-empty')).toHaveTextContent('Every setting is at its default.');
    rerender(
      <IntlProvider locale="en" messages={en}>
        <SettingsChangedList query="zoom" {...props} />
      </IntlProvider>,
    );
    expect(screen.getByTestId('app-settings-changed-empty')).toHaveTextContent('No changed setting matches “zoom”.');
  });

  it('reads each changed setting as default → now, and resets one row alone', () => {
    window.localStorage.setItem('atlas.appearance.text-size', 'larger');
    window.localStorage.setItem('atlas.appearance.map-zoom-speed', '1.5');
    const onRowReset = vi.fn();
    const changed: SettingsSearchItem[] = [
      { id: 'type-size', section: 'screen', label: 'Text size', keywords: '', sectionLabel: 'General', scopeLabel: 'This computer' },
      { id: 'zoom-speed', section: 'map', label: 'Zoom speed', keywords: '', sectionLabel: 'Map', scopeLabel: 'This computer' },
    ];
    wrap(<SettingsChangedList items={changed} query="" listId="changed" onOpen={vi.fn()} onResetAll={vi.fn()} onRowReset={onRowReset} />);
    expect(screen.getByRole('heading', { name: 'Changed 2' })).toBeInTheDocument();
    expect(screen.getByTestId('app-settings-changed-value-type-size')).toHaveTextContent('Default→Larger');
    expect(screen.getByTestId('app-settings-changed-value-type-size')).toHaveAccessibleName('Was Default, now Larger');
    expect(screen.getByTestId('app-settings-changed-value-zoom-speed')).toHaveTextContent('1×→1.5×');
    fireEvent.click(screen.getByTestId('app-settings-changed-reset-zoom-speed'));
    expect(window.localStorage.getItem('atlas.appearance.map-zoom-speed')).toBe('1');
    expect(window.localStorage.getItem('atlas.appearance.text-size')).toBe('larger');
    expect(onRowReset).toHaveBeenCalledWith('zoom-speed');
    window.localStorage.clear();
  });

  it('folds a reset row away where it stood while the other rows stay listed', () => {
    window.localStorage.setItem('atlas.appearance.map-zoom-speed', '1.5');
    const size: SettingsSearchItem = { id: 'type-size', section: 'screen', label: 'Text size', keywords: '', sectionLabel: 'General', scopeLabel: 'This computer' };
    const zoom: SettingsSearchItem = { id: 'zoom-speed', section: 'map', label: 'Zoom speed', keywords: '', sectionLabel: 'Map', scopeLabel: 'This computer' };
    const props = { query: '', listId: 'changed', onOpen: vi.fn(), onResetAll: vi.fn(), onRowReset: vi.fn() };
    const { rerender } = wrap(<SettingsChangedList items={[zoom, size]} {...props} />);
    fireEvent.click(screen.getByTestId('app-settings-changed-reset-zoom-speed'));
    rerender(
      <IntlProvider locale="en" messages={en}>
        <SettingsChangedList items={[size]} {...props} />
      </IntlProvider>,
    );
    const rows = screen.getByTestId('app-settings-changed-list').querySelectorAll('li');
    expect(rows[0]).toHaveAttribute('data-leaving');
    expect(rows[0]).toHaveClass('motion-row-collapse-out');
    act(() => {
      rows[0]!.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }));
    });
    expect(screen.getByTestId('app-settings-changed-list').querySelectorAll('li')).toHaveLength(1);
    window.localStorage.clear();
  });

  it('keeps the list drawn as it was while its last reset row leaves, and only then says nothing is changed', () => {
    window.localStorage.setItem('atlas.appearance.map-zoom-speed', '1.5');
    const zoom: SettingsSearchItem = { id: 'zoom-speed', section: 'map', label: 'Zoom speed', keywords: '', sectionLabel: 'Map', scopeLabel: 'This computer' };
    const props = { query: '', listId: 'changed', onOpen: vi.fn(), onResetAll: vi.fn(), onRowReset: vi.fn() };
    const { rerender } = wrap(<SettingsChangedList items={[zoom]} {...props} />);
    fireEvent.click(screen.getByTestId('app-settings-changed-reset-zoom-speed'));
    rerender(
      <IntlProvider locale="en" messages={en}>
        <SettingsChangedList items={[]} {...props} />
      </IntlProvider>,
    );
    expect(document.querySelector('[data-leaving]')).toHaveTextContent('1×→1.5×');
    const list = screen.getByTestId('app-settings-changed-list');
    expect(list).toHaveAttribute('inert');
    expect(screen.queryByTestId('app-settings-changed-empty')).toBeNull();
    // React listens for the prefixed name in jsdom, which has no AnimationEvent.
    act(() => {
      list.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true }));
    });
    expect(screen.getByTestId('app-settings-changed-empty')).toHaveTextContent('Every setting is at its default.');
    window.localStorage.clear();
  });

  it('reset all says what it keeps and resets only on the second press', () => {
    vi.useFakeTimers();
    const onReset = vi.fn();
    wrap(<SettingsResetAllChanged onReset={onReset} />);
    expect(screen.getByTestId('app-settings-reset-all')).toHaveTextContent(
      'your ontology folder, keys and approvals stay as they are',
    );
    const action = screen.getByTestId('app-settings-reset-all-action');
    fireEvent.click(action);
    expect(onReset).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.click(action);
    expect(onReset).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
