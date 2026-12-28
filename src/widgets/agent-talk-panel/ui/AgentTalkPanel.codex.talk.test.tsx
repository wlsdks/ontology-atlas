/** The panel over the person's own Codex in a terminal, as it stands once the switch is on. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { box, inTalk, newClaude, openPanel, resetPanel, waitFor, working } from '@/tests/helpers/panel-over-talk';
import { rememberTool, rememberedTool } from '@/features/agent-talk';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => ({ useIsScreenOnShow: () => () => true }));
afterEach(resetPanel);

const CODEX = { runtimeId: 'codex-acp', runtimeLabel: 'Codex' };

it('says while Codex works that its words come whole, with the terminal one press away', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  const line = screen.getByTestId('talk-whole-words');
  fireEvent.click(within(line).getByRole('button'));
  expect(await screen.findByTestId('standin-terminal')).toBeInTheDocument();
  expect(screen.queryByTestId('talk-whole-words'), 'the terminal shows them').toBeNull();
  fireEvent.click(screen.getByTestId('talk-terminal-back'));
  expect(screen.getByTestId('talk-whole-words')).toBeInTheDocument();
  await inTalk(() => codex.finish());
  await waitFor(() => expect(screen.queryByTestId('talk-whole-words')).toBeNull());
});

it('puts the cursor in the field as that line or the empty part of the box is pressed, and not as a button is', async () => {
  await working('Tidy the notes.', CODEX);
  const line = screen.getByTestId('talk-whole-words');
  const holdsTheCursorAfter = (pressed: Element) => {
    act(() => box().blur());
    fireEvent.mouseDown(pressed);
    return document.activeElement === box();
  };
  expect([line, screen.getByTestId('talk-composer'), within(line).getByRole('button')].map(holdsTheCursorAfter)).toEqual([true, true, false]);
});

it('says nothing of the kind for Claude Code, whose words come as it writes them', async () => {
  await working();
  expect(screen.queryByTestId('talk-whole-words')).toBeNull();
});

it('says that Codex asks to trust the hooks of Atlas', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  await inTalk(() => codex.talk.tell({ kind: 'heard', hears: 'not-yet', lastHeardAt: null }, { kind: 'asks-first', asks: 'lets-hooks-run' }));
  expect(await screen.findByTestId('talk-terminal')).toHaveTextContent('talk.terminal.letsHooksRun');
  fireEvent.click(screen.getByTestId('talk-terminal-back'));
  expect(screen.getByTestId('talk-needs-terminal')).toHaveTextContent('talk.away.letsHooksRun');
  expect(screen.queryByTestId('talk-whole-words'), 'one line leads to the terminal').toBeNull();
});

it('tells another preselected row for Codex than for Claude Code, where Enter alone means the opposite', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  await inTalk(() => codex.talk.tell({ kind: 'heard', hears: 'not-yet', lastHeardAt: null }, { kind: 'asks-first', asks: 'trusts-the-folder' }));
  expect(await screen.findByTestId('talk-terminal')).toHaveTextContent('talk.terminal.trustsCodex');
});

it('says that the hooks may not be trusted once Codex tells nothing', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  await inTalk(() => codex.talk.tell({ kind: 'heard', hears: 'nothing', lastHeardAt: null }));
  expect(await screen.findByTestId('talk-terminal')).toHaveTextContent('talk.terminal.untoldCodex');
});

it('tells a person whose screen has rules of its own to choose Claude Code', async () => {
  const codex = newClaude();
  await openPanel({ ...CODEX, systemPromptAppendix: 'Cite every page.' } as never, codex);
  fireEvent.change(screen.getByRole('textbox', { name: 'composerLabel' }), { target: { value: 'What does it say?' } });
  fireEvent.click(screen.getByTestId('talk-send'));
  expect(await screen.findByTestId('talk-error')).toHaveTextContent('talk.notBegun.needs-claude-code');
  expect(codex.talk.did.opened).toEqual([]);
  expect(screen.getByRole('textbox', { name: 'composerLabel' })).toHaveValue('What does it say?');
});

it('keeps the program of the conversation a message was sent in as the one of the folder, whoever opened it', async () => {
  rememberTool('/vault', 'claude-acp');
  await openPanel({ ...CODEX, vaultRoot: '/vault' } as never, newClaude());
  expect(rememberedTool('/vault'), 'a look at it is no use of it').toBe('claude-acp');
  fireEvent.change(screen.getByRole('textbox', { name: 'composerLabel' }), { target: { value: 'Tidy the notes.' } });
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(rememberedTool('/vault')).toBe('codex-acp'));
});

it('leaves the program of the folder as it was for a message in the conversation of a fix', async () => {
  rememberTool('/vault', 'codex-acp');
  await working('Mend it.', { fixId: 'fix-1' });
  expect(rememberedTool('/vault')).toBe('codex-acp');
});

it('names the models of the account in the open list of who answers, and starts Codex with the picked one', async () => {
  const codex = newClaude();
  codex.talk.next.models = { models: [{ id: 'luna', name: 'Luna', efforts: ['low', 'high'] }, { id: 'small', name: 'Small', efforts: ['low'] }], answers: null, standsIn: null };
  await openPanel(CODEX as never, codex);
  fireEvent.click(screen.getByTestId('talk-runtime'));
  fireEvent.click(await screen.findByRole('option', { name: /Small/ }));
  fireEvent.change(box(), { target: { value: 'Tidy the notes.' } });
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(codex.talk.did.opened[0]).toMatchObject({ program: 'codex', model: 'small' }));
});

it('gives a model the account lacks a card of its own, and not a fault without a name', async () => {
  const { claude: codex } = await working('Tidy the notes.', CODEX);
  await inTalk(() => codex.finish({ kind: 'failed', by: 'no-such-model' } as never));
  expect(await screen.findByTestId('talk-error')).toHaveAttribute('data-trouble', 'model');
});

it('goes on to say why there is no answer once the card is gone', async () => {
  const codex = newClaude();
  codex.talk.next.models = { models: [{ id: 'luna', name: 'Luna', efforts: ['low'] }, { id: 'small', name: 'Small', efforts: ['low'] }], answers: null, standsIn: null };
  await working('Tidy the notes.', CODEX, codex);
  await inTalk(() => codex.finish({ kind: 'failed', by: 'no-such-model' } as never));
  fireEvent.click(await screen.findByRole('button', { name: 'Small' }));
  await waitFor(() => expect(screen.queryByTestId('talk-error')).not.toBeInTheDocument());
  expect(document.querySelector('[data-notice="turn-without-model"]')).toHaveTextContent('notice.turnWithoutModel');
});
