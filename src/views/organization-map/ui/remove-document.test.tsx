import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

import { DocumentPanel } from './DocumentPanel';

vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: unknown }) => children }));

const UNIT = { slug: 'organization/units/claims', type: 'unit', title: 'Claims', x: 0, y: 0, home: null, notKnown: [], pastDue: false, degree: 0 } as unknown as OrganizationMapDocument;

it('removes a document only after a question that names what points at it; Escape answers no', async () => {
  const onRemove = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <DocumentPanel mapDocument={UNIT} document={null} connections={[]} relationLabel={(says) => says} takeFocus={false} onSelect={() => undefined} onClose={onClose}
        removal={{ namedBy: [{ slug: 'organization/roles/lead', title: 'Claims team lead' }], look: () => Promise.resolve({ text: 'as it stood' }), onRemove }} />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByTestId('organization-map-remove'));
  const question = screen.getByRole('alertdialog', { name: 'Remove “Claims”?' });
  expect(question.textContent).toContain('Claims team lead');
  expect(screen.getByTestId('organization-map-remove-cancel')).toHaveFocus();
  fireEvent.keyDown(screen.getByTestId('organization-map-remove-cancel'), { key: 'Escape' });
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(onRemove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('organization-map-remove'));
  fireEvent.click(screen.getByTestId('organization-map-remove-confirm-button'));
  await waitFor(() => expect(onRemove).toHaveBeenCalledTimes(1));
  await expect(onRemove.mock.calls[0][0]).resolves.toEqual({ text: 'as it stood' });
});

it('keeps the question open while the file is being removed, and asks again about what stands after a refusal', async () => {
  let refuse: (error: Error) => void = () => undefined;
  const texts = ['first', 'second'];
  const onRemove = vi.fn(() => new Promise<void>((_, reject) => { refuse = reject; }));
  render(
    <IntlProvider locale="en" messages={en}>
      <DocumentPanel mapDocument={UNIT} document={null} connections={[]} relationLabel={(says) => says} takeFocus={false} onSelect={() => undefined} onClose={() => undefined}
        removal={{ namedBy: [], look: () => Promise.resolve({ text: texts.shift()! }), onRemove }} />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByTestId('organization-map-remove'));
  fireEvent.click(screen.getByTestId('organization-map-remove-confirm-button'));
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  refuse(new Error('changed'));
  await waitFor(() => expect(screen.getByTestId('organization-map-remove-confirm-button')).toBeEnabled());
  fireEvent.click(screen.getByTestId('organization-map-remove-confirm-button'));
  const seen = (onRemove.mock.calls as unknown as [Promise<{ text: string }>][]).map(([text]) => text);
  expect(await Promise.all(seen)).toEqual([{ text: 'first' }, { text: 'second' }]);
});
