import { Unicode11Addon } from '@xterm/addon-unicode11';
import { Terminal, type IDisposable } from '@xterm/xterm';

import { TERMINAL_TEXT_SIZES, terminalCopyOnSelect } from '@/shared/lib/preferences/terminal-preferences';
import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { createStrayKey, type KeyboardMove } from '@/shared/lib/keyboard/stray-key';
import { modalStands } from '@/shared/lib/overlays/escape-layers';
import type { TerminalLink } from '@/shared/lib/terminal-host/terminal-link';

import { attachClipboard, attachCopyOnSelect } from '../input/clipboard';
import { attachFocusClick } from '../input/attach-focus-click';
import { attachTerminalKeys } from '../input/attach-terminal-keys';
import { attachStrayKey } from '../input/attach-stray-key';
import { attachShiftEnter } from '../input/attach-shift-enter';
import { attachTypedText, type TypedTextRule } from '../input/attach-typed-text';
import { attachLinks } from '../input/links';
import { fitter, watchPixelDensity } from '../screen/fit';
import { terminalFontsReady } from '../screen/fonts';
import { joinFlags } from '../screen/flags';
import { drawOnGraphicsCard } from '../screen/graphics-card';
import { keptLook, libraryOptions, type LookSource, type TerminalLook } from '../screen/look';
import { markScrolledBack } from '../screen/scrolled-back';
import { onMovedAlone } from './moved-alone';
import { whenLineAwaited, whenPromptStands } from './prompt-stands';
import { typedInOrder } from './typed-in-order';

const SIZE_BEFORE_SHOWN = { cols: 100, rows: 30 };
const HIDE_CURSOR = '\x1b[?25l';

export type TerminalStatus = {
  /** The program ended and everything it wrote is on the screen. */
  readonly hasEnded: boolean;
  /** Why the last act did not reach the program; null while all is well. */
  readonly problem: unknown;
  /** The line of `run` that was not typed, as the shell never came to its prompt; null once the person goes on. */
  readonly untyped: string | null;
};

/** Where the rows stand in the place the terminal fills. */
export interface TerminalGrid {
  readonly rowHeight: number;
  readonly rows: number;
  /** The row the program's cursor is on, from the top of the screen. */
  readonly cursorRow: number;
  /** The lowest row with something on it, or the cursor's where that is lower. */
  readonly lastRow: number;
}

/** OSC 7501, the Program Status Protocol. What a report says is read in Rust. */
const PROGRAM_STATUS = 7501;

/** What goes to the program for Enter alone: with Shift or Option other letters go, and a paste is wrapped. */
const isEnter = (typed: string) => typed.endsWith('\r') && !typed.startsWith('\x1b');

/** What the library answers a program by itself, which a shell that starts may wait for. Alt with one of the last three is a key. */
const isAnswer = (sent: string) => /^\x1b(?:\[[?>]|\[[\d;]*(?:\$y|[cnRt])$|\[[IO]$|[\]P_].)/.test(sent);

/** Whether the person went to write somewhere else since the focus stood on `before`. */
const writesElsewhere = (before: Element | null): boolean =>
  modalStands() || (document.activeElement !== before && document.activeElement?.matches('input, textarea, [contenteditable]') === true);

export type TerminalPlaceHandlers = { find: () => void; leave: () => void };

/** One program's screen. It lives apart from the page: a pane shows it for a while and gives it back whole. */
export interface OpenTerminal {
  readonly status: () => TerminalStatus;
  readonly onStatus: (listener: () => void) => () => void;
  /** Draws the terminal in `host`; the answer takes it out again with its screen, scroll place and selection kept. */
  show(host: HTMLElement, handlers: TerminalPlaceHandlers): () => void;
  /**
   * Takes the typing focus, now or as soon as the terminal is drawn; whoever went to write elsewhere until then
   * keeps it there. A key still held from before never reaches
   * the program, and a second tap of Enter or Escape does so only where the person came on purpose.
   */
  focus(move?: KeyboardMove): void;
  /** A focus still to come is not taken: the person went on where the keyboard is. */
  forgoFocus(): void;
  /** `null` until the terminal is drawn. */
  grid(): TerminalGrid | null;
  /** Hears of each new size of the rows or their number; the answer stops it. */
  onGrid(listener: () => void): () => void;
  /** Hears of each Enter in the same event that sends it to the program; the answer stops it. */
  onEnter(listener: () => void): () => void;
  /** Hears of each report a program gives of its own state; the answer stops it. */
  onReport(listener: () => void): () => void;
  /** Hears when the first `rows()` rows change though the person did nothing; the answer stops it. */
  onMovedAlone(rows: () => number, listener: () => void): () => void;
  /** Types `text` as a paste, after what is still being written. */
  type(text: string): void;
  /** Tells once that a shell stands at its prompt; the answer stops it. */
  onPrompt(listener: () => void): () => void;
  /** Hears of what goes to the program by keys, a paste or `run`; the answer stops it. */
  onSent(listener: (text: string) => void): () => void;
  /**
   * Types `line` and Enter as soon as the shell takes them as a command. What the person types until then follows
   * the line, or goes alone where the line cannot be typed, which `status` then says. With `may`, nothing is typed
   * where that is told no. Answers whether it was typed.
   */
  run(line: string, may?: Promise<boolean>): Promise<boolean>;
  /** How it looks. A change is live: the program, the screen, the scroll place and a half-typed syllable stay. */
  readonly look: () => TerminalLook;
  readonly onLook: (listener: () => void) => () => void;
  /** Its own text size, which Command with plus and minus move away from the look's. */
  textSize(): number;
  /** Gives this terminal alone another size, until the look's own changes. */
  setTextSize(size: number): void;
  /** Hears when the person changed this terminal's size with a key; the answer stops it. */
  onResizedText(listener: () => void): () => void;
  /** Hears of each key typed for the program, and of none that is held for the app; the answer stops it. */
  onKeyTyped(listener: () => void): () => void;
  /** Gives the current match the selection's place in the colours, for as long as a word is looked for. */
  setFinding(on: boolean): void;
  setReaderMode(on: boolean): void;
  /** What a screen reader calls the terminal, and the element that says how to leave it. */
  setName(name: string, hintId: string): void;
  /** Ends the page's side of the terminal and frees everything it held. The program is the host's to end. */
  close(): void;
  /** The library's terminal, for the find bar. */
  readonly library: Terminal;
}

/** Linux has no Command key, and Control with a letter belongs to the program; with Shift beside it the program gets nothing. */
const isForTheApp = (event: KeyboardEvent) => (isApplePlatform() ? event.metaKey : event.ctrlKey && event.shiftKey);

/** The library sends Escape and a control character for these though Control and Shift are held. */
const isLetterForTheApp = (event: KeyboardEvent) => !isApplePlatform() && isForTheApp(event) && event.altKey && event.code.startsWith('Key');

function newLibraryTerminal(look: TerminalLook): Terminal {
  const terminal = new Terminal({
    allowProposedApi: true,
    ...SIZE_BEFORE_SHOWN,
    scrollback: look.scrollback,
    ...libraryOptions(look, look.fontSize, false),
    overviewRuler: { width: 8 },
    // A program that picks its own dark grey stays readable on our ground.
    minimumContrastRatio: 4.5,
    macOptionClickForcesSelection: true,
  });
  terminal.loadAddon(new Unicode11Addon());
  terminal.unicode.activeVersion = '11';
  return terminal;
}

const MODIFIERS = new Set(['Meta', 'Control', 'Shift', 'Alt', 'CapsLock']);

/** Listeners of one happening. */
function listeners() {
  const all = new Set<() => void>();
  return {
    tell: () => all.forEach((listener) => listener()),
    add(listener: () => void) {
      all.add(listener);
      return () => void all.delete(listener);
    },
    clear: () => all.clear(),
  };
}

/** Opens the page's side of a program's terminal, which follows the look of `looks` whether or not a pane shows it. */
export function openTerminal(link: TerminalLink, looks: LookSource = keptLook): OpenTerminal {
  let look = looks.read();
  /** The letters it is drawn with: a new look's are read first, because the library measures them once. */
  let fontFamily = look.fontFamily;
  let fontSize = look.fontSize;
  let isFinding = false;
  const terminal = newLibraryTerminal(look);
  const shiftEnter = attachShiftEnter(terminal, isLetterForTheApp);
  const fit = fitter(terminal);
  const holder = document.createElement('div');
  holder.className = 'size-full overflow-hidden';
  // In reader mode the library lets a key go on after sending it; a screen's shortcuts must not hear it too.
  holder.addEventListener('keydown', (event) => {
    if (!isForTheApp(event)) event.stopPropagation();
  });
  const [lookChange, textResize, keyTyped, report] = [listeners(), listeners(), listeners(), listeners()];
  terminal.parser.registerOscHandler(PROGRAM_STATUS, () => {
    report.tell();
    return true;
  });
  // In the capture phase, before the rules that take a key for themselves.
  holder.addEventListener('keydown', (event) => {
    if (!isForTheApp(event) && !MODIFIERS.has(event.key)) keyTyped.tell();
  }, true);

  let status: TerminalStatus = { hasEnded: false, problem: null, untyped: null };
  const statusListeners = new Set<() => void>();
  function setStatus(next: Partial<TerminalStatus>) {
    if (Object.entries(next).every(([name, value]) => status[name as keyof TerminalStatus] === value)) return;
    status = { ...status, ...next };
    for (const listener of statusListeners) listener();
  }

  let isClosed = false;
  let takeOut: (() => void) | null = null;
  let handlers: TerminalPlaceHandlers | null = null;
  let wantsFocus: { move: KeyboardMove; before: Element | null } | null = null;
  const strayKey = createStrayKey();
  const rules: IDisposable[] = [];
  let spoken = { name: '', hintId: '' };
  let typedText: TypedTextRule | null = null;

  const send = typedInOrder(link.write, (problem) => setStatus({ problem }));
  const gridListeners = new Set<() => void>();
  const enterListeners = new Set<() => void>();
  const sentListeners = new Set<(text: string) => void>();
  function sendTyped(text: string) {
    if (isEnter(text)) {
      setStatus({ untyped: null });
      for (const listener of enterListeners) listener();
    }
    send(text);
    for (const listener of sentListeners) listener(text);
  }
  /** What the person typed while a line of `run` waits; null while none does. */
  let held: string[] | null = null;
  const typed = terminal.onData((text) => {
    if (status.hasEnded) return;
    if (isAnswer(text)) send(text);
    else if (held) held.push(text);
    else sendTyped(text);
  });
  const resized = terminal.onResize(({ cols, rows }) => link.resize(cols, rows));
  let toldRow = -1;
  // Whoever stands over the terminal makes room for its last row, which a question drawn later moves.
  const drawn = terminal.onWriteParsed(() => {
    if (gridListeners.size === 0) return;
    const row = lastRow();
    if (row === toldRow) return;
    toldRow = row;
    gridListeners.forEach((listener) => listener());
  });
  const stopListening = link.listen(
    (cols, rows) => {
      // Once it is drawn its own place says the size, and the program hears that one.
      if (!isClosed && !terminal.element) terminal.resize(cols, rows);
    },
    (bytes) => {
      if (isClosed) return;
      if (bytes.length === 0) return terminal.write(HIDE_CURSOR, end);
      terminal.write(bytes, () => link.drawn(bytes.length));
    },
    (problem) => setStatus({ problem }),
  );

  function end() {
    terminal.options.disableStdin = true;
    setStatus({ hasEnded: true, problem: null });
  }

  function dress() {
    // Fewer lines would cut what this terminal already holds, so it only ever keeps more.
    const scrollback = Math.max(look.scrollback, terminal.options.scrollback ?? 0);
    terminal.options = { ...libraryOptions({ ...look, fontFamily }, fontSize, isFinding), scrollback };
    holder.style.setProperty('--terminal-ground', look.theme.colours.ground);
    holder.style.setProperty('--terminal-foreground', look.theme.colours.foreground);
  }

  function applyLook() {
    dress();
    if (terminal.element?.isConnected) fit();
    typedText?.redraw();
  }

  async function takeLook() {
    const next = looks.read();
    if (next === look) return;
    if (next.fontSize !== look.fontSize) fontSize = next.fontSize;
    look = next;
    lookChange.tell();
    if (next.fontFamily !== fontFamily) await terminalFontsReady(next.fontFamily);
    if (look !== next || isClosed) return;
    fontFamily = next.fontFamily;
    applyLook();
  }
  const stopLooks = looks.subscribe(() => void takeLook());

  function setTextSize(size: number) {
    fontSize = size;
    applyLook();
  }

  function resizeText(size: 'bigger' | 'smaller' | 'usual-size') {
    const { smallest, largest } = TERMINAL_TEXT_SIZES;
    setTextSize(size === 'usual-size' ? look.fontSize : Math.min(largest, Math.max(smallest, fontSize + (size === 'bigger' ? 1 : -1))));
    textResize.tell();
  }

  function nameTextField() {
    terminal.textarea?.setAttribute('aria-label', spoken.name);
    terminal.textarea?.setAttribute('aria-describedby', spoken.hintId);
  }

  /** Once, in the page: the library measures its letters there. */
  function openInPage() {
    terminal.open(holder);
    nameTextField();
    rules.push(attachStrayKey(terminal, strayKey));
    const text = attachTypedText(terminal);
    typedText = text;
    rules.push(
      text,
      attachTerminalKeys(terminal, { readsModifiers: shiftEnter.readsModifiers, find: () => handlers?.find(), leave: () => handlers?.leave(), resizeText }),
      attachClipboard(terminal, text.finish),
      attachCopyOnSelect(terminal, terminalCopyOnSelect.read),
      attachFocusClick(terminal),
      attachLinks(terminal),
      joinFlags(terminal),
      markScrolledBack(terminal),
    );
  }

  const screenOf = () => terminal.element?.querySelector<HTMLElement>('.xterm-screen') ?? null;

  function lastRow(): number {
    const { active } = terminal.buffer;
    let row = terminal.rows - 1;
    while (row > active.cursorY && !active.getLine(active.baseY + row)?.translateToString(true).trim()) row -= 1;
    return row;
  }

  function grid(): TerminalGrid | null {
    const height = screenOf()?.clientHeight ?? 0;
    return height > 0 ? { rowHeight: height / terminal.rows, rows: terminal.rows, cursorRow: terminal.buffer.active.cursorY, lastRow: lastRow() } : null;
  }

  function focusNow(move: KeyboardMove) {
    strayKey.keyboardMoves(move);
    terminal.focus();
  }

  function draw(): () => void {
    const isFirstTime = !terminal.element;
    if (isFirstTime) openInPage();
    // The fonts have come and the screen may be another, so the row is worked out anew.
    dress();
    const card = drawOnGraphicsCard(terminal, fit);
    const sizeBefore = `${terminal.cols}x${terminal.rows}`;
    fit();
    // The host opened the program at a size of its own, so it hears ours even when nothing changed here.
    if (isFirstTime && sizeBefore === `${terminal.cols}x${terminal.rows}`) link.resize(terminal.cols, terminal.rows);
    const observer = new ResizeObserver(fit);
    observer.observe(holder);
    // The rows change with the place and with the letters, and the library's screen is as high as they are.
    const rowsObserver = new ResizeObserver(() => gridListeners.forEach((listener) => listener()));
    rowsObserver.observe(screenOf()!);
    const stopWatchingDensity = watchPixelDensity(applyLook);
    if (wantsFocus && !writesElsewhere(wantsFocus.before)) focusNow(wantsFocus.move);
    wantsFocus = null;
    return () => {
      observer.disconnect();
      rowsObserver.disconnect();
      stopWatchingDensity();
      card.dispose();
    };
  }

  function show(host: HTMLElement, placeHandlers: TerminalPlaceHandlers): () => void {
    takeOut?.();
    handlers = placeHandlers;
    host.append(holder);
    let isHere = true;
    let stopDrawing: (() => void) | null = null;
    terminalFontsReady(fontFamily)
      .then(() => {
        if (isHere) stopDrawing = draw();
      })
      .catch((problem: unknown) => setStatus({ problem }));
    function leave() {
      if (!isHere) return;
      isHere = false;
      typedText?.finish();
      terminal.blur();
      stopDrawing?.();
      holder.remove();
      handlers = null;
      takeOut = null;
    }
    takeOut = leave;
    return leave;
  }

  function onPrompt(listener: () => void): () => void {
    const waiting = whenPromptStands(terminal, () => {
      rules.splice(rules.indexOf(waiting), 1);
      listener();
    });
    rules.push(waiting);
    return () => waiting.dispose();
  }

  const lineAwaited = () => new Promise<boolean>((answer) => {
    const waiting = whenLineAwaited(terminal, link.awaitsLine, (isAwaited) => {
      rules.splice(rules.indexOf(waiting), 1);
      answer(isAwaited);
    });
    rules.push(waiting);
  });

  async function run(line: string, may: Promise<boolean> = Promise.resolve(true)): Promise<boolean> {
    if (held) return false;
    const keys: string[] = (held = []);
    const mayType = await may.catch(() => false);
    const isTyped = mayType && (await lineAwaited()) && !status.hasEnded;
    held = null;
    if (isClosed || status.hasEnded) return false;
    if (isTyped) sendTyped(`${line}\r`);
    keys.forEach(sendTyped);
    if (mayType && !isTyped) setStatus({ untyped: line });
    return isTyped;
  }

  return {
    library: terminal,
    status: () => status,
    onStatus(listener) {
      statusListeners.add(listener);
      return () => void statusListeners.delete(listener);
    },
    show,
    focus(move = {}) {
      if (terminal.element?.isConnected) focusNow(move);
      else wantsFocus = { move, before: document.activeElement };
    },
    forgoFocus() {
      wantsFocus = null;
    },
    grid,
    onGrid(listener) {
      gridListeners.add(listener);
      return () => void gridListeners.delete(listener);
    },
    onEnter(listener) {
      enterListeners.add(listener);
      return () => void enterListeners.delete(listener);
    },
    onReport: report.add,
    onMovedAlone: (rows, listener) => onMovedAlone(terminal, rows, listener),
    type(text) {
      typedText?.finish();
      terminal.paste(text);
    },
    onPrompt,
    onSent(listener) {
      sentListeners.add(listener);
      return () => void sentListeners.delete(listener);
    },
    run,
    look: () => look,
    onLook: lookChange.add,
    textSize: () => fontSize,
    setTextSize,
    onResizedText: textResize.add,
    onKeyTyped: keyTyped.add,
    setFinding(on) {
      isFinding = on;
      applyLook();
    },
    setReaderMode(on) {
      terminal.options.screenReaderMode = on;
    },
    setName(name, hintId) {
      spoken = { name, hintId };
      nameTextField();
    },
    close() {
      if (isClosed) return;
      isClosed = true;
      stopListening();
      stopLooks();
      takeOut?.();
      for (const part of [typed, resized, drawn, shiftEnter, ...rules]) part.dispose();
      statusListeners.clear();
      gridListeners.clear();
      enterListeners.clear();
      sentListeners.clear();
      for (const each of [lookChange, textResize, keyTyped]) each.clear();
      terminal.dispose();
    },
  };
}
