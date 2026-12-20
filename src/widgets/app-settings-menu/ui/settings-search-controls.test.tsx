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
  SettingsResetAllChanged,
  SettingsSearchField,
  SettingsSearchResults,
  orderedSettingsResults,
  useSettingsSearchCursor,
} from './settings-search-controls';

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
  it('clears the query on the first Escape and lets the second close the sheet', () => {
    const { field, onClose } = renderHarness();
    fireEvent.change(field, { target: { value: 'size' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field).toHaveValue('');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Changed only', () => {
  function wrap(node: ReactNode) {
    return render(<IntlProvider locale="en" messages={en}>{node}</IntlProvider>);
  }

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
