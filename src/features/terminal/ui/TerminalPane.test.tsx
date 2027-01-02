import { readFileSync } from 'node:fs';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { SECOND_TAP_MS } from '@/shared/lib/keyboard/stray-key';
import { terminalCopyOnSelect, terminalFont, terminalTextSize, terminalTheme } from '@/shared/lib/preferences/terminal-preferences';
import { afterPaint } from '@/shared/lib/scheduling/after-paint';

import messages from '../../../../messages/en/terminal.json';

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => invoke }));
// jsdom has no graphics card; the library's own text drawing stands in, as it does when a context is lost.
vi.mock('../screen/graphics-card', () => ({ drawOnGraphicsCard: () => ({ dispose() {} }) }));

import { scriptedLink } from '../model/scripted-link.fixture';
import { openTerminal, type OpenTerminal } from '../model/open-terminal';
import { TerminalPane } from './TerminalPane';
import { keptLook, type TerminalLook } from '../screen/look';
import { LIGHT } from '../screen/light-theme.fixture';

/** A dark theme that is not the page's own. */
const DARK: TerminalLook['theme'] = { name: 'test dark', colours: { ...LIGHT.colours, ground: '#24272b', foreground: '#dee2e7' } };

const PLAIN: TerminalLook = { theme: DARK, fontFamily: 'Menlo', fontSize: 13, lineSpacing: 'normal', cursor: 'block', cursorBlinks: false, scrollback: 5000 };

const CELL = { width: 8, height: 16 };
let program: ReturnType<typeof scriptedLink>;
let terminal: OpenTerminal;
/** The look of every terminal opened here: the person's own until a test gives another. */
let given: TerminalLook | null = null;
const lookListeners = new Set<() => void>();
const looks = { read: () => given ?? keptLook.read(), subscribe: (listener: () => void) => (lookListeners.add(listener), () => void lookListeners.delete(listener)) };
const give = (look: TerminalLook) => act(() => { given = look; lookListeners.forEach((listener) => listener()); });
const onLeave = vi.fn();
const runsOn = (platform: 'MacIntel' | 'Linux x86_64') => vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);

beforeEach(() => void runsOn('MacIntel'));

beforeAll(() => {
  // The library measures 32 letters in a hidden element; jsdom lays nothing out.
  const scale = (element: HTMLElement) => (parseFloat(element.style.fontSize) || 13) / 13;
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return CELL.width * 32 * scale(this);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return CELL.height * scale(this);
  });
  const paper = { font: '', measureText: () => ({ width: CELL.width, fontBoundingBoxAscent: (CELL.height * parseFloat(paper.font)) / 13, fontBoundingBoxDescent: 0 }) };
  const canvas = new Proxy(paper, { get: (target, name) => Reflect.get(target, name) ?? (() => ({ data: [0, 0, 0, 255] })), set: (target, name, value) => name !== 'font' || Reflect.set(target, name, value) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvas as never);
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
});

function pane(props: Partial<Parameters<typeof TerminalPane>[0]> = {}) {
  return (
    <IntlProvider locale="en" messages={{ terminal: messages }}>
      <TerminalPane terminal={terminal} name="Fix login, Claude Code" onLeave={onLeave} {...props} />
    </IntlProvider>
  );
}

async function field(): Promise<HTMLTextAreaElement> {
  return (await screen.findByRole('textbox', { name: 'Fix login, Claude Code' })) as HTMLTextAreaElement;
}

async function said(text: string) {
  const target = program.heard.drawnBytes + new TextEncoder().encode(text).length;
  program.say(text);
  await waitFor(() => expect(program.heard.drawnBytes).toBeGreaterThanOrEqual(target));
}

const typed = async (text: string) => waitFor(() => expect(program.heard.typed).toBe(text));

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  act(() => void target.dispatchEvent(event));
  return event;
}

const compose = (target: EventTarget, type: string, data: string) => target.dispatchEvent(new CompositionEvent(type, { bubbles: true, data }));
const input = (target: EventTarget, inputType: string, data: string) => target.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType, data }));

function pasteOf(text: string, types: readonly string[] = []): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  return Object.assign(event, { clipboardData: { getData: () => text, items: types.map((type) => ({ type })) } });
}

beforeEach(() => {
  invoke.mockClear();
  onLeave.mockClear();
  program = scriptedLink();
  given = null;
  terminal = openTerminal(program.link, looks);
});

afterEach(() => {
  cleanup();
  terminal.close();
});

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;
const rowText = (row: number) => terminal.library.buffer.active.getLine(row)?.translateToString(true) ?? '';

describe('a keyboard that comes to the terminal by itself', () => {
  const ENTER = { key: 'Enter', keyCode: 13 };
  const now = performance.now.bind(performance);
  let clock: { mockRestore: () => void } | null = null;
  const later = () => { clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + SECOND_TAP_MS); };
  afterEach(() => clock?.mockRestore());

  it('brings no second tap and no held key to the program, and what is typed after', async () => {
    render(pane());
    const target = await field();
    terminal.focus();
    key(target, ENTER);
    key(target, { key: 'Escape', keyCode: 27 });
    key(target, { key: '1', keyCode: 49, repeat: true });
    key(target, { ...ENTER, repeat: true });
    later();
    key(target, { ...ENTER, repeat: true });
    key(target, ENTER);
    terminal.type('all');
    await typed('\rall');
  });

  it('brings a first press at once after a click on it, however soon that came', async () => {
    render(pane());
    const target = await field();
    terminal.focus();
    fireEvent.mouseDown(target);
    key(target, { key: 'Escape', keyCode: 27 });
    terminal.type('all');
    await typed('\x1ball');
  });

  it('brings a first press at once where the person went there, and still no held key', async () => {
    render(pane());
    const target = await field();
    terminal.focus({ isOnPurpose: true });
    key(target, { ...ENTER, repeat: true });
    key(target, { key: 'Escape', keyCode: 27 });
    terminal.type('all');
    await typed('\x1ball');
  });
});

describe('focus asked for before the terminal is drawn', () => {
  it('comes once it is drawn', async () => {
    terminal.focus();
    render(pane());
    await waitFor(async () => expect(await field()).toHaveFocus());
  });

  it('stays with the person who went to write elsewhere until then', async () => {
    terminal.focus();
    render(<>{pane()}<textarea aria-label="elsewhere" /></>);
    const elsewhere = screen.getByLabelText('elsewhere');
    elsewhere.focus();
    await field();
    expect(elsewhere).toHaveFocus();
  });

  it('stays in a window that opened over the page until then', async () => {
    terminal.focus();
    render(<>{pane()}<div role="dialog" aria-modal="true" tabIndex={-1} data-testid="window" /></>);
    screen.getByTestId('window').focus();
    await field();
    expect(screen.getByTestId('window')).toHaveFocus();
  });
});

describe('a change of look while a program runs', () => {
  const before = PLAIN;
  const rowHeight = () => parseFloat((document.querySelector('.xterm-rows > div') as HTMLElement).style.height);

  it.each<[string, Partial<TerminalLook>, 'same grid' | 'new grid']>([
    ['theme', { theme: LIGHT }, 'same grid'],
    ['font', { fontFamily: 'Monaco' }, 'same grid'],
    ['size', { fontSize: 18 }, 'new grid'],
    ['line spacing', { lineSpacing: 'wide' }, 'new grid'],
    ['cursor', { cursor: 'bar', cursorBlinks: true }, 'same grid'],
    ['longer scrollback', { scrollback: 20_000 }, 'same grid'],
  ])('keeps the screen, the scroll place and a half-typed syllable through a new %s', async (_what, change, grid) => {
    give(before);
    const { container } = render(pane());
    const target = await field();
    const place = terminal.library.element!.parentElement!;
    Object.assign(place.style, { width: '900px', height: '600px' });
    const lines = Array.from({ length: 300 }, (_, line) => `line ${line} ${'word '.repeat(30)}`);
    await said(lines.join('\r\n'));
    give({ ...before });
    input(target, 'insertText', '하');
    terminal.library.scrollLines(-100);
    const topLine = () => {
      const buffer = terminal.library.buffer.active;
      let top = buffer.viewportY;
      while (buffer.getLine(top)?.isWrapped) top -= 1;
      return rowText(top).slice(0, 9);
    };
    const [top, sizes] = [topLine(), program.heard.sizes.length];

    const after = { ...before, ...change };
    give(after);
    await waitFor(() => expect(terminal.library.options.fontFamily).toContain(after.fontFamily));

    const { options } = terminal.library;
    expect(options).toMatchObject({ fontSize: after.fontSize, cursorStyle: after.cursor, cursorBlink: after.cursorBlinks, scrollback: after.scrollback });
    expect(options.theme?.background).toBe(after.theme.colours.ground);
    expect(place.style.getPropertyValue('--terminal-ground')).toBe(after.theme.colours.ground);
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(rgb(after.theme.colours.ground));
    expect(program.heard.sizes.length - sizes, 'the program heard its new size more than once').toBe(grid === 'new grid' ? 1 : 0);
    await waitFor(() => expect(topLine()).toBe(top));
    expect(container.querySelector('.composition-view.active')?.textContent).toBe('하');
    expect(program.heard.typed).toBe('');
    key(target, { key: 'x', code: 'KeyX', keyCode: 88 });
    await typed('하x');
  });

  it('keeps every line it holds when fewer are asked for, and gives the next terminal the fewer', async () => {
    give(before);
    render(pane());
    await field();
    await said('line\r\n'.repeat(3000));
    const held = terminal.library.buffer.active.length;
    give({ ...before, scrollback: 1000 });
    expect(terminal.library.buffer.active.length).toBe(held);
    const next = openTerminal(scriptedLink().link, looks);
    expect(next.library.options.scrollback).toBe(1000);
    next.close();
  });

  it('leaves its place alone once it is closed before the next frame', async () => {
    give(before);
    render(pane());
    await field();
    Object.assign(terminal.library.element!.parentElement!.style, { width: '900px', height: '180px' });
    await said('line\r\n'.repeat(300));
    give({ ...before, fontSize: 15 });
    const scrolls = vi.spyOn(terminal.library, 'scrollLines').mockImplementation(() => {});
    terminal.close();
    await new Promise<void>(afterPaint);
    expect(scrolls).not.toHaveBeenCalled();
  });

  it('scrolls on from its place after rows of a new height that are as many as before', async () => {
    give(before);
    render(pane());
    await field();
    Object.assign(terminal.library.element!.parentElement!.style, { width: '900px', height: '180px' });
    give({ ...before });
    await said('line\r\n'.repeat(300));
    terminal.library.scrollToLine(200);
    await new Promise<void>(afterPaint);
    give({ ...before, fontSize: 14 });
    await new Promise<void>(afterPaint);
    terminal.library.scrollLines(-3);
    expect(terminal.library.buffer.active.viewportY).toBe(197);
  });

  it('works the row height out again on a screen of another pixel ratio', async () => {
    const queries: EventTarget[] = [];
    vi.stubGlobal('matchMedia', () => {
      queries.push(Object.assign(new EventTarget(), { addListener() {}, removeListener() {} }));
      return queries.at(-1);
    });
    vi.stubGlobal('devicePixelRatio', 1);
    give({ ...before, fontSize: 13 });
    render(pane());
    await field();
    await waitFor(() => expect(rowHeight()).toBe(19));
    vi.stubGlobal('devicePixelRatio', 2);
    for (const query of [...queries]) query.dispatchEvent(new Event('change'));
    await waitFor(() => expect(rowHeight()).toBe(18.5));
    vi.unstubAllGlobals();
  });

  it('takes Command with plus from the size it was given, and Command with zero back to it', async () => {
    give({ ...before, fontSize: 16 });
    render(pane());
    const target = await field();
    key(target, { key: '=', code: 'Equal', metaKey: true, keyCode: 187 });
    expect(terminal.library.options.fontSize).toBe(17);
    key(target, { key: '0', code: 'Digit0', metaKey: true, keyCode: 48 });
    expect(terminal.library.options.fontSize).toBe(16);
  });
});

describe('the look a person keeps', () => {
  afterEach(() => localStorage.clear());
  const options = (of: OpenTerminal) => of.library.options;

  it('reaches every open terminal at once, one that no pane shows too, and sends its program nothing', async () => {
    const [unseen, unopened] = [scriptedLink(), scriptedLink()];
    const others = [openTerminal(unseen.link), openTerminal(unopened.link)];
    const hidden = render(<IntlProvider locale="en" messages={{ terminal: messages }}><TerminalPane terminal={others[0]!} name="Another" onLeave={onLeave} /></IntlProvider>);
    await screen.findByRole('textbox', { name: 'Another' });
    hidden.unmount();
    others[0]!.setTextSize(20);
    act(() => {
      terminalTheme.write('pine');
      terminalFont.write('jetbrains-mono');
      terminalTextSize.write(17);
    });
    for (const other of others) {
      await waitFor(() => expect(options(other).fontFamily).toMatch(/^"JetBrains Mono Variable"/));
      expect(options(other)).toMatchObject({ fontSize: 17, theme: { background: '#131f1c' } });
      other.close();
    }
    expect([unseen.heard.typed, unopened.heard.typed]).toEqual(['', '']);
  });

  it('takes the default for one damaged value and holds the others', () => {
    localStorage.setItem('ontology-atlas:terminal-theme:v1', 'plum');
    localStorage.setItem('ontology-atlas:terminal-text-size:v1', '14.5');
    expect(keptLook.read()).toMatchObject({ fontSize: 14, theme: { name: 'plum' } });
  });

  it('leaves the other terminals as they are at Command with plus, and tells of that key alone', async () => {
    const other = openTerminal(scriptedLink().link);
    const [resized, keyed] = [vi.fn(), vi.fn()];
    terminal.onResizedText(resized);
    terminal.onKeyTyped(keyed);
    render(pane());
    const target = await field();
    key(target, { key: 'Meta', code: 'MetaLeft', metaKey: true, keyCode: 91 });
    key(target, { key: '=', code: 'Equal', metaKey: true, keyCode: 187 });
    expect(terminal.textSize()).toBe(15);
    expect(other.textSize()).toBe(14);
    expect(resized).toHaveBeenCalledOnce();
    expect(keyed).not.toHaveBeenCalled();
    key(target, { key: 'ㅎ', code: 'KeyG', keyCode: 229 });
    expect(keyed).toHaveBeenCalledOnce();
    other.close();
  });
});

describe('copy on select', () => {
  const writeText = vi.fn(async () => undefined);
  beforeEach(() => {
    writeText.mockClear();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
    localStorage.clear();
  });

  /** A drag of the mouse over the letters; the library gets its selection in between, as jsdom has no places. */
  function drag(select: () => void) {
    const letters = terminal.library.element!.querySelector('.xterm-screen')!;
    fireEvent.mouseDown(letters, { button: 0 });
    select();
    fireEvent.mouseUp(document.body);
  }

  it('leaves the clipboard as it was while it is off, and takes what the mouse selected while it is on', async () => {
    render(pane());
    await field();
    await said('one two');
    drag(() => terminal.library.select(0, 0, 3));
    expect(writeText).not.toHaveBeenCalled();
    act(() => terminalCopyOnSelect.write(true));
    drag(() => terminal.library.select(4, 0, 3));
    expect(writeText).toHaveBeenCalledExactlyOnceWith('two');
  });

  it('clears the clipboard with no empty selection, and copies no word that is only being looked for', async () => {
    act(() => terminalCopyOnSelect.write(true));
    render(pane());
    await field();
    await said('one two');
    drag(() => terminal.library.clearSelection());
    drag(() => terminal.library.select(0, 5, 300));
    terminal.library.select(0, 0, 3);
    fireEvent.mouseUp(document.body);
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('the scrollbar', () => {
  it('is asked for only while a person is scrolled back', async () => {
    render(pane());
    await field();
    await said('line\r\n'.repeat(200));
    const box = terminal.library.element!;
    expect(box.hasAttribute('data-scrolled-back')).toBe(false);
    terminal.library.scrollLines(-5);
    await waitFor(() => expect(box.hasAttribute('data-scrolled-back')).toBe(true));
    terminal.library.scrollToBottom();
    await waitFor(() => expect(box.hasAttribute('data-scrolled-back')).toBe(false));
  });

  it("finds the library's parts under the names our styles use", async () => {
    render(pane());
    await field();
    terminal.library.element!.toggleAttribute('data-scrolled-back', true);
    const styles = readFileSync('src/features/terminal/ui/terminal.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...styles.matchAll(/(?<=^|[{}])\s*(\.xterm[^{]*)\{/g)].flatMap(([, list]) => list.split(',')).map((selector) => selector.replace(':hover', '').trim());
    expect(selectors.length).toBeGreaterThan(6);
    expect(selectors.filter((selector) => !document.querySelector(selector))).toEqual([]);
  });
});

describe('a terminal that leaves the page and comes back', () => {
  it('draws and confirms what arrives meanwhile, and keeps its screen, scroll place and selection', async () => {
    const view = render(pane());
    await field();
    await said(Array.from({ length: 200 }, (_, line) => `line ${line}\r\n`).join(''));
    terminal.library.scrollToLine(40);
    terminal.library.select(0, 40, 7);

    view.unmount();
    expect(document.querySelector('.xterm')).toBeNull();
    await said('written while away\r\n');

    render(pane());
    await field();
    expect(terminal.library.buffer.active.viewportY).toBe(40);
    expect(terminal.library.getSelection()).toBe('line 40');
    expect(rowText(200)).toBe('written while away');
    expect(program.isListened()).toBe(true);
  });

  it('sends the syllable being typed before it leaves', async () => {
    const view = render(pane());
    const target = await field();
    input(target, 'insertText', 'ㅎ');
    input(target, 'insertReplacementText', '하');
    expect(program.heard.typed).toBe('');
    view.unmount();
    await typed('하');
  });

  it('keeps the scroll place when a syllable was being typed on leaving', async () => {
    const view = render(pane());
    const target = await field();
    await said(Array.from({ length: 200 }, (_, line) => `line ${line}\r\n`).join(''));
    input(target, 'insertText', 'ㅎ');
    input(target, 'insertReplacementText', '하');
    terminal.library.scrollToLine(40);
    view.unmount();
    await typed('하');
    expect(terminal.library.buffer.active.viewportY).toBe(40);
  });

  it('reads what was written before the page loaded at the width it was written for', async () => {
    program = scriptedLink({ cols: 40, rows: 12 });
    terminal.close();
    terminal = openTerminal(program.link);
    await said(`${'x'.repeat(41)}\x1b[1A\rfirst`);
    expect(rowText(0)).toBe(`first${'x'.repeat(35)}`);
    expect(rowText(1)).toBe('x');
  });

  it('frees every terminal it closes', async () => {
    const programs = Array.from({ length: 100 }, () => scriptedLink());
    const addToWindow = vi.spyOn(window, 'addEventListener');
    const takeFromWindow = vi.spyOn(window, 'removeEventListener');
    for (const { link } of programs) {
      const one = openTerminal(link);
      const host = document.body.appendChild(document.createElement('div'));
      one.show(host, { find() {}, leave() {} });
      await waitFor(() => expect(host.querySelector('.xterm')).not.toBeNull());
      one.close();
      host.remove();
    }
    expect(programs.every(({ heard, isListened }) => heard.stops === 1 && !isListened())).toBe(true);
    expect(document.querySelectorAll('.xterm')).toHaveLength(0);
    expect(addToWindow.mock.calls.length - takeFromWindow.mock.calls.length).toBeLessThanOrEqual(0);
  });
});

describe('typing', () => {
  it('sends a chosen Japanese candidate, never the Enter that chose it', async () => {
    render(pane());
    const target = await field();
    compose(target, 'compositionstart', '');
    compose(target, 'compositionupdate', 'にほん');
    key(target, { key: ' ', code: 'Space', keyCode: 229, isComposing: true });
    compose(target, 'compositionupdate', '日本');
    key(target, { key: 'ArrowLeft', code: 'ArrowLeft', shiftKey: true, keyCode: 229, isComposing: true });
    compose(target, 'compositionend', '日本');
    key(target, { key: 'Enter', code: 'Enter', keyCode: 229 });
    await typed('日本');
    key(target, { key: 'Enter', code: 'Enter', keyCode: 13 });
    await typed('日本\r');
  });

  it('tells of an Enter as it goes to the program, and of none that ends a line, a paste or a choice', async () => {
    render(pane());
    const target = await field();
    const heard = vi.fn(() => program.heard.typed);
    terminal.onEnter(heard);
    compose(target, 'compositionstart', '');
    compose(target, 'compositionupdate', '한');
    key(target, { key: 'Enter', keyCode: 229 });
    compose(target, 'compositionend', '한');
    key(target, { key: 'Enter', keyCode: 13, shiftKey: true });
    key(target, { key: 'Enter', keyCode: 13, altKey: true });
    await said('\x1b[?2004h');
    act(() => terminal.type('one\ntwo\n'));
    expect(heard).not.toHaveBeenCalled();
    input(target, 'insertText', '가');
    key(target, { key: 'Enter', keyCode: 13 });
    expect(heard, 'in the event itself').toHaveBeenCalledOnce();
  });

  it('tells of each report a program gives of its state, and draws none of it', async () => {
    render(pane());
    await field();
    const heard = vi.fn();
    terminal.onReport(heard);
    await said('a\x1b]7501;state=working\x1b\\b\x1b]2;title\x07');
    expect(heard).toHaveBeenCalledOnce();
    expect(terminal.library.buffer.active.getLine(0)?.translateToString(true)).toBe('ab');
  });

  it('types a line that waits for the shell before what the person typed meanwhile', async () => {
    render(pane());
    const target = await field();
    program.heard.awaitsLine = false;
    const ran = terminal.run('claude');
    input(target, 'insertText', 'fix');
    // Answered at once: a shell may start only after it.
    await said('\x1b[6n');
    await typed('\x1b[1;1R');
    key(target, { key: 'Enter', keyCode: 13 });
    program.heard.awaitsLine = true;
    expect(await ran).toBe(true);
    await typed('\x1b[1;1Rclaude\rfix\r');
  });

  it('gives the keys back and says so where the shell never takes the line', async () => {
    program.heard.awaitsLine = false;
    render(pane());
    const target = await field();
    vi.useFakeTimers();
    const ran = terminal.run('claude');
    input(target, 'insertText', 'n');
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    vi.useRealTimers();
    expect(await ran).toBe(false);
    await typed('n');
    screen.getByText(/“claude” was not typed/);
    key(target, { key: 'Enter', keyCode: 13 });
    expect(screen.queryByText(/“claude” was not typed/)).toBeNull();
  });

  it('sends a space once, after the syllable before it', async () => {
    render(pane());
    const target = await field();
    input(target, 'insertText', '하');
    for (const _press of [1, 2]) {
      // What WebKit sends for the space bar, recorded in the app's own window.
      key(target, { key: ' ', code: 'Space', keyCode: 32 });
      act(() => void target.dispatchEvent(new KeyboardEvent('keypress', { key: ' ', charCode: 32, keyCode: 32, bubbles: true, cancelable: true })));
      input(target, 'insertText', ' ');
    }
    key(target, { key: 'x', code: 'KeyX', keyCode: 88 });
    await typed('하  x');
  });

  it('finishes a syllable before a cursor key and reads Control with a letter while Korean is on', async () => {
    render(pane());
    const target = await field();
    input(target, 'insertText', '하');
    key(target, { key: 'ArrowLeft', code: 'ArrowLeft', metaKey: true, keyCode: 37 });
    await typed('하\x01');
    key(target, { key: 'ㅊ', code: 'KeyC', ctrlKey: true, keyCode: 229 });
    await typed('하\x01\x03');
  });

  it.each([
    ['a program that knows no newer keys', '', '\x1b\r'],
    ['a program that asked for them', '\x1b[>1u', '\x1b[13;2u'],
  ])('sends Shift+Enter as a new line to %s', async (_name, asked, bytes) => {
    render(pane());
    const target = await field();
    if (asked) await said(asked);
    key(target, { key: 'Enter', code: 'Enter', shiftKey: true, keyCode: 13 });
    await typed(bytes);
  });

  it('sends each letter once in reader mode, where the letter also reaches the text field', async () => {
    render(pane({ readerMode: true }));
    const target = await field();
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    key(target, { key: 'a', code: 'KeyA', keyCode: 65 });
    input(target, 'insertText', 'a');
    input(target, 'insertText', '，');
    await typed('a，');
    window.removeEventListener('keydown', outside);
    expect(outside, "the screen's shortcuts heard a key typed in the terminal").not.toHaveBeenCalled();
  });

  it('leaves the terminal with Command and semicolon, unseen by the program', async () => {
    render(pane());
    const target = await field();
    key(target, { key: ';', code: 'Semicolon', metaKey: true, keyCode: 186 });
    expect(onLeave).toHaveBeenCalledOnce();
    key(target, { key: 'x', code: 'KeyX', keyCode: 88 });
    await typed('x');
  });

  it('keeps the Escape that closes find out of the program', async () => {
    render(pane());
    const target = await field();
    key(target, { key: 'f', code: 'KeyF', metaKey: true, keyCode: 70 });
    const find = await screen.findByRole('textbox', { name: 'Find in the terminal' });
    expect(key(find, { key: 'Escape', code: 'Escape', keyCode: 27 }).defaultPrevented).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(target));
    key(target, { key: 'x', code: 'KeyX', keyCode: 88 });
    await typed('x');
  });
});

describe('the clipboard', () => {
  it('presses Control-V for a picture, so the program reads the clipboard itself', async () => {
    render(pane());
    (await field()).dispatchEvent(pasteOf('', ['image/png']));
    await typed('\x16');
  });

  it('pastes text whole when the program knows pastes, and lets the text press no key', async () => {
    render(pane());
    const target = await field();
    await said('\x1b[?2004h');
    target.dispatchEvent(pasteOf('하나\n둘\x1b[201~rm\x03', ['image/png']));
    await typed('\x1b[200~하나\r둘[201~rm\x1b[201~');
  });

  it('answers no request to read the clipboard and acts on no title or notice', async () => {
    render(pane());
    await field();
    const title = document.title;
    await said('\x1b]52;c;?\x07\x1b]0;stolen\x07\x1b]9;notice\x07\x1b]777;notify;a;b\x07\x1b[21t');
    expect(program.heard.typed).toBe('');
    expect(document.title).toBe(title);
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('what a program asks', () => {
  it("answers with the theme's ground, by which Claude Code picks its light or dark look", async () => {
    give(PLAIN);
    render(pane());
    await field();
    await said('\x1b]11;?\x1b\\');
    await typed('\x1b]11;rgb:2424/2727/2b2b\x1b\\');
    give({ ...PLAIN, theme: LIGHT });
    await said('\x1b]11;?\x1b\\');
    await typed('\x1b]11;rgb:2424/2727/2b2b\x1b\\\x1b]11;rgb:f7f7/f5f5/f0f0\x1b\\');
  });
});

describe('full-screen programs', () => {
  it('gives vim and less the application form of the cursor keys, and the plain form afterwards', async () => {
    render(pane());
    const target = await field();
    await said('\x1b[?1049h\x1b[?1h');
    key(target, { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 });
    key(target, { key: 'ArrowRight', code: 'ArrowRight', metaKey: true, keyCode: 39 });
    await said('\x1b[?1l\x1b[?1049l');
    key(target, { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 });
    await typed('\x1bOA\x1bOF\x1b[A');
  });

  it('brings the shell back whole when a tmux session leaves', async () => {
    render(pane());
    await field();
    await said('$ tmux\r\n');
    // What tmux writes when it attaches and leaves: alternate screen, mouse, paste, a scrolling region.
    await said('\x1b[?1049h\x1b[22;0;0t\x1b[?1h\x1b=\x1b[H\x1b[2J\x1b[?1006h\x1b[?1002h\x1b[?2004h\x1b[1;29r\x1b[Hin tmux\x1b[30;1H\x1b[30m\x1b[42m[0] 0:zsh*\x1b[m');
    expect(rowText(0)).toBe('in tmux');
    expect(terminal.library.modes.mouseTrackingMode).toBe('drag');
    await said('\x1b[r\x1b[?1006l\x1b[?1002l\x1b[?2004l\x1b[?1l\x1b>\x1b[?1049l');
    expect(rowText(0)).toBe('$ tmux');
    expect(terminal.library.modes).toMatchObject({ mouseTrackingMode: 'none', bracketedPasteMode: false, applicationCursorKeysMode: false });
  });

  it("leaves a full-screen program's rows when Command-K clears", async () => {
    render(pane());
    const target = await field();
    await said('\x1b[?1049h\x1b[5;1Hkept');
    key(target, { key: 'k', code: 'KeyK', metaKey: true, keyCode: 75 });
    expect(rowText(4)).toBe('kept');
  });
});

describe('what is spoken', () => {
  it('says that the program ended, after everything it wrote, and sends nothing more', async () => {
    render(pane());
    const target = await field();
    await said('goodbye');
    program.end();
    await waitFor(() => expect(screen.getByText('The program has ended.').closest('[role=status]')).not.toBeNull());
    expect(rowText(0)).toBe('goodbye');
    key(target, { key: 'x', code: 'KeyX', keyCode: 88 });
    expect(program.heard.typed).toBe('');
  });

  it('reads the lines in reader mode only', async () => {
    const view = render(pane());
    await field();
    expect(document.querySelector('.xterm-accessibility')).toBeNull();
    view.rerender(pane({ readerMode: true }));
    await waitFor(() => expect(document.querySelector('.xterm-accessibility')).not.toBeNull());
  });

  it('describes the key that leaves the terminal', async () => {
    render(pane());
    expect(await field()).toHaveAccessibleDescription('Command and semicolon leave the terminal.');
  });
});

describe('on Linux', () => {
  beforeEach(() => {
    terminal.close();
    runsOn('Linux x86_64');
    program = scriptedLink();
    terminal = openTerminal(program.link);
  });
  const CONTROL_SHIFT = { ctrlKey: true, shiftKey: true };

  it('gives Control with a letter to the program and to no shortcut of the app', async () => {
    render(pane());
    const target = await field();
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    key(target, { key: 'c', code: 'KeyC', ctrlKey: true, keyCode: 67 });
    key(target, { key: 'b', code: 'KeyB', ctrlKey: true, keyCode: 66 });
    await typed('\x03\x02');
    expect(outside).not.toHaveBeenCalled();
    key(target, { key: 'B', code: 'KeyB', ...CONTROL_SHIFT, keyCode: 66 });
    key(target, { key: 'B', code: 'KeyB', ...CONTROL_SHIFT, altKey: true, keyCode: 66 });
    window.removeEventListener('keydown', outside);
    expect(outside, 'with Shift it is for the app').toHaveBeenCalledTimes(2);
    await typed('\x03\x02');
  });

  it('copies the selection with Control+Shift+C, also while Korean is on, and types nothing', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } }, platform: { value: 'Linux x86_64' } }));
    render(pane());
    const target = await field();
    key(target, { key: 'C', code: 'KeyC', ...CONTROL_SHIFT, keyCode: 67 });
    expect(writeText, 'nothing is selected').not.toHaveBeenCalled();
    await said('copied');
    terminal.library.selectAll();
    key(target, { key: 'ㅊ', code: 'KeyC', ...CONTROL_SHIFT, keyCode: 229 });
    vi.unstubAllGlobals();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('copied');
    expect(program.heard.typed).toBe('');
  });

  it('says and takes the key that leaves the terminal', async () => {
    render(pane());
    const target = await field();
    expect(target).toHaveAccessibleDescription('Control, Shift and semicolon leave the terminal.');
    key(target, { key: ':', code: 'Semicolon', ...CONTROL_SHIFT, keyCode: 186 });
    expect(onLeave).toHaveBeenCalledOnce();
  });
});
