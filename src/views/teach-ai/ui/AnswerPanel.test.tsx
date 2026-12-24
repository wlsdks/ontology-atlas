import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntlProvider } from 'use-intl';

import messages from '../../../../messages/ko.json';
import { AnswerPanel, type AnswerPanelProps } from './AnswerPanel';

/** What a person's keys and focus do in the panel that writes a rule. */
function Panel(props: Partial<AnswerPanelProps>) {
  const [words, setWords] = useState(props.words ?? '');
  const [who, setWho] = useState('');
  return (
    <AnswerPanel
      subject="ask:tax"
      title="Tax?"
      placeholder=""
      signs={null}
      onKeep={async () => null}
      leads
      {...props}
      words={words}
      onWords={setWords}
      who={who}
      onWho={setWho}
    />
  );
}
const show = (props: Partial<AnswerPanelProps>, before = null as React.ReactNode) => render(
  <IntlProvider locale="ko" messages={{ teachAi: messages.teachAi }}>{before}<Panel {...props} /></IntlProvider>,
);
const answer = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Tax?' });
const commandEnter = { key: 'Enter', metaKey: true };

afterEach(cleanup);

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
    expect(onKeep.mock.calls).toEqual([['included', 'Owner']]);
  });

  it('asks who decided before it keeps that it differs', () => {
    const onDiffers = vi.fn(async () => null);
    show({ onDiffers });
    const [, name] = screen.getAllByRole('textbox');
    const [, differs] = screen.getAllByRole('button');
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
    expect(onDiffers).toHaveBeenCalledExactlyOnceWith(`${differs}\nby the season`, 'Owner', 'by the season');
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
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('Tax is in', 'Someone');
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
    expect(onDiffers).toHaveBeenCalledWith(words, 'Owner', words);
  });
});
