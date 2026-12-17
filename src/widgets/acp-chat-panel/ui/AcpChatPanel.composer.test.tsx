/**
 * The message box: its hint, the `/` menu, IME composition and a seated request.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  bootSession,
  bridge,
  emit,
  resetPanelHarness,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import { AcpChatPanel } from './AcpChatPanel';

afterEach(resetPanelHarness);

describe('composer: the hint does not cover what is being written', () => {
  it('shows the hint **only when touched and empty**', async () => {
    await bootSession();
    const box = screen.getByRole('textbox');

    // No hand there yet → absent.
    expect(screen.queryByTestId('acp-chat-hint')).toBeNull();
    expect(box).toHaveAttribute('placeholder', 'composerPlaceholder');

    fireEvent.focus(box);
    expect(screen.getByTestId('acp-chat-hint')).toBeInTheDocument();
    expect(
      box,
      '빈 작성 칸에서 placeholder 와 단축키 안내가 같은 줄을 차지한다',
    ).toHaveAttribute('placeholder', '');

    // One character makes it disappear — no chance to overlap.
    fireEvent.change(box, { target: { value: '가' } });
    expect(
      screen.queryByTestId('acp-chat-hint'),
      '글자가 있는데 안내가 남아 있으면 그 위에 겹쳐 그려진다',
    ).toBeNull();

    // Clearing it brings it back.
    fireEvent.change(box, { target: { value: '' } });
    expect(screen.getByTestId('acp-chat-hint')).toBeInTheDocument();

    fireEvent.blur(box);
    expect(screen.queryByTestId('acp-chat-hint')).toBeNull();
    expect(box).toHaveAttribute('placeholder', 'composerPlaceholder');
  });

  it('session control icon buttons have a name and are not small', async () => {
    /*
     * An icon-only button has no visible name. The accessible name is enforced by the
     * type (`IconButton.label`), but for **someone looking at the screen** the tooltip
     * plays that role.
     */
    await bootSession();
    // The panel draws no close button: the workbench that hosts it owns closing.
    expect(screen.queryByTestId('acp-chat-close')).toBeNull();
    for (const id of ['acp-chat-new']) {
      const button = screen.getByTestId(id);
      expect(button, id).toHaveAccessibleName();
      /*
       * The icon-control ramp is 24 / 28 / 32 and `lg` is the top. These are the session's
       * own controls, and they kept the top step when they moved down onto the composer row —
       * the send button beside them is 32px too, and one row of controls has one height.
       */
      expect(button.className, `${id}: the size dropped a step`).toContain('h-8 w-8');
    }
  });
});

describe('composer: the `/` menu', () => {
  async function openMenu() {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's-1',
        update: {
          sessionUpdate: 'available_commands_update',
          availableCommands: [
            { name: 'alpha', description: '첫째' },
            { name: 'beta', description: '둘째' },
          ],
        },
      },
    });
    const box = screen.getAllByRole('textbox')[0];
    fireEvent.change(box, { target: { value: '/' } });
    await screen.findByTestId('acp-chat-slash-menu');
    return box;
  }

  it('shows only the commands that arrived', async () => {
    await openMenu();
    const menu = screen.getByTestId('acp-chat-slash-menu');
    expect(menu.textContent).toContain('/alpha');
    expect(menu.textContent).toContain('/beta');
  });

  it('when nothing arrives typing `/` does not open it, so no nonexistent feature is invented', async () => {
    await bootSession();
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: '/' } });
    expect(screen.queryByTestId('acp-chat-slash-menu')).toBeNull();
  });

  it('moves with the keyboard and chooses with Enter', async () => {
    const box = await openMenu();
    const selected = () =>
      [...screen.getByTestId('acp-chat-slash-menu').querySelectorAll('[role="option"]')].findIndex(
        (element) => element.getAttribute('aria-selected') === 'true',
      );
    expect(selected()).toBe(0);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(selected(), 'cannot move down').toBe(1);
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(selected()).toBe(0);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect((box as HTMLTextAreaElement).value).toBe('/alpha ');
  });

  it('the highlighted line is shown on screen, otherwise no one knows where it is', async () => {
    await openMenu();
    const options = screen.getByTestId('acp-chat-slash-menu').querySelectorAll('[role="option"]');
    expect(options[0].getAttribute('aria-selected')).toBe('true');
    expect(options[1].getAttribute('aria-selected')).toBe('false');
  });

  it('closes when outside is pressed', async () => {
    await openMenu();
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByTestId('acp-chat-slash-menu')).toBeNull());
  });

  it('typing again after closing reopens it, so it is not locked for the whole session', async () => {
    const box = await openMenu();
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByTestId('acp-chat-slash-menu')).toBeNull());
    fireEvent.change(box, { target: { value: '/a' } });
    await screen.findByTestId('acp-chat-slash-menu');
  });

  it('also closes with Esc', async () => {
    const box = await openMenu();
    fireEvent.keyDown(box, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('acp-chat-slash-menu')).toBeNull());
  });
});

describe('chat panel: a seated request stands as only a readable sentence, and the attached instruction follows unchanged', () => {
  const LEAD = 'Explain this map from the current ontology evidence only.';
  const DETAIL = [
    'Scope: the whole folder, read tools only.',
    '',
    'query_ontology({operation:"maintenance_plan"}) → explain the top three priorities',
    '',
    'Explain what a person should judge first and what the ontology cannot confirm.',
  ].join('\n');
  const SEATED = `${LEAD}\n${DETAIL}`;

  const seat = () => bootSession({ prefillRequest: { text: SEATED, nonce: 1 } });

  it('hides unrelated starting suggestions while a prepared draft waits and restores them when cleared', async () => {
    await bootSession({ prefillRequest: { text: SEATED, nonce: 1 }, suggestions: [{ kind: 'check', params: { count: 12 } }] });
    expect(screen.queryByTestId('acp-chat-suggestions')).toBeNull();
    expect(screen.queryByTestId('acp-starting-suggestions')).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    expect(screen.getByTestId('acp-chat-suggestions')).toBeInTheDocument();
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
  });

  it('retains the complete folded evidence across a draft-store remount without sending it', async () => {
    let saved = {text:'',prefillNonce:null as number|null};
    const draftStore = { read: () => saved, write: (value: typeof saved) => { saved = value; } };
    await bootSession({ prefillRequest: { text: SEATED, nonce: 1 }, draftStore });
    await waitFor(() => expect(saved.text).toBe(SEATED));
    cleanup();bridge.sent.length=0;
    await bootSession({ draftStore });
    expect(screen.getByRole('textbox')).toHaveValue(LEAD);
    fireEvent.click(screen.getByTestId('acp-chat-seated-detail'));
    expect(screen.getByTestId('acp-chat-seated-detail-text').textContent).toBe(DETAIL.trim());
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    const prompt = bridge.sent.filter((m) => m.method === 'session/prompt').at(-1)!;
    expect((prompt.params as { prompt: Array<{text?:string}> }).prompt[0].text).toBe(SEATED);
  });

  it.each(['edited', 'cleared', 'sent'] as const)('does not reapply a consumed prefill after a %s draft changes runtime', async (mode) => {
    let saved = {text:'',prefillNonce:null as number|null};
    const draftStore = { read: () => saved, write: (value: typeof saved) => { saved = value; } };
    const prefillRequest = { text: SEATED, nonce: 1 };
    await bootSession({ prefillRequest, draftStore });
    const expected = mode === 'edited' ? 'My revised question.' : '';
    if (mode === 'sent') {
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    } else fireEvent.change(screen.getByRole('textbox'), { target: { value: expected } });
    await waitFor(() => expect(mode === 'edited' ? saved.text.startsWith(expected) : saved.text === '').toBe(true));
    cleanup();bridge.sent.length=0;
    const view=render(<AcpChatPanel resumeLatest={false} runtimeId="codex-acp" runtimeLabel="Codex" vaultRoot="/vault" sessionEnabled={false} prefillRequest={prefillRequest} draftStore={draftStore}/>);
    expect(screen.getByRole('textbox')).toHaveValue(expected);
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
    view.rerender(<AcpChatPanel resumeLatest={false} runtimeId="codex-acp" runtimeLabel="Codex" vaultRoot="/vault" sessionEnabled={false} prefillRequest={{text:'A fresh investigation.\n\nScope:\nnew evidence',nonce:2}} draftStore={draftStore}/>);
    expect(screen.getByRole('textbox')).toHaveValue('A fresh investigation.');
  });

  it('the box holds only the readable sentence, and the attached instruction shows unchanged once expanded', async () => {
    await seat();
    expect(screen.getByRole('textbox')).toHaveValue(LEAD);
    const summary = screen.getByTestId('acp-chat-seated-detail');
    expect(summary).toBeInTheDocument();
    fireEvent.click(summary);
    expect(screen.getByTestId('acp-chat-seated-detail-text')).toHaveTextContent('query_ontology');
    expect(screen.getByTestId('acp-chat-seated-detail-text').textContent).toBe(DETAIL.trim());
  });

  it('sending untouched goes out as the exact bytes the caller seated', async () => {
    await seat();
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    const prompt = bridge.sent.filter((m) => m.method === 'session/prompt').at(-1)!;
    const params = prompt.params as { prompt: Array<{ text?: string }> };
    // Byte-identical, not a re-joined copy: a caller that recognises its own request by its text
    // (`presentationRequest`, `answerFold`) has to keep recognising it.
    expect(params.prompt[0].text).toBe(SEATED);
    expect(screen.queryByTestId('acp-chat-seated-detail')).toBeNull();
  });

  it('when the sentence is edited and sent, the attached instruction follows after the edited sentence unchanged', async () => {
    await seat();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain the top two only.' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    const prompt = bridge.sent.filter((m) => m.method === 'session/prompt').at(-1)!;
    const params = prompt.params as { prompt: Array<{ text?: string }> };
    expect(params.prompt[0].text).toBe(`Explain the top two only.\n\n${DETAIL.trim()}`);
  });

  it('clearing the box removes the attached instruction too, so an instruction without a sentence is never sent', async () => {
    await seat();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    expect(screen.queryByTestId('acp-chat-seated-detail')).toBeNull();
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
  });

  it('a short request with no machine half to fold seats whole, as before', async () => {
    const plain = 'Draw the business flow of this folder.';
    await bootSession({ prefillRequest: { text: plain, nonce: 1 } });
    expect(screen.getByRole('textbox')).toHaveValue(plain);
    expect(screen.queryByTestId('acp-chat-seated-detail')).toBeNull();
  });

  it('when a seated request is waiting, the empty conversation does not say to start from a blank page', async () => {
    await seat();
    const empty = screen.getByTestId('acp-chat-empty');
    // This harness echoes message keys, so the key is the fact to check, not the sentence.
    expect(empty.getAttribute('data-acp-empty')).toBe('seated');
    expect(empty.textContent).toBe('emptySeatedHint');
  });

  it('clearing the box makes it truly blank, so the original sentence returns', async () => {
    await seat();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    const empty = screen.getByTestId('acp-chat-empty');
    expect(empty.getAttribute('data-acp-empty')).toBe('open');
    expect(empty.textContent).toBe('emptyHint');
  });

  it('a dock with nothing seated uses the open invitation as is', async () => {
    await bootSession({});
    const empty = screen.getByTestId('acp-chat-empty');
    expect(empty.getAttribute('data-acp-empty')).toBe('open');
    expect(empty.textContent).toBe('emptyHint');
  });
});

describe('AcpChatPanel composer — IME composition', () => {
  it('holds every Enter that belongs to an IME composition and sends on the next plain Enter', async () => {
    await bootSession();
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '결제 흐름을 요약해 줘' } });

    fireEvent.keyDown(box, { key: 'Enter', isComposing: true, keyCode: 229 });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    fireEvent.compositionEnd(box, { data: '줘' });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
    expect(box.value).toBe('결제 흐름을 요약해 줘');

    fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
    expect(box.value).toBe('');
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(true));
  });
});

describe('composer: Escape never takes an unsent sentence', () => {
  it('claims Escape while the box holds a draft, so the dock around it stays open, and lets it through once empty', async () => {
    await bootSession();
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'A draft sentence' } });
    // `fireEvent` returns false when a handler called preventDefault: the hosts stand down on it.
    expect(fireEvent.keyDown(box, { key: 'Escape' })).toBe(false);
    expect(box).toHaveValue('A draft sentence');
    fireEvent.change(box, { target: { value: '   ' } });
    expect(fireEvent.keyDown(box, { key: 'Escape' })).toBe(true);
  });
});
