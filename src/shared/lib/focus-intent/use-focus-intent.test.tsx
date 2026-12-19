import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFocusIntent } from './use-focus-intent';

/*
 * The promises a caller relies on: focus lands on what the state change renders, after that commit's
 * own effects, even when the target mounts a commit later; it never lands after the person's next
 * gesture; and the latest intent that lands wins. No case advances a clock: nothing waits on one.
 */

const scrolls: Element[] = [];
beforeEach(() => {
  scrolls.length = 0;
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) { scrolls.push(this); };
});
afterEach(() => {
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

function Reader() {
  const [open, setOpen] = useState(false);
  const intent = useFocusIntent();
  const reader = useRef<HTMLElement>(null);
  return <>
    <button type="button" onClick={() => { setOpen(true); intent.focus(reader, { scroll: { block: 'start' } }); }}>open</button>
    {open && <section ref={reader} tabIndex={-1} aria-label="reader" />}
  </>;
}

/** Stands in for a dialog whose own effect cleanup hands focus back to its opener on close. */
function ReturnsFocusOnClose({ to }: { to: () => HTMLElement | null }) {
  useEffect(() => () => to()?.focus(), [to]);
  return <div role="dialog" />;
}

function DialogOwner() {
  const [open, setOpen] = useState(true);
  const intent = useFocusIntent();
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={opener} type="button">opener</button>
    <h2 ref={heading} tabIndex={-1}>result</h2>
    {open && <ReturnsFocusOnClose to={() => opener.current} />}
    <button type="button" onClick={() => { setOpen(false); intent.focus(heading); }}>close</button>
  </>;
}

/** Its row mounts in a commit of its own, after the owner's, once an answer it reads arrives. */
function LateRow({ register }: { register: (element: HTMLElement | null) => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, []);
  return ready ? <button ref={register} type="button">late row</button> : null;
}

function LateOwner({ hold = false }: { hold?: boolean }) {
  const [shown, setShown] = useState(false);
  const intent = useFocusIntent();
  const other = useRef<HTMLButtonElement>(null);
  return <>
    <button type="button" onClick={() => { setShown(true); intent.focus('row'); }}>show</button>
    <button ref={other} type="button" onClick={() => { if (!hold) return; setShown(true); intent.focus('row'); intent.focus(other); }}>show and stay</button>
    {shown && <LateRow register={intent.target('row')} />}
  </>;
}

describe('useFocusIntent', () => {
  it('focuses the element the state change renders, in the same event', () => {
    render(<Reader />);
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    const reader = screen.getByRole('region', { name: 'reader' });
    expect(reader).toHaveFocus();
    expect(scrolls).toEqual([reader]);
  });

  it('lands after the effects of the commit, so a closing dialog does not take focus back', () => {
    render(<DialogOwner />);
    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    expect(screen.getByRole('heading', { name: 'result' })).toHaveFocus();
  });

  it('waits for a target that mounts in a later commit and lands from its ref callback', async () => {
    render(<LateOwner />);
    fireEvent.click(screen.getByRole('button', { name: 'show' }));
    expect(await screen.findByRole('button', { name: 'late row' })).toHaveFocus();
  });

  it('drops a waiting intent at the next gesture, so focus never moves after the person acts', () => {
    function Waiting() {
      const [shown, setShown] = useState(false);
      const intent = useFocusIntent();
      return <>
        <button type="button" onClick={() => intent.focus('row')}>ask</button>
        <button type="button" onClick={() => setShown(true)}>mount</button>
        {shown && <button ref={intent.target('row')} type="button">row</button>}
      </>;
    }
    render(<Waiting />);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    const mount = screen.getByRole('button', { name: 'mount' });
    mount.focus();
    fireEvent.keyDown(mount, { key: 'Enter' });
    fireEvent.click(mount);
    expect(mount).toHaveFocus();
  });

  it('lets the latest intent that lands supersede an earlier one still waiting', async () => {
    render(<LateOwner hold />);
    fireEvent.click(screen.getByRole('button', { name: 'show and stay' }));
    expect(await screen.findByRole('button', { name: 'late row' })).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'show and stay' })).toHaveFocus();
  });

  it('lands even when the state change it rides with changes nothing', () => {
    function Unchanged() {
      const [value, setValue] = useState('same');
      const intent = useFocusIntent();
      const field = useRef<HTMLInputElement>(null);
      return <>
        <input ref={field} aria-label="field" value={value} readOnly />
        <button type="button" onClick={() => { setValue('same'); intent.focus(field); }}>again</button>
      </>;
    }
    render(<Unchanged />);
    fireEvent.click(screen.getByRole('button', { name: 'again' }));
    expect(screen.getByRole('textbox', { name: 'field' })).toHaveFocus();
  });

  it('scrolls without taking focus, and runs a custom step after the commit', () => {
    function Steps() {
      const [rows, setRows] = useState(1);
      const intent = useFocusIntent();
      const list = useRef<HTMLUListElement>(null);
      const [seen, setSeen] = useState<number | null>(null);
      return <>
        <button type="button" onClick={() => {
          setRows(rows + 1);
          intent.scroll(() => list.current?.lastElementChild as HTMLElement | null, { block: 'nearest' });
          intent.step(() => { setSeen(list.current?.children.length ?? 0); return true; });
        }}>more</button>
        <ul ref={list}>{Array.from({ length: rows }, (_, index) => <li key={index}>row {index}</li>)}</ul>
        <output>{seen}</output>
      </>;
    }
    render(<Steps />);
    const more = screen.getByRole('button', { name: 'more' });
    more.focus();
    act(() => { fireEvent.click(more); });
    expect(more).toHaveFocus();
    expect(scrolls).toEqual([screen.getByText('row 1')]);
    expect(screen.getByRole('status').textContent).toBe('2');
  });

  it('runs intents in the order they were recorded across a page and its reader, not the order effects run', () => {
    const ran: string[] = [];
    function ReaderPart({ onOpen }: { onOpen: () => void }) {
      const intent = useFocusIntent();
      return <button type="button" onClick={() => { onOpen(); intent.step(() => { ran.push('reader scrolls to the passage'); return true; }); }}>read</button>;
    }
    function Page() {
      const [mode, setMode] = useState('summary');
      const intent = useFocusIntent();
      const open = () => { setMode('sources'); intent.step(() => { ran.push('page restores its scroll'); return true; }); };
      return <section aria-label={mode}><ReaderPart onOpen={open} /></section>;
    }
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'read' }));
    expect(ran).toEqual(['page restores its scroll', 'reader scrolls to the passage']);
  });

  it('forgets its intents when the owner unmounts', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    function Owner() {
      const intent = useFocusIntent();
      return <button type="button" onClick={() => intent.focus('never')}>ask</button>;
    }
    const view = render(<Owner />);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    view.unmount();
    expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function), true);
    remove.mockRestore();
  });
});
