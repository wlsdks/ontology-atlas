import { askForSummary, openConversation, openLibrary, press, prompted, settle, type LibraryOptions, type LibraryPage, waitFor } from '@/tests/helpers/library-page-harness';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { workRuns } from '@/features/work-run';
import en from '@/messages/en.json';
import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
import { digest, wiki } from '@/tests/e2e/library/answers/library-question-desk-harness';

/* A run's last page may land for 2.5 s after its end, and then its sources wait again. No page lands
   in these cases, so they are not made to wait for one. */
vi.mock('@/shared/lib/scheduling/use-timeout', async (original) => {
  const { useTimeout } = await original<typeof import('@/shared/lib/scheduling/use-timeout')>();
  return { useTimeout: ((callback, when) => useTimeout(callback, when && 'at' in when ? { at: 0 } : when)) satisfies typeof useTimeout };
});

const QUESTION = 'When do we launch?';
const FILES = {
  'project.md': '---\nkind: project\nslug: launch\ntitle: Launch\n---\n\n# Launch\n',
  'sources/plan.md': '# Plan\n\nLaunch in May.\n',
  'sources/late.md': '# Late\n\nNo launch in June.\n',
  'wiki/plan.md': wiki('Plan', 'sources/plan.md', digest('# Plan\n\nLaunch in May.\n'), 'Launch in May.'),
};
const prompts = (page: LibraryPage) => page.bridge.requests;

/** Holds every agent start until `connect`, so a door is pressed and left before the agent is ready. */
function holdStarts(page: LibraryPage) {
  const { connect, fail } = page.bridge.agent.holdStarts();
  return { connect: () => act(async () => connect()), fail: () => act(async () => fail()) };
}

/** What the card says while the agent starts: a terminal opens as the first part of the turn itself. */
const STARTING = IS_CLAUDE_IN_TERMINAL ? new RegExp(`${en.acpChat.work.thinking}|${en.acpChat.status.starting}`) : en.acpChat.status.starting;

/** Over the talk the request is the terminal's own opening: no start is waited for or stopped, and no second request is taken before it is over. */
const whileConnecting = it.skipIf(IS_CLAUDE_IN_TERMINAL);

/** The press that writes pages: the home's, or the one that writes what an ended run left. */
const WRITE = /^library-(progress-continue|writing-resume)$/;
const pressCompile = async () => press(await screen.findByTestId(WRITE));

const SOURCES = '/en/library/?tab=sources';
const WIKI = '/en/library/?tab=wiki';

afterEach(() => {
  cleanup();
  workRuns.reset();
  toast.dismiss();
});

describe('a request pressed after coming back to a turn', () => {
  it('is sent once that turn has ended', async () => {
    const page = await openLibrary({ width: 1440, files: FILES, address: SOURCES });
    await pressCompile();
    await prompted(page.bridge);
    await page.away();
    await page.goTo(SOURCES);
    page.bridge.agent.answer('No page changes were needed.');
    await waitFor(() => expect(screen.getByTestId(WRITE)).toBeEnabled());
    await pressCompile();
    await waitFor(() => expect(prompts(page)).toHaveLength(2));
  });
});

/** Opens the Library, presses `door` while no agent can start, and goes to another screen. */
async function leaveEarly(door: (page: LibraryPage) => Promise<void> = pressCompile, address = SOURCES) {
  const page = await openLibrary({ width: 1440, files: FILES, address });
  const agent = holdStarts(page);
  await door(page);
  await waitFor(() => expect(page.bridge.agent.asksToStart).toBe(1));
  await page.away();
  return { page, agent };
}

async function pressCheck() {
  press(await screen.findByTestId('library-open-report'));
  press(await screen.findByTestId('library-check-report-lint'));
}

const TYPED = 'Tidy the launch notes';
const composer = async () => within(await screen.findByTestId('acp-chat-panel')).findByRole('textbox');

async function typeHere(words = TYPED) {
  fireEvent.change(await composer(), { target: { value: words } });
  press(screen.getByTestId('acp-chat-send'));
  if (!IS_CLAUDE_IN_TERMINAL) await screen.findByTestId('acp-starting-held');
  else await waitFor(() => expect(screen.getByTestId('acp-chat-panel').querySelector('[data-acp-entry="user"]')).toHaveTextContent(words.split('\n')[0]!));
}

async function typeRequest(words?: string) {
  press(await screen.findByTestId('library-open-conversation'));
  await typeHere(words);
}

async function pick(agent: string) {
  const picker = screen.getByTestId('acp-chat-runtime');
  press(picker);
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  press(await screen.findByRole('option', { name: new RegExp(agent) }));
}

/** The conversation opened again after its agent did not start: a terminal opens with the next message only, so why it did not still stands there. */
async function openAfterFailure() {
  if (!IS_CLAUDE_IN_TERMINAL) return void (await openConversation());
  if (!screen.queryByTestId('acp-chat-panel')) press(await screen.findByTestId('library-open-conversation'));
  await failureStands();
}
const failureStands = () => waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', IS_CLAUDE_IN_TERMINAL ? 'error' : 'ready'));
const ready = () => waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
/** The Library that opened again shows the request that is on its way. */
const isOnItsWay = async () => expect(await screen.findByTestId(IS_CLAUDE_IN_TERMINAL ? 'acp-chat-request-full' : 'acp-starting-opening')).toBeVisible();
const toasts = () => [...document.querySelectorAll('[data-sonner-toast]')];
const LINES = 'Tidy the launch notes\n\n- merge the two plans\n- keep the dates';

/** The message that gives `words` back. */
const notSent = async (words: string) => (await screen.findByText(words, { selector: '[data-sonner-toast] [data-description]' })).closest('[data-sonner-toast]');

const pressReport = () => askForSummary(QUESTION);

const running = () => [...workRuns.read().runs.values()].filter(({ run }) => run.phase === 'running');
const card = () => screen.findByTestId('work-run-card');

describe('a Library left before its agent has connected', () => {
  it.each([
    ['a door that writes', pressCompile, SOURCES, 'sources/late.md'],
    ['a check', pressCheck, WIKI, 'wiki/plan'],
    ['a typed request', () => typeRequest(), SOURCES, 'Tidy the launch notes'],
  ] as const)('sends %s once the agent is ready, under a card that says it is connecting', async (_door, door, address, named) => {
    const { page, agent } = await leaveEarly(door, address);
    expect(await card()).toHaveTextContent(STARTING);
    await agent.connect();
    await waitFor(() => expect(prompts(page)).toHaveLength(1));
    expect(JSON.stringify(prompts(page))).toContain(named);
    await waitFor(() => expect(page.bridge.agent.prompting).toBe(true));
    if (named !== 'wiki/plan') await waitFor(() => expect(screen.getByTestId('work-run-card')).toHaveTextContent(en.acpChat.work.thinking));
    page.bridge.agent.answer('No page changes were needed.');
    await waitFor(() => expect(screen.getByTestId('work-run-card')).not.toHaveTextContent(STARTING));
    expect(running()).toEqual([]);
    expect(page.bridge.agent.starts).toBe(1);
    expect(prompts(page)).toHaveLength(1);
  });

  it('gives the request to the Library that opens again meanwhile, which sends it once and logs it as its own', async () => {
    const { page, agent } = await leaveEarly();
    await card();
    await page.back();
    await isOnItsWay();
    await agent.connect();
    await waitFor(() => expect(prompts(page)).toHaveLength(1));
    await waitFor(() => expect(page.bridge.agent.prompting).toBe(true));
    page.bridge.agent.answer('No page changes were needed.');
    await waitFor(() => expect(page.bridge.text('wiki/_log.md') ?? '').toContain('compile |'));
    expect(prompts(page)).toHaveLength(1);
  });

  it.each([
    ['a check', pressCheck, WIKI],
    ['a typed request', () => typeRequest(), SOURCES],
  ] as const)('sends %s once when the Library is opened and left again before the agent is ready', async (_door, door, address) => {
    const { page, agent } = await leaveEarly(door, address);
    await card();
    await page.back();
    await settle();
    await page.away();
    expect(await card()).toHaveTextContent(STARTING);
    await agent.connect();
    await waitFor(() => expect(prompts(page)).toHaveLength(1));
    await waitFor(() => expect(page.bridge.agent.prompting).toBe(true));
    page.bridge.agent.answer('No page changes were needed.');
    await waitFor(() => expect(screen.queryByTestId('work-run-card')?.textContent ?? '').not.toContain(en.acpChat.status.starting));
    await settle();
    expect(prompts(page)).toHaveLength(1);
    expect(running()).toEqual([]);
  });

  it('sends nothing once the card stops it, there or back in the Library', async () => {
    const { page, agent } = await leaveEarly();
    await card();
    press(screen.getByTestId('work-run-stop'));
    await waitFor(() => expect(screen.queryByTestId('work-run-card')).toBeNull());
    await agent.connect();
    await page.back();
    await openConversation();
    await settle();
    expect(prompts(page)).toEqual([]);
  });

  it.each([
    ['a door that writes', pressCompile, en.library.stage.compile.title],
    ['a typed request', () => typeRequest(), TYPED],
  ] as const)('says %s was not sent, with its words, when the agent does not start, and does not send it later', async (_door, door, words) => {
    const { page, agent } = await leaveEarly(door);
    await card();
    await agent.fail();
    expect(await notSent(words)).toHaveTextContent(en.acpChat.connectStopped.body);
    await waitFor(() => expect(screen.queryByTestId('work-run-card')).toBeNull());
    await agent.connect();
    await page.back();
    await openAfterFailure();
    await settle();
    expect(prompts(page)).toEqual([]);
  });

  it.each([
    ['a door that writes', pressCompile, en.library.stage.compile.title],
    ['a typed request', () => typeRequest(), TYPED],
  ] as const)('says %s was not sent when another folder is opened meanwhile, with no card of a turn that never began', async (_door, door, words) => {
    const { page, agent } = await leaveEarly(door);
    await card();
    act(() => workRuns.leaveFolder('another-folder', Date.now()));
    expect(await notSent(words)).toHaveTextContent(en.acpChat.connectStopped.body);
    await waitFor(() => expect(screen.queryByTestId('work-run-card')).toBeNull());
    await agent.connect();
    await settle();
    expect(prompts(page)).toEqual([]);
  });

  whileConnecting('sends the door and says the typed request was not sent when both waited', async () => {
    const { page, agent } = await leaveEarly(async () => {
      await pressCompile();
      await typeHere();
    });
    expect(await notSent(TYPED)).toHaveTextContent(en.acpChat.requestNotSent.beside);
    await agent.connect();
    await waitFor(() => expect(prompts(page)).toHaveLength(1));
    expect(JSON.stringify(prompts(page))).toContain('sources/late.md');
    await waitFor(() => expect(page.bridge.agent.prompting).toBe(true));
    page.bridge.agent.answer('No page changes were needed.');
    await settle();
    expect(JSON.stringify(prompts(page))).not.toContain(TYPED);
  });

  it('marks the finding of a Fix that the Library opened meanwhile saw through', async () => {
    const page = await openLibrary({ width: 1440, files: FILES, address: WIKI });
    await pressCheck();
    await prompted(page.bridge);
    page.bridge.agent.answer('```json\n{"findings":[{"code":"missing-link","pages":["wiki/plan"],"summary":"No link to June"}],"nodeCandidates":[]}\n```');
    await screen.findByTestId('library-finding-fix');
    // A dock left open would connect as the page comes back, before the starts are held.
    press(screen.getByTestId('acp-dock-close'));
    await page.away();
    await waitFor(() => expect(page.bridge.agent.ends).toBe(1));
    await page.back();
    const agent = holdStarts(page);
    await waitFor(() => expect(screen.getByTestId('library-finding-fix')).toBeEnabled());
    press(screen.getByTestId('library-finding-fix'));
    await waitFor(() => expect(page.bridge.agent.asksToStart).toBe(2));
    await page.away();
    await card();
    await page.back();
    await isOnItsWay();
    await agent.connect();
    await waitFor(() => expect(prompts(page)).toHaveLength(2));
    await waitFor(() => expect(page.bridge.agent.prompting).toBe(true));
    page.bridge.agent.answer('Linked.');
    expect(await screen.findByTestId('library-finding-fixed')).toBeInTheDocument();
  });

  it('gives a report back in words, since its answer ends with the Library', async () => {
    const { page, agent } = await leaveEarly(pressReport, WIKI);
    const said = (await screen.findByText(IS_CLAUDE_IN_TERMINAL ? en.acpChat.requestNotSent.closed : en.acpChat.connectStopped.body)).closest('[data-sonner-toast]');
    expect(said).toHaveTextContent(QUESTION);
    await agent.connect();
    await settle();
    expect(prompts(page)).toEqual([]);
    expect(screen.queryByTestId('work-run-card')).toBeNull();
  });
});

describe('a Library that stays while its agent is starting', () => {
  async function pressEarly(door: () => Promise<void>, runtimes: LibraryOptions['runtimes'] = ['claude-acp']) {
    const page = await openLibrary({ width: 1440, files: FILES, address: SOURCES, runtimes });
    const agent = holdStarts(page);
    await door();
    await waitFor(() => expect(page.bridge.agent.asksToStart).toBe(1));
    return { page, agent };
  }

  whileConnecting('puts a typed request in the composer of the agent the person switches to, and sends nothing', async () => {
    const { page, agent } = await pressEarly(() => typeRequest(), ['claude-acp', 'codex-acp']);
    await pick('Codex');
    await waitFor(async () => expect(await composer()).toHaveValue(TYPED));
    await agent.connect();
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(await composer()).toHaveValue(TYPED);
    expect(prompts(page)).toEqual([]);
  });

  whileConnecting('gives a door back when a second one takes its place, and sends the second once', async () => {
    const { page, agent } = await pressEarly(pressCompile);
    await page.goTo(WIKI);
    await pressCheck();
    expect(await notSent(en.library.stage.compile.title)).toHaveTextContent(en.acpChat.requestNotSent.replaced);
    await agent.connect();
    await waitFor(() => expect(prompts(page)).toHaveLength(1));
    expect(JSON.stringify(prompts(page))).toContain('wiki/plan');
    expect(JSON.stringify(prompts(page))).not.toContain('sources/late.md');
  });

  whileConnecting('sends nothing the person stopped, whichever agent they pick next', async () => {
    const { page, agent } = await pressEarly(pressCompile, ['claude-acp', 'codex-acp']);
    press(await screen.findByTestId('acp-chat-stop-connecting'));
    await screen.findByText(en.acpChat.connectStopped.title);
    await pick('Codex');
    await agent.connect();
    await ready();
    await settle();
    expect(prompts(page)).toEqual([]);
    await pick('Claude');
    await ready();
    await settle();
    expect(prompts(page)).toEqual([]);
  });

  whileConnecting('sends nothing the person stopped into a new conversation', async () => {
    const { page, agent } = await pressEarly(pressCompile);
    press(await screen.findByTestId('acp-chat-stop-connecting'));
    await screen.findByText(en.acpChat.connectStopped.title);
    await agent.connect();
    press(screen.getByTestId('acp-chat-new'));
    await ready();
    await settle();
    expect(prompts(page)).toEqual([]);
  });

  whileConnecting('sends what the person stopped when they connect again', async () => {
    const { page, agent } = await pressEarly(pressCompile);
    press(await screen.findByTestId('acp-chat-stop-connecting'));
    const again = await screen.findByText(en.acpChat.connectStopped.again);
    await agent.connect();
    press(again);
    await waitFor(() => expect(prompts(page)).toHaveLength(1));
  });

  whileConnecting('gives the first typed request back to the composer when a second is sent, and sends the second', async () => {
    const { page, agent } = await pressEarly(() => typeRequest('First request'));
    await typeHere('Second request');
    expect(await composer()).toHaveValue('First request');
    await agent.connect();
    await waitFor(() => expect(prompts(page)).toHaveLength(1));
    expect(JSON.stringify(prompts(page))).toContain('Second request');
    expect(await composer()).toHaveValue('First request');
  });

  it.each([
    ['a door', pressCompile, en.library.stage.compile.title, ''],
    ['a typed request', () => typeRequest(LINES), TYPED, LINES],
  ] as const)('says once that %s failed behind a closed dock, and never sends it', async (_door, door, words, returned) => {
    const { page, agent } = await pressEarly(door);
    press(screen.getByTestId('acp-dock-close'));
    await agent.fail();
    expect(await notSent(words)).toHaveTextContent(en.acpChat.connectStopped.body);
    expect(toasts()).toHaveLength(1);
    toast.dismiss();
    await waitFor(() => expect(toasts()).toEqual([]));
    await agent.connect();
    await page.away();
    await settle();
    expect(toasts()).toEqual([]);
    await page.back();
    await openConversation();
    await ready();
    await waitFor(async () => expect(await composer()).toHaveValue(returned));
    expect(prompts(page)).toEqual([]);
  });

  it('keeps a request that failed behind a closed dock unsent when the dock opens again', async () => {
    const { page, agent } = await pressEarly(pressCompile);
    press(screen.getByTestId('acp-dock-close'));
    await agent.fail();
    await notSent(en.library.stage.compile.title);
    await agent.connect();
    await openAfterFailure();
    await settle();
    expect(prompts(page)).toEqual([]);
  });
});

describe.runIf(IS_CLAUDE_IN_TERMINAL)('words written while the terminal opens', () => {
  it('stay in the box, and go out with the next Send', async () => {
    const page = await openLibrary({ width: 1440, files: FILES, address: SOURCES });
    const agent = holdStarts(page);
    await pressCompile();
    await waitFor(() => expect(page.bridge.agent.asksToStart).toBe(1));
    fireEvent.change(await composer(), { target: { value: TYPED } });
    expect(screen.getByTestId('acp-chat-send')).toBeDisabled();
    fireEvent.keyDown(await composer(), { key: 'Enter' });
    await agent.connect();
    await waitFor(() => expect(prompts(page)).toHaveLength(1));
    await settle();
    expect(await composer()).toHaveValue(TYPED);
    page.bridge.agent.answer('No page changes were needed.');
    await ready();
    press(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(prompts(page)).toHaveLength(2));
    expect(prompts(page)[1]).toContain(TYPED);
  });
});

describe('a question the agent has taken', () => {
  it.each([
    ['the person picks another agent', () => pick('Codex')],
    ['a new conversation starts', async () => press(screen.getByTestId('acp-chat-new'))],
    ['the person leaves and comes back', async (page: LibraryPage) => {
      await page.away();
      await page.back();
      await openConversation();
    }],
  ] as const)('is not asked again when %s', async (_how, move) => {
    const page = await openLibrary({ width: 1440, files: FILES, address: WIKI, runtimes: ['claude-acp', 'codex-acp'] });
    await pressReport();
    await prompted(page.bridge);
    page.bridge.agent.answer('Launch in May. (sources/plan.md:3)');
    await ready();
    await move(page);
    await ready();
    await settle();
    expect(prompts(page)).toHaveLength(1);
  });
});

describe('a door behind a running turn', () => {
  async function pressBehindATurn() {
    const page = await openLibrary({ width: 1440, files: FILES, address: SOURCES, runtimes: ['claude-acp', 'codex-acp'] });
    press(await screen.findByTestId('library-open-conversation'));
    await ready();
    fireEvent.change(await composer(), { target: { value: TYPED } });
    press(screen.getByTestId('acp-chat-send'));
    await prompted(page.bridge);
    await pressCompile();
    await settle();
    return page;
  }

  it('is sent once by the agent the person switches to', async () => {
    const page = await pressBehindATurn();
    await pick('Codex');
    await settle();
    page.bridge.agent.answer('Tidied.');
    await waitFor(() => expect(prompts(page)).toHaveLength(2));
    await settle();
    expect(JSON.stringify(prompts(page).slice(1))).toContain('sources/late.md');
    expect(prompts(page)).toHaveLength(2);
    expect(screen.getByTestId('acp-chat-runtime')).toHaveTextContent('Codex');
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking');
  });

  it('is not sent after the message that says so, when the person switches and leaves', async () => {
    const page = await pressBehindATurn();
    const agent = holdStarts(page);
    await pick('Codex');
    await page.away();
    await notSent(en.library.stage.compile.title);
    page.bridge.agent.answer('Tidied.');
    await agent.connect();
    await settle();
    expect(prompts(page)).toHaveLength(1);
  });

  it.each([
    ['stays away', false],
    ['comes back before the turn ends', true],
  ] as const)('is sent once when the person leaves without switching and %s', async (_how, back) => {
    const page = await pressBehindATurn();
    await page.away();
    if (back) await page.back();
    await settle();
    page.bridge.agent.answer('Tidied.');
    await waitFor(() => expect(prompts(page)).toHaveLength(2));
    expect(JSON.stringify(prompts(page).slice(1))).toContain('sources/late.md');
    expect(toasts()).toEqual([]);
  });
});

describe('a summary asked for while the person switches agent', () => {
  const ANSWER = 'We launch in May. [[src:sources/plan.md#p1]]';
  async function askSummary() {
    const page = await openLibrary({ width: 1440, files: FILES, address: WIKI, runtimes: ['claude-acp', 'codex-acp'] });
    await pressReport();
    await prompted(page.bridge);
    return page;
  }

  it('is sent once by the agent they pick, whose answer is the summary', async () => {
    const page = await askSummary();
    await pick('Codex');
    await waitFor(() => expect(prompts(page)).toHaveLength(2));
    await waitFor(() => expect(page.bridge.agent.prompting).toBe(true));
    page.bridge.agent.answer(ANSWER);
    expect(await screen.findByTestId('question-desk-report')).toHaveTextContent(QUESTION);
    await settle();
    expect(prompts(page)).toHaveLength(2);
    expect(toasts()).toEqual([]);
  });

  it('is not sent to an agent whose conversation they only open, and is said not to have finished', async () => {
    const page = await openLibrary({ width: 1440, files: FILES, address: SOURCES, runtimes: ['claude-acp', 'codex-acp'] });
    await pressCompile();
    await prompted(page.bridge);
    const turnId = Number([...workRuns.read().runs.keys()][0]!.replace('turn:', ''));
    page.bridge.agent.answer('No page changes were needed.');
    await waitFor(() => expect(running()).toEqual([]));
    await pick('Codex');
    await ready();
    await page.goTo(WIKI);
    await pressReport();
    await waitFor(() => expect(prompts(page)).toHaveLength(2));
    act(() => workRuns.openTurnDoor({ turnId, kind: 'conversation' }));
    expect(await notSent(QUESTION)).toHaveTextContent(en.acpChat.requestNotSent.cutOff);
    await ready();
    await settle();
    expect(prompts(page)).toHaveLength(2);
  });

  it('is given back by its question when they leave before that agent starts', async () => {
    const page = await askSummary();
    const agent = holdStarts(page);
    await pick('Codex');
    await screen.findByTestId('acp-starting-opening');
    await page.away();
    await notSent(QUESTION);
    await agent.connect();
    await settle();
    expect(prompts(page)).toHaveLength(1);
  });

  it.each([
    ['was answered', async (page: LibraryPage) => { page.bridge.agent.answer(ANSWER); await screen.findByTestId('question-desk-report'); }],
    ['was stopped', async () => press(screen.getByTestId('acp-chat-stop'))],
  ] as const)('is not sent again once it %s', async (_how, end) => {
    const page = await askSummary();
    await end(page);
    await pick('Codex');
    await ready();
    await settle();
    expect(prompts(page)).toHaveLength(1);
  });
});

describe('typed words that were not sent', () => {
  it.each([
    ['the agent does not start', async (agent: ReturnType<typeof holdStarts>) => {
      await agent.fail();
      await notSent(TYPED);
    }, failureStands],
    ['the card stops them', async () => press(screen.getByTestId('work-run-stop')), ready],
  ] as const)('are whole in the composer of the Library that opens after %s, and send nothing by themselves', async (_how, end, rests) => {
    const { page, agent } = await leaveEarly(() => typeRequest(LINES));
    await card();
    await end(agent);
    await waitFor(() => expect(screen.queryByTestId('work-run-card')).toBeNull());
    await agent.connect();
    await page.back();
    await waitFor(async () => expect(await composer()).toHaveValue(LINES));
    await rests();
    await settle();
    expect(prompts(page)).toEqual([]);
    expect(await composer()).toHaveValue(LINES);
  });
});

describe('the sources a press named', () => {
  const beingWritten = () => document.querySelector('[data-testid="library-writing"]:is([data-phase="starting"], [data-phase="reading"], [data-phase="writing"])');
  const waitAgain = async () => {
    await waitFor(() => expect(beingWritten()).toBeNull());
    await waitFor(() => expect(screen.getByTestId(WRITE)).toBeEnabled());
  };
  const closeDock = async () => press(await screen.findByTestId('acp-dock-close'));

  it.each([
    ['the agent did not start', async (agent: ReturnType<typeof holdStarts>) => {
      await agent.fail();
      await notSent('Write wiki pages');
    }],
    ['the card stopped it', async () => press(screen.getByTestId('work-run-stop'))],
  ] as const)('wait again in the Library that opens after %s', async (_how, end) => {
    const { page, agent } = await leaveEarly();
    await card();
    await end(agent);
    await waitFor(() => expect(screen.queryByTestId('work-run-card')).toBeNull());
    await page.goTo(SOURCES);
    await waitAgain();
  });

  it('wait again once a turn that began and ended with no Library has ended', async () => {
    const { page, agent } = await leaveEarly();
    await agent.connect();
    await prompted(page.bridge);
    page.bridge.agent.answer('No page changes were needed.');
    await waitFor(() => expect(running()).toEqual([]));
    await page.goTo(SOURCES);
    await waitAgain();
  });

  whileConnecting('wait again beside a stopped connection, and are being written once it is made again', async () => {
    const page = await openLibrary({ width: 1440, files: FILES, address: SOURCES });
    const agent = holdStarts(page);
    await pressCompile();
    press(await screen.findByTestId('acp-chat-stop-connecting'));
    const again = await screen.findByText(en.acpChat.connectStopped.again);
    await waitAgain();
    press(again);
    await agent.connect();
    await prompted(page.bridge);
    await waitFor(() => expect(beingWritten()).not.toBeNull());
    page.bridge.agent.answer('No page changes were needed.');
    await waitAgain();
  });

  it('wait again when the agent does not start in front of the person', async () => {
    const page = await openLibrary({ width: 1440, files: FILES, address: SOURCES });
    const agent = holdStarts(page);
    await pressCompile();
    await agent.fail();
    await waitAgain();
    await closeDock();
    await waitAgain();
  });
});
