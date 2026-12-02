import '@xterm/xterm/css/xterm.css';

import type { Terminal } from '@xterm/xterm';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/shared/ui';

import { byteLength, describePayload, echoFor, hexOf, visibleText } from '../lib/input-bytes';
import { createProbeTerminal, writeAndWait } from '../lib/probe-terminal';
import { attachTerminalInput } from '../lib/terminal-input';
import { resultsText, type MemoryReading, type Verdict, type WidthReading } from '../lib/results-text';
import { expectedColumn, WIDTH_LINES } from '../lib/width-lines';
import { MemoryProbe } from './MemoryProbe';
import { PROBE_FIELD_CLASS } from './probe-field-class';

const TERMINAL_SIZE = { cols: 100, rows: 20 };
const LOG_LIMIT = 400;
const PROGRAM_LINES = 300;
const WHEEL_STEP_LINES = 3;
const MOUSE_REPORTS_ON = '\x1b[?1049h\x1b[?1000h\x1b[?1006h';
const MOUSE_REPORTS_OFF = '\x1b[?1000l\x1b[?1006l\x1b[?1049l';
const BRACKETED_PASTE_ON = '\x1b[?2004h';
/** What an agent writes to turn the kitty keyboard protocol on (disambiguate) and off again. */
const KEYBOARD_PROTOCOL_ON = '\x1b[>1u';
const KEYBOARD_PROTOCOL_OFF = '\x1b[<u';
const PASTE_SAMPLE = 'first line of the sample\nsecond line, with 한글\nthird line';

type Check = { id: string; title: string; how: string };

const CHECKS: readonly Check[] = [
  {
    id: 'korean',
    title: 'Korean two-set typing commits each syllable once',
    how: 'Switch to the Korean 2-Set input source, click the terminal and type a few words. The syllable being typed shows at the cursor as each key is pressed; the log shows one text payload per finished syllable: none doubled, none split into jamo.',
  },
  {
    id: 'enter-composing',
    title: 'Enter while composing does not send early',
    how: 'Type a syllable and, while it still shows at the cursor unsent, press Enter. The log shows the Enter keydown, the syllable, then exactly one carriage return; the syllable is not lost or sent twice.',
  },
  {
    id: 'shift-enter',
    title: 'Shift+Enter makes a new line',
    how: 'Press Shift+Enter, then turn the kitty keyboard protocol on and press it again. The log shows escape + carriage return first, CSI 13;2u second, never a lone carriage return; the terminal moves to a new line each time.',
  },
  {
    id: 'paste',
    title: 'A multi-line paste arrives as one bracketed paste',
    how: 'Press "Copy a three-line sample", click the terminal and press Cmd+V. The log shows one payload reading "bracketed paste, 3 lines".',
  },
  {
    id: 'wheel',
    title: 'The wheel scrolls inside a program that asked for mouse reports',
    how: 'Press "Start the scrolling program": it switches to the alternate screen and asks for mouse reports. Scroll over the terminal; the numbered list moves and the log shows wheel reports.',
  },
  {
    id: 'select-copy',
    title: 'Text can be selected and copied',
    how: 'Drag over text in the terminal (hold Option while the scrolling program runs), press Cmd+C and paste into the note. The selection line under the terminal shows the same text.',
  },
  {
    id: 'focus-click',
    title: 'The click that gives focus sends no mouse report',
    how: 'With the scrolling program running, click outside the terminal, then click once inside it. The log shows "focus" and no mouse report for that click.',
  },
  {
    id: 'columns',
    title: 'Emoji, Hangul and a wide table end in the expected column',
    how: 'Stop the scrolling program, then press "Write the width lines". Each line\'s cursor column is read and compared with the expected one below.',
  },
  {
    id: 'voiceover',
    title: 'VoiceOver reads the terminal\'s screen-reader mode',
    how: 'Turn screen-reader mode on, start VoiceOver (Cmd+F5), move into the terminal and type a word. VoiceOver reads the lines and the typed text.',
  },
];

type LogEntry = { id: number; atMs: number; source: 'onData' | 'onBinary' | 'event'; description: string; hex: string; text: string; bytes: number };

type Status = { bracketedPaste: boolean; mouseTracking: string; screenReader: boolean; cursorColumn: number; selection: string };

const INITIAL_STATUS: Status = { bracketedPaste: false, mouseTracking: 'none', screenReader: false, cursorColumn: 0, selection: '' };

function statusOf(terminal: Terminal): Status {
  return {
    bracketedPaste: terminal.modes.bracketedPasteMode,
    mouseTracking: terminal.modes.mouseTrackingMode,
    screenReader: Boolean(terminal.options.screenReaderMode),
    cursorColumn: terminal.buffer.active.cursorX,
    selection: terminal.getSelection(),
  };
}

function programScreen(offset: number, rows: number): string {
  const listRows = rows - 1;
  let screen = '\x1b[H';
  for (let row = 0; row < listRows; row += 1) screen += `\x1b[2K  line ${offset + row + 1} of ${PROGRAM_LINES}\r\n`;
  screen += `\x1b[2K\x1b[7m scrolling program: lines ${offset + 1}-${offset + listRows}, wheel to scroll \x1b[0m`;
  return screen;
}

const WHEEL_REPORT = /\x1b\[<(\d+);\d+;\d+M/g;

function wheelLines(data: string): number {
  let lines = 0;
  for (const [, buttonText] of data.matchAll(WHEEL_REPORT)) {
    const button = Number(buttonText);
    if (button & 64) lines += button & 1 ? WHEEL_STEP_LINES : -WHEEL_STEP_LINES;
  }
  return lines;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function TypingProbePage() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const programOffsetRef = useRef<number | null>(null);
  const logIdRef = useRef(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [status, setStatus] = useState<Status>(INITIAL_STATUS);
  const [programRunning, setProgramRunning] = useState(false);
  const [keyboardProtocol, setKeyboardProtocol] = useState(false);
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [widths, setWidths] = useState<WidthReading[]>([]);
  const [baseline, setBaseline] = useState('');
  const [memory, setMemory] = useState<MemoryReading[]>([]);
  const [copied, setCopied] = useState<{ text: string; ok: boolean } | null>(null);

  function addLog(source: LogEntry['source'], description: string, data = '', binary = false) {
    logIdRef.current += 1;
    const entry: LogEntry = {
      id: logIdRef.current,
      atMs: Math.round(performance.now()),
      source,
      description,
      hex: data ? hexOf(data, binary) : '',
      text: data ? visibleText(data) : '',
      bytes: data ? byteLength(data, binary) : 0,
    };
    setLog((previous) => [entry, ...previous].slice(0, LOG_LIMIT));
  }

  function refreshStatus() {
    if (terminalRef.current) setStatus(statusOf(terminalRef.current));
  }

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const terminal = createProbeTerminal(TERMINAL_SIZE);
    terminalRef.current = terminal;
    terminal.open(host);
    const input = attachTerminalInput(terminal);
    terminal.write(`${BRACKETED_PASTE_ON}Local echo: what you type is logged below and written back here.\r\n> `);
    const subscriptions = [
      terminal.onData((data) => {
        addLog('onData', describePayload(data), data);
        const offset = programOffsetRef.current;
        if (offset !== null) {
          const delta = wheelLines(data);
          if (delta === 0) return;
          const next = Math.max(0, Math.min(PROGRAM_LINES - (terminal.rows - 1), offset + delta));
          programOffsetRef.current = next;
          terminal.write(programScreen(next, terminal.rows));
          return;
        }
        const echo = echoFor(data);
        if (echo) terminal.write(echo);
      }),
      terminal.onBinary((data) => addLog('onBinary', describePayload(data), data, true)),
      terminal.onWriteParsed(refreshStatus),
      terminal.onSelectionChange(refreshStatus),
    ];
    const onFocusIn = () => addLog('event', 'focus: the terminal took focus');
    const onFocusOut = () => addLog('event', 'blur: the terminal lost focus');
    const onCompositionStart = () => addLog('event', 'compositionstart');
    const onCompositionEnd = (event: CompositionEvent) => addLog('event', `compositionend, data "${event.data}"`);
    const onKeyDown = (event: KeyboardEvent) =>
      addLog('event', `keydown ${event.key} (isComposing ${event.isComposing}, shift ${event.shiftKey}, keyCode ${event.keyCode})`);
    host.addEventListener('focusin', onFocusIn);
    host.addEventListener('focusout', onFocusOut);
    host.addEventListener('compositionstart', onCompositionStart);
    host.addEventListener('compositionend', onCompositionEnd);
    host.addEventListener('keydown', onKeyDown, true);
    refreshStatus();
    return () => {
      host.removeEventListener('focusin', onFocusIn);
      host.removeEventListener('focusout', onFocusOut);
      host.removeEventListener('compositionstart', onCompositionStart);
      host.removeEventListener('compositionend', onCompositionEnd);
      host.removeEventListener('keydown', onKeyDown, true);
      for (const subscription of subscriptions) subscription.dispose();
      input.dispose();
      terminal.dispose();
      terminalRef.current = null;
    };
  }, []);

  function startProgram() {
    const terminal = terminalRef.current;
    if (!terminal) return;
    programOffsetRef.current = 0;
    setProgramRunning(true);
    terminal.write(MOUSE_REPORTS_ON + programScreen(0, terminal.rows));
    addLog('event', 'wrote CSI ?1049h ?1000h ?1006h: alternate screen, mouse reports, SGR encoding');
  }

  function stopProgram() {
    const terminal = terminalRef.current;
    if (!terminal) return;
    programOffsetRef.current = null;
    setProgramRunning(false);
    terminal.write(`${MOUSE_REPORTS_OFF}\r\n> `);
    addLog('event', 'wrote CSI ?1000l ?1006l ?1049l: mouse reports off, main screen');
  }

  async function writeWidthLines() {
    const terminal = terminalRef.current;
    if (!terminal) return;
    const readings: WidthReading[] = [];
    for (const line of WIDTH_LINES) {
      await writeAndWait(terminal, `\r\n${line.text}`);
      readings.push({ label: line.label, expected: expectedColumn(line.text), actual: terminal.buffer.active.cursorX, informational: Boolean(line.informational) });
    }
    await writeAndWait(terminal, '\r\n> ');
    setWidths(readings);
  }

  function toggleKeyboardProtocol() {
    const terminal = terminalRef.current;
    if (!terminal) return;
    terminal.write(keyboardProtocol ? KEYBOARD_PROTOCOL_OFF : KEYBOARD_PROTOCOL_ON);
    addLog('event', keyboardProtocol ? 'wrote CSI < u: kitty keyboard protocol off' : 'wrote CSI > 1 u: kitty keyboard protocol on');
    setKeyboardProtocol(!keyboardProtocol);
  }

  function toggleScreenReader() {
    const terminal = terminalRef.current;
    if (!terminal) return;
    terminal.options.screenReaderMode = !terminal.options.screenReaderMode;
    refreshStatus();
  }

  async function copyPasteSample() {
    const ok = await copyText(PASTE_SAMPLE);
    addLog('event', ok ? 'copied the three-line sample to the clipboard' : 'the clipboard refused the sample; copy three lines by hand');
  }

  async function copyResults() {
    const text = resultsText(
      {
        userAgent: navigator.userAgent,
        checks: CHECKS.map((check) => ({ title: check.title, verdict: verdicts[check.id] ?? null, note: notes[check.id] ?? '' })),
        widths,
        baselineWebContentMemory: baseline,
        memory,
      },
      new Date(),
    );
    setCopied({ text, ok: await copyText(text) });
  }

  return (
    <main className="h-dvh overflow-y-auto">
      <div className="mx-auto flex max-w-[1100px] flex-col gap-6 p-6 text-body text-primary">
        <header className="flex flex-col gap-1">
          <h1 className="text-title font-[var(--font-weight-strong)]">Terminal typing probe</h1>
          <p className="text-secondary">
            xterm.js 6.0.0 with the Unicode 11 width add-on. No program runs behind it: a local echo stands in, and every
            payload the terminal sends is logged with its exact bytes. Judge each row with Pass or Fail, add a note, then
            press Copy results.
          </p>
        </header>

        <section className="flex flex-col gap-2">
          <div ref={hostRef} className="self-start rounded-chip border border-[color:var(--color-border-soft)] p-1" data-testid="probe-terminal" />
          <p className="font-mono text-label text-secondary" data-testid="probe-status">
            bracketed paste {status.bracketedPaste ? 'on' : 'off'} | mouse tracking {status.mouseTracking} | screen-reader mode{' '}
            {status.screenReader ? 'on' : 'off'} | cursor column {status.cursorColumn}
          </p>
          <p className="font-mono text-label text-secondary">selection: {status.selection ? JSON.stringify(status.selection) : '(none)'}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={programRunning ? stopProgram : startProgram}>
              {programRunning ? 'Stop the scrolling program' : 'Start the scrolling program'}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void copyPasteSample()}>
              Copy a three-line sample
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={programRunning} onClick={() => void writeWidthLines()}>
              Write the width lines
            </Button>
            <Button type="button" size="sm" variant="outline" aria-pressed={keyboardProtocol} onClick={toggleKeyboardProtocol}>
              {keyboardProtocol ? 'Turn the kitty keyboard protocol off' : 'Turn the kitty keyboard protocol on'}
            </Button>
            <Button type="button" size="sm" variant="outline" aria-pressed={status.screenReader} onClick={toggleScreenReader}>
              {status.screenReader ? 'Turn screen-reader mode off' : 'Turn screen-reader mode on'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setLog([])}>
              Clear the log
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-body-lg font-[var(--font-weight-strong)]">Payload log, newest first</h2>
          <div className="max-h-[320px] overflow-y-auto rounded-chip border border-[color:var(--color-border-soft)]" data-testid="probe-log">
            {log.length === 0 && <p className="p-3 text-secondary">Nothing sent yet.</p>}
            {log.map((entry) => (
              <div key={entry.id} className="grid grid-cols-[72px_80px_1fr] gap-2 border-b border-[color:var(--color-border-soft)] px-3 py-1 font-mono text-label">
                <span className="text-secondary">{entry.atMs} ms</span>
                <span className="text-secondary">{entry.source}</span>
                <span className="flex flex-col">
                  <span>{entry.description}</span>
                  {entry.bytes > 0 && (
                    <>
                      <span className="text-secondary">text: {entry.text}</span>
                      <span className="break-all text-secondary">
                        hex ({entry.bytes} bytes): {entry.hex}
                      </span>
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-body-lg font-[var(--font-weight-strong)]">Checks</h2>
          {CHECKS.map((check, index) => (
            <div key={check.id} className="flex flex-col gap-2 rounded-chip border border-[color:var(--color-border-soft)] p-3">
              <strong className="font-[var(--font-weight-strong)]">
                {index + 1}. {check.title}
              </strong>
              <span className="text-secondary">{check.how}</span>
              {check.id === 'columns' && widths.length > 0 && (
                <table className="font-mono text-label">
                  <thead>
                    <tr className="text-secondary">
                      <th className="pr-4 text-left">line</th>
                      <th className="pr-4 text-left">expected</th>
                      <th className="pr-4 text-left">actual</th>
                      <th className="text-left">reading</th>
                    </tr>
                  </thead>
                  <tbody>
                    {widths.map((width) => (
                      <tr key={width.label}>
                        <td className="pr-4">{width.label}</td>
                        <td className="pr-4">{width.expected}</td>
                        <td className="pr-4">{width.actual}</td>
                        <td>{width.informational ? 'informational' : width.expected === width.actual ? 'match' : 'MISMATCH'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {(['pass', 'fail'] as const).map((verdict) => (
                  <Button
                    key={verdict}
                    type="button"
                    size="sm"
                    variant={verdicts[check.id] === verdict ? 'primary' : 'outline'}
                    aria-pressed={verdicts[check.id] === verdict}
                    onClick={() => setVerdicts((previous) => ({ ...previous, [check.id]: previous[check.id] === verdict ? null : verdict }))}
                  >
                    {verdict === 'pass' ? 'Pass' : 'Fail'}
                  </Button>
                ))}
                <input
                  aria-label={`Note for ${check.title}`}
                  className={`${PROBE_FIELD_CLASS} min-w-[360px] flex-1`}
                  value={notes[check.id] ?? ''}
                  placeholder="Note"
                  onChange={(event) => setNotes((previous) => ({ ...previous, [check.id]: event.target.value }))}
                />
              </div>
            </div>
          ))}
        </section>

        <MemoryProbe baseline={baseline} onBaselineChange={setBaseline} readings={memory} onReadingsChange={setMemory} />

        <section className="flex flex-col gap-2 pb-10">
          <Button type="button" className="self-start" onClick={() => void copyResults()}>
            Copy results
          </Button>
          {copied && (
            <>
              <span className="text-secondary">
                {copied.ok ? 'Copied as plain text.' : 'The clipboard refused; select the text below and copy it.'}
              </span>
              <textarea readOnly className="h-60 rounded-chip border border-[color:var(--color-border-soft)] bg-transparent p-2 font-mono text-label" value={copied.text} />
            </>
          )}
        </section>
      </div>
    </main>
  );
}
