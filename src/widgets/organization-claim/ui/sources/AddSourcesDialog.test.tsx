import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import { endingLosesWords, hasUnsavedText } from '@/shared/lib/navigation/unsaved-text';

import en from '../../../../../messages/en.json';
import { AddSourcesDialog } from './AddSourcesDialog';

const SOURCES = { addFiles: () => undefined, addFeedback: 'idle', busy: false, over: false } as const;

const show = (folder: string) => render(
  <IntlProvider locale="en" messages={en}>
    <AddSourcesDialog folder={folder} open onClose={() => undefined} sources={SOURCES} canAdd onSaveNote={async () => true} onOpenSources={null} />
  </IntlProvider>,
);
const note = () => screen.getByTestId('organization-note-text') as HTMLTextAreaElement;

it('keeps a half-written note of its folder for the return, so a move asks nothing and only the end of the app does', () => {
  const first = show('/work/customer');
  fireEvent.change(note(), { target: { value: 'Refunds above 500' } });
  expect(hasUnsavedText()).toBe(false);
  expect(endingLosesWords()).toBe(true);
  first.unmount();
  const other = show('/work/other');
  expect(note().value).toBe('');
  other.unmount();
  show('/work/customer');
  expect(note().value).toBe('Refunds above 500');
});
