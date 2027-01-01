import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { newWorktreeWindow } from '@/shared/lib/work-status/new-worktree-window';

import en from '../../../../../../messages/en.json';
import { addedProjects } from '../../../model/work/added-projects';
import { NEW_TASK } from '../../../model/work/start-boxes';
import { workDesk } from '../desk';
import type { DeskFormProps } from './DeskForm';
import { NewWorktreeApart } from './NewWorktreeApart';

const BANK = '/code/bank';
vi.mock('@tanstack/react-router', async (original) => ({ ...(await original<object>()), useNavigate: () => vi.fn() }));
vi.mock('@/widgets/work-monitor', async (original) => ({ ...(await original<object>()), useWorkRepository: () => ({ root: BANK, isRootKnown: true, choose: vi.fn() }) }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-project-source', async (original) => ({ ...(await original<object>()), pickTauriSourceDirectory: async () => '/code/shop' }));
vi.mock('../../../model/work/task-projects', () => ({ useTaskProjects: () => ({ open: [], meant: BANK, nameOf: () => 'bank' }) }));
vi.mock('./use-asking-tasks', () => ({ useAskingTasks: () => new Set() }));
vi.mock('./DeskForm', () => ({
  DeskForm: ({ repository, projects, onChooseFolder }: DeskFormProps) => <button type="button" data-testid="form" onClick={onChooseFolder}>{`${repository} ${projects === null ? 'alone' : 'of several'} ${onChooseFolder ? 'may change' : 'fixed'}`}</button>,
}));

const box = () => workDesk.read().boxes[NEW_TASK];

afterEach(() => {
  act(() => newWorktreeWindow.close());
  cleanup();
});

it('makes the branch that Git asks for in the repository Git shows, not in the one Work stands on, and leaves neither behind', () => {
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><NewWorktreeApart onExited={vi.fn()} /></IntlProvider>);
  act(() => newWorktreeWindow.openWith({ folder: '/code/shop/docs', top: '/code/shop', branch: 'feat/x', startsFrom: 'main' }));
  expect(screen.getByTestId('form').textContent).toBe('/code/shop/docs alone fixed');
  expect(box()).toMatchObject({ branch: 'feat/x', startsFrom: { kind: 'branch', reference: 'refs/heads/main' } });
  cleanup();
  expect(box(), 'closed unused').toMatchObject({ branch: null, startsFrom: null });

  act(() => newWorktreeWindow.open());
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><NewWorktreeApart onExited={vi.fn()} /></IntlProvider>);
  expect(screen.getByTestId('form').textContent).toBe(`${BANK} of several may change`);
});

it('keeps another folder that was chosen in the box and in the list, so a quit loses neither', async () => {
  workDesk.editBox(NEW_TASK, { text: 'fix login', model: 'opus' });
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><NewWorktreeApart onExited={vi.fn()} /></IntlProvider>);
  act(() => newWorktreeWindow.open());
  fireEvent.click(screen.getByTestId('form'));
  await waitFor(() => expect(box()).toMatchObject({ text: 'fix login', project: '/code/shop', model: null }));
  expect(addedProjects.read()).toEqual(['/code/shop']);
  act(() => addedProjects.remove('/code/shop'));
});
