/** The panel over the person's own Codex in a terminal, as it stands once the switch is on. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { box, inTalk, newClaude, openPanel, resetPanel, waitFor, working } from '@/tests/helpers/panel-over-talk';
import { rememberTool, rememberedTool } from '@/features/acp-session';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => ({ useIsScreenOnShow: () => () => true }));
afterEach(resetPanel);

const CODEX = { runtimeId: 'codex-acp', runtimeLabel: 'Codex' };

it('says while Codex works that its words come whole, with the terminal one press away', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  const line = screen.getByTestId('acp-chat-whole-words');
  fireEvent.click(within(line).getByRole('button'));
  expect(await screen.findByTestId('standin-terminal')).toBeInTheDocument();
  expect(screen.queryByTestId('acp-chat-whole-words'), 'the terminal shows them').toBeNull();
  fireEvent.click(screen.getByTestId('acp-chat-terminal-back'));
  expect(screen.getByTestId('acp-chat-whole-words')).toBeInTheDocument();
  await inTalk(() => codex.finish());
  await waitFor(() => expect(screen.queryByTestId('acp-chat-whole-words')).toBeNull());
});

it('puts the cursor in the field as that line or the empty part of the box is pressed, and not as a button is', async () => {
  await working('Tidy the notes.', CODEX);
  const line = screen.getByTestId('acp-chat-whole-words');
  const holdsTheCursorAfter = (pressed: Element) => {
    act(() => box().blur());
    fireEvent.mouseDown(pressed);
    return document.activeElement === box();
  };
  expect([line, screen.getByTestId('acp-chat-composer'), within(line).getByRole('button')].map(holdsTheCursorAfter)).toEqual([true, true, false]);
});

it('says nothing of the kind for Claude Code, whose words come as it writes them', async () => {
  await working();
  expect(screen.queryByTestId('acp-chat-whole-words')).toBeNull();
});

it('says that Codex asks to trust the hooks of Atlas', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  await inTalk(() => codex.talk.tell({ kind: 'heard', hears: 'not-yet', lastHeardAt: null }, { kind: 'asks-first', asks: 'lets-hooks-run' }));
  expect(await screen.findByTestId('acp-chat-terminal')).toHaveTextContent('talk.terminal.letsHooksRun');
  fireEvent.click(screen.getByTestId('acp-chat-terminal-back'));
  expect(screen.getByTestId('acp-chat-needs-terminal')).toHaveTextContent('talk.away.letsHooksRun');
  expect(screen.queryByTestId('acp-chat-whole-words'), 'one line leads to the terminal').toBeNull();
});

it('tells another preselected row for Codex than for Claude Code, where Enter alone means the opposite', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  await inTalk(() => codex.talk.tell({ kind: 'heard', hears: 'not-yet', lastHeardAt: null }, { kind: 'asks-first', asks: 'trusts-the-folder' }));
  expect(await screen.findByTestId('acp-chat-terminal')).toHaveTextContent('talk.terminal.trustsCodex');
});

it('says that the hooks may not be trusted once Codex tells nothing', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  await inTalk(() => codex.talk.tell({ kind: 'heard', hears: 'nothing', lastHeardAt: null }));
  expect(await screen.findByTestId('acp-chat-terminal')).toHaveTextContent('talk.terminal.untoldCodex');
});

it('tells a person whose screen has rules of its own to choose Claude Code', async () => {
  const codex = newClaude();
  await openPanel({ ...CODEX, systemPromptAppendix: 'Cite every page.' } as never, codex);
  fireEvent.change(screen.getByRole('textbox', { name: 'composerLabel' }), { target: { value: 'What does it say?' } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  expect(await screen.findByTestId('acp-chat-error')).toHaveTextContent('talk.notBegun.needs-claude-code');
  expect(codex.talk.did.opened).toEqual([]);
  expect(screen.getByRole('textbox', { name: 'composerLabel' })).toHaveValue('What does it say?');
});

it('keeps the program of the conversation a message was sent in as the one of the folder, whoever opened it', async () => {
  rememberTool('/vault', 'claude-acp');
  await openPanel({ ...CODEX, vaultRoot: '/vault' } as never, newClaude());
  expect(rememberedTool('/vault'), 'a look at it is no use of it').toBe('claude-acp');
  fireEvent.change(screen.getByRole('textbox', { name: 'composerLabel' }), { target: { value: 'Tidy the notes.' } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await waitFor(() => expect(rememberedTool('/vault')).toBe('codex-acp'));
});

it('leaves the program of the folder as it was for a message in the conversation of a fix', async () => {
  rememberTool('/vault', 'codex-acp');
  await working('Mend it.', { fixId: 'fix-1' });
  expect(rememberedTool('/vault')).toBe('codex-acp');
});
