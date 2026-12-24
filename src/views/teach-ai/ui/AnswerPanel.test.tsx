import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntlProvider } from 'use-intl';

import messages from '../../../../messages/ko.json';
import { AnswerPanel, type AnswerPanelProps } from './AnswerPanel';

/** What a person's keys and focus do in the panel that writes a rule. */
function Panel(props: Partial<AnswerPanelProps>) {
  const [words, setWords] = useState(props.words ?? '');
  const [who, setWho] = useState<string | null>(null);
  return (
    <AnswerPanel
      subject="ask:tax"
      title="Tax?"
      placeholder=""
      signs={null}
      onKeep={async () => true}
      mayScroll={{ current: false }}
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
  it('takes the focus as it opens, but not from a field someone types in', () => {
    show({});
    expect(document.activeElement).toBe(answer());
    cleanup();
    show({}, <input autoFocus aria-label="case" />);
    expect(document.activeElement).toBe(screen.getByLabelText('case'));
    cleanup();
    // The field of a panel that closes is left already.
    show({}, <div inert><input autoFocus aria-label="closing" /></div>);
    expect(document.activeElement).toBe(answer());
  });

  it('keeps on Command+Enter only, with both fields filled and nothing being composed', () => {
    const onKeep = vi.fn(async () => true);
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
    const onDiffers = vi.fn(async () => true);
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
});
