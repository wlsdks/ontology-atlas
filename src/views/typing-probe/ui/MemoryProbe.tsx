import type { Terminal } from '@xterm/xterm';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { Button } from '@/shared/ui';

import { createProbeTerminal, writeInChunks } from '../lib/probe-terminal';
import type { JsHeapReading, MemoryReading } from '../lib/results-text';
import { SESSION_BYTES, syntheticSession } from '../lib/synthetic-session';
import { PROBE_FIELD_CLASS } from './probe-field-class';

const CYCLES = 40;
const PANE_SIZE = { cols: 80, rows: 16 };
const PANE_SLOTS = 4;

type MemoryMode = { id: 'reuse' | 'recreate' | 'four'; label: string; description: string };

const MODES: readonly MemoryMode[] = [
  { id: 'reuse', label: 'One terminal, reused and reset', description: 'One terminal stays mounted; each cycle resets it and writes the next session.' },
  { id: 'recreate', label: 'Terminal disposed and recreated', description: 'Each cycle disposes the terminal and opens a new one for the next session; the last stays shown.' },
  { id: 'four', label: 'Four terminals shown at a time', description: 'Four panes stay mounted; the forty sessions are shown in turn across them, each pane reset before its next session.' },
];

type Phase = { kind: 'idle' } | { kind: 'running'; modeIndex: number; cycle: number } | { kind: 'reading'; modeIndex: number } | { kind: 'done' };

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function readJsHeap(): JsHeapReading | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  if (!memory) return null;
  const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;
  return { usedMb: mb(memory.usedJSHeapSize), totalMb: mb(memory.totalJSHeapSize), limitMb: mb(memory.jsHeapSizeLimit) };
}

type MemoryProbeProps = {
  baseline: string;
  onBaselineChange: (value: string) => void;
  readings: readonly MemoryReading[];
  onReadingsChange: Dispatch<SetStateAction<MemoryReading[]>>;
};

export function MemoryProbe({ baseline, onBaselineChange, readings, onReadingsChange }: MemoryProbeProps) {
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const terminalsRef = useRef<(Terminal | null)[]>([]);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });

  function disposeAll() {
    for (const terminal of terminalsRef.current) terminal?.dispose();
    terminalsRef.current = [];
  }

  useEffect(() => disposeAll, []);

  function mountTerminal(slot: number): Terminal {
    const host = slotRefs.current[slot];
    if (!host) throw new Error(`Pane slot ${slot} is not mounted`);
    const terminal = createProbeTerminal(PANE_SIZE);
    terminal.open(host);
    terminalsRef.current[slot] = terminal;
    return terminal;
  }

  async function runMode(modeIndex: number) {
    const mode = MODES[modeIndex];
    if (!mode) return;
    disposeAll();
    await nextFrame();
    const started = performance.now();
    if (mode.id === 'reuse') mountTerminal(0);
    if (mode.id === 'four') for (let slot = 0; slot < PANE_SLOTS; slot += 1) mountTerminal(slot);
    for (let cycle = 0; cycle < CYCLES; cycle += 1) {
      setPhase({ kind: 'running', modeIndex, cycle: cycle + 1 });
      const session = syntheticSession(cycle);
      let terminal: Terminal;
      if (mode.id === 'recreate') {
        terminalsRef.current[0]?.dispose();
        terminal = mountTerminal(0);
      } else {
        const slot = mode.id === 'four' ? cycle % PANE_SLOTS : 0;
        terminal = terminalsRef.current[slot] as Terminal;
        terminal.reset();
      }
      await writeInChunks(terminal, session);
      await nextFrame();
    }
    await nextFrame();
    const reading: MemoryReading = {
      mode: mode.label,
      seconds: Math.round((performance.now() - started) / 100) / 10,
      jsHeap: readJsHeap(),
      domNodes: stageRef.current?.querySelectorAll('*').length ?? 0,
      terminals: terminalsRef.current.filter(Boolean).length,
      webContentMemory: '',
    };
    onReadingsChange((previous) => [...previous, reading]);
    setPhase({ kind: 'reading', modeIndex });
  }

  function start() {
    onReadingsChange([]);
    void runMode(0);
  }

  function continueRun(modeIndex: number) {
    if (modeIndex + 1 >= MODES.length) {
      disposeAll();
      setPhase({ kind: 'done' });
      return;
    }
    void runMode(modeIndex + 1);
  }

  function setWebContent(index: number, value: string) {
    onReadingsChange((previous) => previous.map((reading, i) => (i === index ? { ...reading, webContentMemory: value } : reading)));
  }

  const running = phase.kind === 'running';
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-title font-[var(--font-weight-strong)] text-primary">Memory: forty show-and-leave cycles</h2>
      <p className="text-body text-secondary">
        Each run writes forty generated sessions of {SESSION_BYTES / 1024 / 1024} MiB (synthetic text, never an agent&apos;s output) in
        three ways, one after another: {MODES.map((mode) => mode.label.toLowerCase()).join('; ')}. After each way the page stops and
        asks you for a reading. Before you start, open Activity Monitor, find this window&apos;s WebContent process (in the app it is
        named after the app, or &quot;localhost&quot;), and type its Memory value below.
      </p>
      <label className="flex items-center gap-2 text-body text-primary">
        WebContent memory before the runs
        <input className={`${PROBE_FIELD_CLASS} w-40`} value={baseline} onChange={(event) => onBaselineChange(event.target.value)} placeholder="e.g. 210 MB" />
      </label>
      <div className="flex items-center gap-3">
        <Button type="button" size="sm" disabled={running || phase.kind === 'reading'} onClick={start}>
          {phase.kind === 'done' ? 'Run the memory probe again' : 'Run the memory probe'}
        </Button>
        <span className="text-body text-secondary" aria-live="polite">
          {phase.kind === 'running' && `${MODES[phase.modeIndex]?.label}: cycle ${phase.cycle} of ${CYCLES}`}
          {phase.kind === 'reading' && `${MODES[phase.modeIndex]?.label}: finished. Read Activity Monitor now.`}
          {phase.kind === 'done' && 'All three ways finished; the stage is cleared.'}
        </span>
      </div>
      {readings.map((reading, index) => (
        <div key={reading.mode} className="flex flex-col gap-1 rounded-chip border border-[color:var(--color-border-soft)] p-3 text-body">
          <strong className="text-primary">{reading.mode}</strong>
          <span className="text-secondary">{MODES.find((mode) => mode.label === reading.mode)?.description}</span>
          <span className="font-mono text-primary">
            performance.memory:{' '}
            {reading.jsHeap
              ? `used ${reading.jsHeap.usedMb} MB, total ${reading.jsHeap.totalMb} MB, limit ${reading.jsHeap.limitMb} MB`
              : 'not available in this engine'}
            {' | '}
            {reading.terminals} terminal(s) alive, {reading.domNodes} DOM nodes in the stage, {reading.seconds} s
          </span>
          <span className="text-secondary">
            Wait about ten seconds, then read the WebContent process&apos;s Memory column in Activity Monitor and type it here.
          </span>
          <label className="flex items-center gap-2 text-primary">
            WebContent memory now
            <input className={`${PROBE_FIELD_CLASS} w-40`} value={reading.webContentMemory} onChange={(event) => setWebContent(index, event.target.value)} placeholder="e.g. 340 MB" />
          </label>
          {phase.kind === 'reading' && phase.modeIndex === index && (
            <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => continueRun(index)}>
              {index + 1 < MODES.length ? `Continue: ${MODES[index + 1]?.label.toLowerCase()}` : 'Finish and clear the stage'}
            </Button>
          )}
        </div>
      ))}
      <div ref={stageRef} className="grid grid-cols-2 gap-2">
        {Array.from({ length: PANE_SLOTS }, (_, slot) => (
          <div
            key={slot}
            ref={(node) => {
              slotRefs.current[slot] = node;
            }}
            className="min-h-[220px] overflow-hidden rounded-chip border border-[color:var(--color-border-soft)]"
          />
        ))}
      </div>
    </section>
  );
}
