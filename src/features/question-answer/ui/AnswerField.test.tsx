import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AnswerField, answerSendKey, type AnswerFieldProps } from './AnswerField';

function open(props: Partial<AnswerFieldProps> = {}) {
  const onSend = vi.fn();
  const pageKeys = vi.fn();
  function Screen() {
    const [value, setValue] = useState('Yes, once.');
    return (
      <div onKeyDown={(event) => pageKeys(event.key)}>
        <AnswerField value={value} onChange={setValue} onSend={onSend} canSend label="Answer" placeholder="Write it" size="page" {...props} />
      </div>
    );
  }
  render(<Screen />);
  return { onSend, pageKeys, field: screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Answer' }) };
}

/** Whether the key keeps its own effect in the field. */
const press = (field: HTMLElement, init: KeyboardEventInit) => fireEvent.keyDown(field, init);

describe.each([
  { system: 'a Mac', platform: 'MacIntel', command: { metaKey: true }, other: { ctrlKey: true }, said: { mark: '⌘↵', aria: 'Meta+Enter' } },
  { system: 'Windows', platform: 'Win32', command: { ctrlKey: true }, other: { metaKey: true }, said: { mark: 'Ctrl+↵', aria: 'Control+Enter' } },
])('AnswerField on $system', ({ platform, command, other, said }) => {
  const COMMAND_ENTER = { key: 'Enter', ...command };

  beforeEach(() => void vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform));
  afterEach(() => vi.restoreAllMocks());

  it('names the key that sends', () => {
    expect(answerSendKey()).toEqual(said);
  });

  it('sends once on the command key plus Enter, and not again while the keys are held', () => {
    const { field, onSend } = open();
    expect(press(field, COMMAND_ENTER)).toBe(false);
    expect(press(field, { ...COMMAND_ENTER, repeat: true })).toBe(false);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('breaks the line on Enter and on a held Enter, and sends nothing', () => {
    const { field, onSend } = open();
    expect(press(field, { key: 'Enter' })).toBe(true);
    expect(press(field, { key: 'Enter' })).toBe(true);
    expect(press(field, { key: 'Enter', repeat: true })).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('breaks no line for an Enter still held from the row that opened it', () => {
    const { field, onSend } = open({ focusOnMount: true });
    expect(press(field, { key: 'Enter', repeat: true })).toBe(false);
    expect(press(field, { key: 'Enter' })).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });

  it.each([
    ['composing', { ...COMMAND_ENTER, isComposing: true }],
    ['handing the key to the input method', { ...COMMAND_ENTER, keyCode: 229 }],
  ])('sends nothing while %s', (_state, init) => {
    const { field, onSend } = open();
    expect(press(field, init)).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });

  it.each([
    ["the other system's key", { key: 'Enter', ...other }],
    ['both keys', { ...COMMAND_ENTER, ...other }],
    ['the command key and Shift', { ...COMMAND_ENTER, shiftKey: true }],
    ['the command key and Option', { ...COMMAND_ENTER, altKey: true }],
  ])('sends nothing on Enter with %s', (_keys, init) => {
    const { field, onSend } = open();
    press(field, init);
    expect(onSend).not.toHaveBeenCalled();
  });

  it.each([{ canSend: false }, { disabled: true }])('sends nothing with %o', (props) => {
    const { field, onSend } = open(props);
    press(field, COMMAND_ENTER);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('leaves on Escape with the text kept and no other surface told', () => {
    const onLeave = vi.fn();
    const { field, pageKeys } = open({ onLeave });
    press(field, { key: 'Escape' });
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(field.value).toBe('Yes, once.');
    expect(pageKeys).not.toHaveBeenCalled();
  });

  it('gives the focus up on Escape without a place to go, and keeps it while composing', () => {
    const { field } = open({ focusOnMount: true });
    press(field, { key: 'Escape', isComposing: true });
    expect(field).toHaveFocus();
    press(field, { key: 'Escape' });
    expect(field).not.toHaveFocus();
  });

  it('puts the cursor after a kept answer', () => {
    const { field } = open({ focusOnMount: true });
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe('Yes, once.'.length);
  });
});
