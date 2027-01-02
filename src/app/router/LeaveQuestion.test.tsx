/**
 * Leaving unsaved text: every move asks in the app's own dialog, the one a link from outside Atlas
 * makes included, and nothing on screen changes until the person answers.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emit } from '@tauri-apps/api/event';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createBrowserHistory, createRootRoute, createRoute, createRouter, Outlet, redirect, RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';
import { mcpTarget } from '../routes/-redirects/retired-address-targets';
import { draftStorageKey } from '@/entities/docs-vault';
import { ConnectorsPanel, useVaultConnectors } from '@/features/mcp-connectors';
import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { growthReplayWaits, requestGrowthReplay } from '@/shared/lib/map-canvas/growth-replay-request';
import { holdWords, pictureOf } from '@/shared/lib/navigation/kept-words';
import { followRunning, holdGoingOn, holdRunning, type GoingOn } from '@/shared/lib/navigation/running-things';
import { useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { Dialog, ToastProvider } from '@/shared/ui';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { agentsAfterQuitPreference } from '@/shared/lib/preferences/agents-after-quit-preference';
import { ProjectEditorPage } from '@/views/project-editor';

import { InstallLinkArrivals } from './InstallLinkArrivals';
import { LeaveQuestion } from './LeaveQuestion';

const project = vi.hoisted(() => ({
  update: vi.fn(async () => 'title: Shop'),
  // One list for every render: a new one each time would load the project again without end.
  list: [{ slug: 'shop', name: 'Shop', tags: [], stack: [], links: [], dependencies: [] }],
}));
vi.mock('@/features/project-data-source', () => ({
  ProjectNoFolderError: class extends Error {},
  useProjects: () => ({ projects: project.list, loaded: true }),
  useProjectMutations: () => ({ updateProject: project.update, canCreate: true, canEdit: true }),
}));
vi.mock('@/features/docs-vault-local', () => ({ OpenVaultCta: () => null }));
vi.mock('@/features/project-edit', async () => {
  const { useState: useLocal } = await import('react');
  return {
    ProjectForm: ({ onDirtyChange, onSubmit }: { onDirtyChange: (dirty: boolean) => void; onSubmit: (input: object, options: object) => Promise<void> }) => {
      const [text, setText] = useLocal('');
      return (
        <>
          <input aria-label="Project name" value={text} onChange={(event) => { setText(event.target.value); onDirtyChange(true); }} />
          <button type="button" onClick={() => void onSubmit({ slug: 'shop', name: text }, { behavior: 'return' })}>Save and return</button>
        </>
      );
    },
  };
});

const payloadOf = (name: string) => btoa(JSON.stringify({ name, command: '/opt/homebrew/bin/npx', args: ['-y', name] }));
const emptyFolder = {
  getDirectoryHandle: async () => {
    throw new DOMException('not found', 'NotFoundError');
  },
} as unknown as FileSystemDirectoryHandle;

let waiting: string | null;
/** What the page told Rust about quitting, in order. */
let told: unknown[];
async function pressLink(name: string) {
  waiting = `/mcp/?tab=connectors&install=${payloadOf(name)}`;
  await act(() => emit('install-link-waiting'));
}

function Agents() {
  const store = useVaultConnectors(emptyFolder);
  return <ConnectorsPanel handle={emptyFolder} store={store} openFolderAction={null} />;
}

function NoteDialog() {
  const [open, setOpen] = useState(true);
  const [text, setText] = useState('');
  useUnsavedText(text !== '');
  return (
    <Dialog open={open} onClose={() => setOpen(false)} aria-label="Note" testId="note-dialog">
      <input aria-label="Note text" value={text} onChange={(event) => setText(event.target.value)} />
    </Dialog>
  );
}

async function openApp(address: string) {
  window.history.replaceState(null, '', address);
  const root = createRootRoute();
  const language = createRoute({
    getParentRoute: () => root,
    path: '$locale',
    component: () => (
      <IntlProvider locale="en" messages={en}>
        <ToastProvider notificationsLabel="Notifications">
          <InstallLinkArrivals />
          <LeaveQuestion />
          <Outlet />
        </ToastProvider>
      </IntlProvider>
    ),
  });
  const under = { getParentRoute: () => language };
  const router = createRouter({
    routeTree: root.addChildren([
      language.addChildren([
        createRoute({ ...under, path: 'projects', component: () => <p>All projects</p> }),
        createRoute({ ...under, path: 'project/fallback', component: () => <ProjectEditorPage mode="edit" slug="shop" /> }),
        createRoute({ ...under, path: 'organization', component: NoteDialog }),
        createRoute({ ...under, path: 'agents', component: Agents }),
        createRoute({
          ...under,
          path: 'mcp',
          beforeLoad: ({ search }) => {
            throw redirect({ ...mcpTarget(search), params: { locale: 'en' }, replace: true } as never);
          },
        }),
      ]),
    ]),
    history: createBrowserHistory(),
    parseSearch,
    stringifySearch,
    trailingSlash: 'always',
  });
  await act(async () => void render(<FixedLocalVault vault={{ manifest: null, fileHandles: new Map() }}><RouterProvider router={router} /></FixedLocalVault>));
  return router;
}

const EDITOR = '/en/project/fallback/?slug=shop&mode=edit';
const typeName = async () => {
  fireEvent.input(await screen.findByLabelText('Project name'), { target: { value: 'My shop' } });
};
const question = () => screen.findByTestId('leave-question');
const answer = (key: 'keepEditing' | 'discardAndLeave') =>
  fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion[key] }));

beforeEach(() => {
  waiting = null;
  told = [];
  project.update.mockClear();
  (globalThis as { isTauri?: boolean }).isTauri = true;
  mockIPC(
    (command, payload) => {
      if (command.startsWith('quit_')) told.push(Object.values(payload as object)[0]);
      if (command !== 'take_install_link') return null;
      const address = waiting;
      waiting = null;
      return address;
    },
    { shouldMockEvents: true },
  );
});

afterEach(() => {
  cleanup();
  clearMocks();
  delete (globalThis as { isTauri?: boolean }).isTauri;
});

describe('leaving a project with unsaved edits', () => {
  it('asks when a link from outside arrives, keeps the edits on Keep editing, and opens the link on Discard', async () => {
    const router = await openApp(EDITOR);
    await typeName();

    await pressLink('notion');
    expect(await question()).toHaveTextContent(en.leaveQuestion.body);
    expect(screen.getByRole('button', { name: en.leaveQuestion.keepEditing })).toHaveFocus();
    expect(screen.queryByTestId('connectors-custom-name')).toBeNull();
    answer('keepEditing');
    await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());
    expect(screen.getByLabelText('Project name')).toHaveValue('My shop');
    expect(router.state.location.pathname).toBe('/en/project/fallback/');

    await pressLink('notion');
    await question();
    answer('discardAndLeave');
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('notion'));
    expect(router.state.location.pathname).toBe('/en/agents/');
    expect(screen.queryByLabelText('Project name')).toBeNull();
  });

  it('opens the newest link when a second one arrives before the answer', async () => {
    await openApp(EDITOR);
    await typeName();
    await pressLink('notion');
    await question();
    await pressLink('linear');
    answer('discardAndLeave');
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('linear'));
  });

  it('asks before a press on a link of the page and before Back', async () => {
    const router = await openApp('/en/projects/');
    await act(() => router.navigate({ to: EDITOR } as never));
    await typeName();

    fireEvent.click(screen.getByTestId('project-editor-back-link'));
    await question();
    requestGrowthReplay('shop');
    answer('keepEditing');
    await waitFor(() => expect(screen.getByLabelText('Project name'), 'the next key goes on writing').toHaveFocus());
    expect(growthReplayWaits('shop'), 'staying gives up the replay the move was for').toBe(false);
    await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());

    act(() => window.history.back());
    await question();
    expect(screen.getByLabelText('Project name')).toHaveValue('My shop');
    answer('discardAndLeave');
    expect(await screen.findByText('All projects')).toBeInTheDocument();
  });

  it("opens the project's page in this window from View detail page, after the question", async () => {
    const router = await openApp(EDITOR);
    await typeName();
    fireEvent.click(screen.getByRole('link', { name: en.projectPages.editor.openPublicLabel }));
    await question();
    answer('discardAndLeave');
    await waitFor(() => expect(router.state.location.search).toEqual({ slug: 'shop' }));
  });

  it('does not ask without edits, or after they are saved', async () => {
    const router = await openApp(EDITOR);
    await screen.findByLabelText('Project name');
    fireEvent.click(screen.getByTestId('project-editor-back-link'));
    expect(await screen.findByText('All projects')).toBeInTheDocument();

    await act(() => router.navigate({ to: EDITOR } as never));
    await typeName();
    fireEvent.click(screen.getByRole('button', { name: 'Save and return' }));
    expect(await screen.findByText('All projects')).toBeInTheDocument();
    expect(project.update).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('leave-question')).toBeNull();
  });
});

describe('a dialog that holds typed text', () => {
  it('stays open behind the question, and Escape answers only the question', async () => {
    await openApp('/en/organization/');
    fireEvent.change(await screen.findByLabelText('Note text'), { target: { value: 'Said on Monday' } });

    await pressLink('notion');
    await question();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());
    expect(screen.getByLabelText('Note text')).toHaveValue('Said on Monday');

    await pressLink('notion');
    await question();
    answer('discardAndLeave');
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('notion'));
    await waitFor(() => expect(screen.queryByTestId('note-dialog')).toBeNull());
  });

  it('asks before a second link replaces what was typed into the connector form', async () => {
    await openApp('/en/organization/');
    await pressLink('notion');
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('notion'));
    fireEvent.change(screen.getByTestId('connectors-custom-name'), { target: { value: 'my notes' } });

    await pressLink('linear');
    await question();
    expect(screen.getByTestId('connectors-custom-name')).toHaveValue('my notes');
    answer('discardAndLeave');
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('linear'));
  });
});

describe('quitting while words are held', () => {
  const askToQuit = () => act(() => emit('quit-asked'));

  it('tells Rust when words start and stop being held, and nothing before', async () => {
    await openApp('/en/projects/');
    expect(told).toEqual([]);
    act(() => holdWords('place', true));
    act(() => holdWords('another place', true));
    await waitFor(() => expect(told).toEqual([true]));
    act(() => holdWords('place', false));
    act(() => holdWords('another place', false));
    await waitFor(() => expect(told).toEqual([true, false]));
  });

  it('offers to quit once the agents are done, and only then', async () => {
    const asked = async (canTell: boolean) => {
      await act(() => emit('quit-asked', canTell));
      await question();
      return screen.queryByRole('button', { name: en.leaveQuestion.quitWhenDone });
    };
    const goOn = async () => {
      fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.keepWorking }));
      await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());
    };
    await openApp('/en/projects/');
    act(() => holdRunning('chats', 1));
    expect(await asked(false), 'nothing tells when they are done').toBeNull();
    await goOn();
    act(() => holdWords('place', true));
    expect(await asked(true), 'the words would go unasked').toBeNull();
    await goOn();
    act(() => holdWords('place', false));
    fireEvent.click((await asked(true))!);
    await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());
    await waitFor(() => expect(told.at(-1)).toBe('whenDone'));
    expect(told).not.toContain('quit');
    act(() => holdRunning('chats', 0));
  });

  it('asks in the words of quitting, stays with everything kept, and quits on Discard', async () => {
    await openApp(EDITOR);
    await typeName();
    await askToQuit();
    expect(await question()).toHaveTextContent(en.leaveQuestion.quitBody);
    expect(screen.getByRole('button', { name: en.leaveQuestion.keepWorking })).toHaveFocus();
    await waitFor(() => expect(told).toEqual([true, 'shown']));
    fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.keepWorking }));
    await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());
    expect(screen.getByLabelText('Project name')).toHaveValue('My shop');
    expect(told).toEqual([true, 'shown', 'stay']);

    await askToQuit();
    await question();
    fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.discardAndQuit }));
    await waitFor(() => expect(told).toEqual([true, 'shown', 'stay', 'shown', 'quit']));
    expect(screen.getByLabelText('Project name'), 'the text stands until the app is gone').toHaveValue('My shop');
  });

  it('calls only the picture lost where the text beside it is kept, and every word once a form stands unsaved too', async () => {
    await openApp(EDITOR);
    act(() => holdWords(pictureOf('place'), true));
    await askToQuit();
    expect(await question()).toHaveTextContent(en.leaveQuestion.quitBodyPictures);
    expect(screen.queryByRole('button', { name: en.leaveQuestion.discardAndQuit })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.keepWorking }));
    await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());
    await typeName();
    await askToQuit();
    expect(await question()).toHaveTextContent(en.leaveQuestion.quitBody);
    act(() => holdWords(pictureOf('place'), false));
  });

  it('does not call a document draft lost, which is still there after the quit', async () => {
    localStorage.setItem(draftStorageKey('local:shop', 'capabilities/pay'), '{}');
    await openApp(EDITOR);
    await typeName();
    await askToQuit();
    expect(await question()).toHaveTextContent(en.leaveQuestion.quitBodyDrafts);
    localStorage.clear();
  });

  it('takes the place of a waiting move, and staying withdraws both', async () => {
    const router = await openApp(EDITOR);
    await typeName();
    fireEvent.click(screen.getByTestId('project-editor-back-link'));
    await question();
    await askToQuit();
    await waitFor(() => expect(screen.getByTestId('leave-question')).toHaveTextContent(en.leaveQuestion.quitTitle));
    fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.keepWorking }));
    await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());
    expect(router.state.location.pathname).toBe('/en/project/fallback/');
  });

  const SHOP: GoingOn = { key: 'a', name: 'Order search', stands: 'works', waitsSinceMs: null };
  const PHOTOS: GoingOn = { key: 'b', name: 'Smaller photos', stands: 'waits', waitsSinceMs: Date.now() - 3 * 60_000 };
  const runsThere = (rows: GoingOn[]) => act(() => {
    holdRunning('terminals', rows.length);
    holdGoingOn(rows);
  });
  const press = (key: 'cancel' | 'stopAll' | 'goOn') => fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.agents[key] }));
  const isGone = () => waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());

  it('asks whether the agents go on, names each, and quits as the person says', async () => {
    await openApp('/en/projects/');
    runsThere([PHOTOS, SHOP]);
    await askToQuit();
    const asked = await question();
    await waitFor(() => expect(asked).not.toBeEmptyDOMElement());
    expect(asked).toHaveTextContent('Smaller photosWaiting for you for 3 minOrder searchWorking');
    expect(screen.getByRole('button', { name: en.leaveQuestion.agents.goOn })).toHaveFocus();
    press('cancel');
    await isGone();
    await waitFor(() => expect(told.at(-1)).toBe('stay'));
    for (const [answered, says] of [['stopAll', 'quit'], ['goOn', 'leaveAtWork']] as const) {
      await askToQuit();
      await question();
      press(answered);
      await waitFor(() => expect(told.at(-1)).toBe(says));
      await isGone();
    }
    runsThere([]);
  });

  it('asks no more once the person chose for every quit, but for words that would go', async () => {
    await openApp('/en/projects/');
    runsThere([SHOP]);
    await askToQuit();
    fireEvent.click(await screen.findByRole('checkbox', { name: en.leaveQuestion.agents.dontAskAgain }));
    expect(agentsAfterQuitPreference.read(), 'only an answer chooses').toBe('ask');
    press('goOn');
    await isGone();
    expect(agentsAfterQuitPreference.read()).toBe('goOn');
    told = [];
    await askToQuit();
    await waitFor(() => expect(told).toContain('leaveAtWork'));
    expect(told).not.toContain('shown');
    act(() => holdWords('place', true));
    await askToQuit();
    expect(await question()).not.toHaveTextContent('terminal');
    fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.discardAndQuit }));
    await waitFor(() => expect(told.at(-1)).toBe('leaveAtWork'));
    act(() => holdWords('place', false));
    agentsAfterQuitPreference.write('ask');
    runsThere([]);
  });

  it('names what stops, once for terminals and chats together, and speaks of lost words only where some are held', async () => {
    await openApp('/en/projects/');
    agentsAfterQuitPreference.write('stop');
    act(() => {
      holdRunning('terminals', 2);
      holdRunning('chats', 1);
    });
    await waitFor(() => expect(told.at(-1)).toBe(true));
    await askToQuit();
    const asked = await question();
    expect(asked).toHaveTextContent('2 terminals');
    expect(asked).toHaveTextContent('1 chat');
    expect(asked).not.toHaveTextContent(en.leaveQuestion.quitBody);
    fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.quit }));
    await waitFor(() => expect(told.slice(-2)).toEqual(['shown', 'quit']));
    act(() => {
      holdRunning('terminals', 0);
      holdRunning('chats', 0);
    });
    agentsAfterQuitPreference.write('ask');
    await waitFor(() => expect(told.at(-1)).toBe(false));
  });

  it('asks for a work the next run will not list, though nothing runs', async () => {
    await openApp('/en/projects/');
    act(() => holdRunning('notKept', 1));
    await waitFor(() => expect(told.at(-1)).toBe(true));
    await askToQuit();
    expect(await question()).toHaveTextContent('1 task in Work is not in the list when Atlas opens again. Its folder and branch stay.');
    act(() => holdRunning('notKept', 0));
  });

  it('gives the cursor back to a terminal, whose keys make no input event, and not to a field written in before', async () => {
    await openApp('/en/projects/');
    const [field, terminal] = [document.createElement('textarea'), document.createElement('textarea')];
    document.body.append(field, terminal);
    fireEvent.input(field, { target: { value: 'before' } });
    terminal.focus();
    fireEvent.keyDown(terminal, { key: 'l' });
    act(() => holdWords('place', true));
    await askToQuit();
    await question();
    fireEvent.click(screen.getByRole('button', { name: en.leaveQuestion.keepWorking }));
    await waitFor(() => expect(screen.queryByTestId('leave-question')).toBeNull());
    expect(terminal).toHaveFocus();
    act(() => holdWords('place', false));
    field.remove();
    terminal.remove();
  });

  it('counts again before it asks, so what ended while nobody looked holds no quit', async () => {
    await openApp('/en/projects/');
    runsThere([SHOP]);
    const stop = followRunning(async () => {
      holdRunning('terminals', 0);
      holdGoingOn([]);
    });
    await askToQuit();
    await waitFor(() => expect(told).toContain('quit'));
    expect(told).not.toContain('shown');
    stop();
  });

  it('quits without a question when the last words went while the press was on its way', async () => {
    await openApp('/en/projects/');
    await askToQuit();
    await waitFor(() => expect(told).toContain('quit'));
    expect(screen.queryByTestId('leave-question')).toBeNull();
  });
});
