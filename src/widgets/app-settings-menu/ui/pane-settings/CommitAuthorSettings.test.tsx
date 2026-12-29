import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import { useCommitName } from '@/features/commit-author';

import messages from '../../../../../messages/en.json';
import { CommitAuthorSettings } from './CommitAuthorSettings';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => tauri);

const identity = { name: 'Kim', email: 'kim@home.example', source: 'person', sourceName: '~/.gitconfig', draw: false, setTwice: false, mayBeUnsigned: false, settingsElsewhere: null };

function BarName() {
  return <p data-testid="bar">{useCommitName('/orders', null).identity?.name}</p>;
}

beforeEach(() => {
  tauri.invoke.mockReset().mockImplementation(async (command: string, input: { name?: string; email?: string }) => {
    if (command === 'git_identity') return identity;
    if (command === 'git_identity_set') return { state: 'set', undo: 1, identity: { ...identity, ...input, source: 'repository' } };
    return null;
  });
});

it('changes the author for this folder, and every other place that names it follows', async () => {
  render(<IntlProvider locale="en" messages={messages}><CommitAuthorSettings vaultPath="/orders" /><BarName /></IntlProvider>);
  await screen.findByText('Kim kim@home.example');
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  fireEvent.change(screen.getByTestId('git-name-email'), { target: { value: 'kim@work.example' } });
  fireEvent.change(screen.getByTestId('git-name-name'), { target: { value: 'Kim at work' } });
  fireEvent.click(screen.getByTestId('git-name-set'));
  await screen.findByText('Kim at work kim@work.example');
  expect(screen.getByTestId('bar').textContent).toBe('Kim at work');
  expect(screen.getByTestId('git-name-undo')).toBeTruthy();
});
