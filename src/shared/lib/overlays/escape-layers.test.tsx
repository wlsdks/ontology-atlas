import { useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { answerEscapeInLayer, keepEscapeForTheLayer, useEscapeLayer, useScreenEscape } from './escape-layers';

function Layer({ name, open = true, answer, inert }: { name: string; open?: boolean; answer: () => boolean | void; inert?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEscapeLayer({ open, onEscape: answer, within: [ref] });
  return (
    <div ref={ref} inert={inert}>
      <button type="button">{name}</button>
    </div>
  );
}

function Screen({ answer, children }: { answer: () => boolean | void; children?: React.ReactNode }) {
  useScreenEscape(true, answer);
  return <main><button type="button">page</button>{children}</main>;
}

const press = (target: Element | Window = window, init: KeyboardEventInit = {}) => fireEvent.keyDown(target, { key: 'Escape', ...init });

describe('one Escape, one answer', () => {
  it('goes to the layer opened last, whichever mounted first, then to the next one, then to the screen', () => {
    const heard: string[] = [];
    const shown = (sheet: boolean, menu: boolean) => (
      <Screen answer={() => void heard.push('screen')}>
        <Layer name="menu" open={menu} answer={() => void heard.push('menu')} />
        <Layer name="sheet" open={sheet} answer={() => void heard.push('sheet')} />
      </Screen>
    );
    const view = render(shown(false, false));
    view.rerender(shown(true, false));
    view.rerender(shown(true, true));
    press();
    view.rerender(shown(true, false));
    press();
    view.rerender(shown(false, false));
    press();
    expect(heard).toEqual(['menu', 'sheet', 'screen']);
  });

  it('answers a screen registered after an open layer only once the layer closes', () => {
    const layer = vi.fn();
    const late = vi.fn();
    const view = render(<Layer name="menu" answer={layer} />);
    view.rerender(<><Layer name="menu" answer={layer} /><Screen answer={late} /></>);
    press();
    expect(layer).toHaveBeenCalledTimes(1);
    expect(late).not.toHaveBeenCalled();
  });

  it('passes a press the front layer leaves to what is behind', () => {
    const behind = vi.fn();
    render(<><Layer name="sheet" answer={behind} /><Layer name="column" answer={() => false} /></>);
    press(screen.getByText('column'));
    expect(behind).toHaveBeenCalledTimes(1);
  });

  it('lets a control inside the layer cancel something of its own first', () => {
    const close = vi.fn();
    function FieldLayer() {
      const ref = useRef<HTMLDivElement | null>(null);
      const [editing, setEditing] = useState(true);
      useEscapeLayer({ open: true, onEscape: close, within: [ref] });
      const cancelEdit = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || !editing) return;
        event.preventDefault();
        setEditing(false);
      };
      return <div ref={ref}><input aria-label="name" onKeyDown={cancelEdit} /></div>;
    }
    render(<FieldLayer />);
    press(screen.getByLabelText('name'));
    expect(close).not.toHaveBeenCalled();
    press(screen.getByLabelText('name'));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('takes a press that starts on the page behind before the page hears it', () => {
    const close = vi.fn();
    const rowHears = vi.fn();
    render(<><button type="button" onKeyDown={rowHears}>row</button><Layer name="menu" answer={close} /></>);
    press(screen.getByText('row'));
    expect(close).toHaveBeenCalledTimes(1);
    expect(rowHears).not.toHaveBeenCalled();
  });

  it('keeps the press from the component a dialog is drawn in, through its portal', () => {
    const pageHears = vi.fn();
    const close = vi.fn();
    function Sheet() {
      const ref = useRef<HTMLDivElement | null>(null);
      useEscapeLayer({ open: true, onEscape: close, within: [ref] });
      return createPortal(<div ref={ref} onKeyDown={answerEscapeInLayer}><button type="button">save</button></div>, document.body);
    }
    render(<section onKeyDown={pageHears}><Sheet /></section>);
    press(screen.getByText('save'));
    expect(close).toHaveBeenCalledTimes(1);
    expect(pageHears).not.toHaveBeenCalled();
  });

  it('answers a press that only hid a hint, and leaves one a control used', () => {
    const close = vi.fn();
    render(<Layer name="menu" answer={close} />);
    const control = screen.getByText('menu');
    let hidesHint = true;
    control.addEventListener('keydown', (event) => {
      event.preventDefault();
      if (hidesHint) keepEscapeForTheLayer(event);
    });
    press(control);
    expect(close).toHaveBeenCalledTimes(1);
    hidesHint = false;
    press(control);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('leaves the key that cancels a half-typed character to the input method', () => {
    const close = vi.fn();
    render(<Screen answer={close}><Layer name="menu" answer={close} /></Screen>);
    press(screen.getByText('menu'), { isComposing: true });
    expect(close).not.toHaveBeenCalled();
  });

  it('does not answer for a panel put away with its state kept', () => {
    const hidden = vi.fn();
    const page = vi.fn();
    render(<Screen answer={page}><Layer name="conversation" inert answer={hidden} /></Screen>);
    press();
    expect(hidden).not.toHaveBeenCalled();
    expect(page).toHaveBeenCalledTimes(1);
  });

  it('calls the answer of the latest render without moving the layer to the front', () => {
    const first = vi.fn();
    const second = vi.fn();
    const front = vi.fn();
    const view = render(<><Layer name="sheet" answer={first} /><Layer name="menu" answer={front} /></>);
    view.rerender(<><Layer name="sheet" answer={second} /><Layer name="menu" answer={front} /></>);
    act(() => void press());
    expect(front).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    view.rerender(<><Layer name="sheet" answer={second} /></>);
    press();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
