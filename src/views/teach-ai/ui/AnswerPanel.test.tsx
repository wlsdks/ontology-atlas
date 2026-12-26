import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntlProvider } from 'use-intl';

import messages from '../../../../messages/ko.json';
import { AnswerPanel, type AnswerPanelProps, type Signing } from './AnswerPanel';

type Shown = Partial<AnswerPanelProps & Pick<Signing, 'signs' | 'onSign'>>;
const OWNER = { decidedBy: 'Owner', typedBy: 'Owner' };

/** What a person's keys and focus do in the panel that writes a rule. */
function Panel({ signs = null, onSign = () => undefined, ...props }: Shown) {
  const [words, setWords] = useState(props.words ?? '');
  const [who, setWho] = useState('');
  const [named, setNamed] = useState<string | null>(props.named ?? null);
  return (
    <AnswerPanel
      subject="ask:tax"
      title="Tax?"
      placeholder=""
      onKeep={async () => null}
      leads
      {...props}
      words={words}
      onWords={setWords}
      named={named}
      onNamed={setNamed}
      signing={{ signs, who, onWho: setWho, onSign }}
    />
  );
}
const show = (props: Shown, before = null as React.ReactNode) => render(
  <IntlProvider locale="ko" messages={{ teachAi: messages.teachAi }}>{before}<Panel {...props} /></IntlProvider>,
);
const answer = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Tax?' });
const commandEnter = { key: 'Enter', metaKey: true };
const onSystem = (platform: string) => vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);

beforeEach(() => void onSystem('MacIntel'));
afterEach(cleanup);
afterEach(() => vi.restoreAllMocks());

describe('AnswerPanel', () => {
  it('takes the focus as it opens, but from nothing that has it, unless a person opened it', () => {
    show({});
    expect(document.activeElement).toBe(answer());
    cleanup();
    show({}, <input autoFocus aria-label="case" />);
    expect(document.activeElement).toBe(screen.getByLabelText('case'));
    cleanup();
    show({ takesFocus: true }, <button type="button" autoFocus>row</button>);
    expect(document.activeElement).toBe(answer());
    cleanup();
    // The field of a panel that closes is left already.
    show({}, <div inert><input autoFocus aria-label="closing" /></div>);
    expect(document.activeElement).toBe(answer());
  });

  it('takes the focus from the page and from its own letter, where no key does anything', () => {
    render(<IntlProvider locale="ko" messages={{ teachAi: messages.teachAi }}><main tabIndex={-1} ref={(page) => page?.focus()}><Panel /></main></IntlProvider>);
    expect(document.activeElement).toBe(answer());
    cleanup();
    render(<IntlProvider locale="ko" messages={{ teachAi: messages.teachAi }}><div data-letter="1" tabIndex={-1} ref={(letter) => letter?.focus()}><Panel /></div></IntlProvider>);
    expect(document.activeElement).toBe(answer());
  });

  it('offers an answer that settled nothing to be typed over, and one being corrected to be gone on with', () => {
    const words = 'Ask the owner';
    show({ words, refused: words });
    expect([answer().selectionStart, answer().selectionEnd]).toEqual([0, words.length]);
    // Changed in the middle, it keeps the caret there.
    fireEvent.change(answer(), { target: { value: 'Ask me the owner' } });
    answer().setSelectionRange(6, 6);
    fireEvent.change(answer(), { target: { value: 'Ask me! the owner', selectionStart: 7, selectionEnd: 7 } });
    expect(answer().selectionStart).toBe(7);
    cleanup();
    show({ words, takesFocus: true });
    expect([answer().selectionStart, answer().selectionEnd]).toEqual([words.length, words.length]);
  });

  it('keeps on Control+Enter where the keyboard has no Command key', () => {
    onSystem('Win32');
    const onKeep = vi.fn(async () => null);
    show({ onKeep, words: 'included' });
    const [, name] = screen.getAllByRole('textbox');
    fireEvent.change(name!, { target: { value: 'Owner' } });
    fireEvent.keyDown(answer(), commandEnter);
    expect(onKeep).not.toHaveBeenCalled();
    fireEvent.keyDown(answer(), { key: 'Enter', ctrlKey: true });
    expect(onKeep.mock.calls).toEqual([['included', OWNER]]);
  });

  it('keeps on Command+Enter only, with both fields filled and nothing being composed', () => {
    const onKeep = vi.fn(async () => null);
    show({ onKeep });
    const [, name] = screen.getAllByRole('textbox');
    fireEvent.change(answer(), { target: { value: ' included ' } });
    fireEvent.keyDown(answer(), commandEnter);
    fireEvent.change(name!, { target: { value: 'Owner ' } });
    fireEvent.keyDown(answer(), { ...commandEnter, isComposing: true });
    fireEvent.keyDown(answer(), { key: 'Enter' });
    expect(onKeep).not.toHaveBeenCalled();
    fireEvent.keyDown(answer(), commandEnter);
    // A second press while the first is being written keeps nothing twice.
    fireEvent.keyDown(answer(), commandEnter);
    expect(onKeep.mock.calls).toEqual([['included', OWNER]]);
  });

  it('asks for a name before it keeps that it differs', () => {
    const onDiffers = vi.fn(async () => null);
    show({ onDiffers });
    const [, name] = screen.getAllByRole('textbox');
    const differs = screen.getByRole('button', { name: messages.teachAi.ask.differs });
    fireEvent.click(differs!);
    expect(onDiffers).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(name);
    fireEvent.change(name!, { target: { value: 'Owner' } });
    fireEvent.click(differs!);
    expect(onDiffers).toHaveBeenCalledOnce();
  });

  it('says that it differs and then what was typed', () => {
    const onDiffers = vi.fn(async () => null);
    show({ onDiffers, signs: 'Owner', words: 'by the season' });
    const { differs } = messages.teachAi.ask;
    fireEvent.click(screen.getByRole('button', { name: differs }));
    expect(onDiffers).toHaveBeenCalledExactlyOnceWith(`${differs}\nby the season`, OWNER, 'by the season');
  });

  it('offers the present name to change, and Escape brings it back without closing the panel', async () => {
    const onKeep = vi.fn(async () => null);
    const onCancel = vi.fn();
    show({ onKeep, onCancel, signs: 'Owner', words: 'Tax is in', standing: { words: 'Tax is in', decidedBy: 'Owner' } });
    const keep = () => screen.getByTestId<HTMLButtonElement>('teach-keep');
    const change = () => screen.getByTestId('teach-change-name');
    expect(keep().disabled).toBe(true);
    fireEvent.click(change());
    const name = () => screen.getAllByRole<HTMLInputElement>('textbox')[1];
    expect(name()).toHaveValue('Owner');
    expect(document.activeElement).toBe(name());
    fireEvent.change(name()!, { target: { value: 'Someone' } });
    fireEvent.keyDown(name()!, { key: 'Escape' });
    expect(name()).toBeUndefined();
    expect(onCancel).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(change());
    // Another name alone is something to keep.
    fireEvent.click(change());
    expect(keep().disabled).toBe(true);
    fireEvent.change(name()!, { target: { value: 'Someone' } });
    await act(async () => fireEvent.click(keep()));
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('Tax is in', { ...OWNER, decidedBy: 'Someone' });
  });

  it('says in the panel why it was not kept, until the next keep', async () => {
    const onKeep = vi.fn<AnswerPanelProps['onKeep']>().mockResolvedValueOnce('No room on the disk.').mockResolvedValueOnce(null);
    show({ onKeep, signs: 'Owner', words: 'in' });
    await act(async () => fireEvent.keyDown(answer(), commandEnter));
    expect(screen.getByRole('alert')).toHaveTextContent('No room on the disk.');
    expect(answer()).toHaveValue('in');
    await act(async () => fireEvent.keyDown(answer(), commandEnter));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes "it differs each time" typed by hand as the press of that name', () => {
    const [onKeep, onDiffers] = [vi.fn(async () => null), vi.fn(async () => null)];
    const words = `${messages.teachAi.ask.differs}. x`;
    show({ signs: 'Owner', onKeep, onDiffers });
    fireEvent.change(answer(), { target: { value: words } });
    fireEvent.keyDown(answer(), commandEnter);
    expect(onKeep).not.toHaveBeenCalled();
    expect(onDiffers).toHaveBeenCalledWith(words, OWNER, words);
  });

  it('names both when someone else decided the first answer', async () => {
    const onKeep = vi.fn(async () => null);
    const { sign, who, someoneElse, mine } = messages.teachAi.ask;
    show({ onKeep, words: 'Tax is in' });
    fireEvent.change(screen.getByLabelText(sign), { target: { value: 'Manager' } });
    const link = () => screen.getByTestId('teach-someone-else');
    expect(link()).toHaveTextContent(someoneElse);
    fireEvent.click(link());
    expect(document.activeElement).toBe(screen.getByLabelText(who));
    expect(link()).toHaveTextContent(mine);
    // Whose word it is must be said before it is kept.
    expect(screen.getByTestId('teach-keep')).toBeDisabled();
    fireEvent.click(link());
    expect(screen.queryByLabelText(who)).toBeNull();
    expect(screen.getByTestId('teach-keep')).toBeEnabled();
    fireEvent.click(link());
    fireEvent.change(screen.getByLabelText(who), { target: { value: 'Owner' } });
    await act(async () => fireEvent.click(screen.getByTestId('teach-keep')));
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('Tax is in', { decidedBy: 'Owner', typedBy: 'Manager' });
  });

  it('brings back who decided with the words, and leaves the focus on the answer', () => {
    show({ signs: 'Manager', words: 'Tax is in', named: 'Owner', takesFocus: true });
    expect(screen.getByLabelText(messages.teachAi.ask.who)).toHaveValue('Owner');
    expect(document.activeElement).toBe(answer());
  });

  it('signs with the name of this answer from now on when asked to', () => {
    const onSign = vi.fn();
    show({ onSign, signs: 'Mnager', words: 'x' });
    fireEvent.click(screen.getByTestId('teach-change-name'));
    fireEvent.change(screen.getByLabelText(messages.teachAi.ask.who), { target: { value: '' } });
    expect(screen.getByTestId('teach-sign-from-now')).toBeDisabled();
    fireEvent.change(screen.getByLabelText(messages.teachAi.ask.who), { target: { value: 'Manager ' } });
    fireEvent.click(screen.getByTestId('teach-sign-from-now'));
    expect(onSign).toHaveBeenCalledExactlyOnceWith('Manager');
    expect(screen.queryByLabelText(messages.teachAi.ask.who)).toBeNull();
  });
});
