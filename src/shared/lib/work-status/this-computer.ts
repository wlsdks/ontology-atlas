import { useEffect, useSyncExternalStore } from 'react';

import { pollAgain, type CancelDelay } from '../scheduling/delays';
import { createSwitchedRead } from './late-read';
import { readsLoad } from './load-readers';
import { readThisComputer, setLoadRead, type LoadRead } from './tauri-work-status';

const BYTES_PER_GB = 1024 ** 3;
/** One reading takes about 40 ms of a core, so away from Work it comes a third as often as there. */
const ASK_MS = 15_000;
/** Two readings make a rate; Rust gives everybody who asks within four seconds the same one. */
const SECOND_ASK_MS = 5000;

/** How busy this Mac is, in the few figures of the bar at the foot of the window. */
export interface ComputerLine {
  /** `null` until a second reading makes a rate. */
  cpuPercent: number | null;
  /** The same in cores; `null` as `cpuPercent` is. */
  cpuCores: number | null;
  coreCount: number;
  memoryPercent: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  /** macOS itself says that memory is short. */
  isMemoryShort: boolean;
  /** How many ports are listened on; `null`: not told. */
  ports: number | null;
}

/** `none`: this system tells nothing of itself, now or later. */
export type ThisComputer = ComputerLine | 'reading' | 'unread' | 'none';

const share = (used: number, total: number) => (total <= 0 ? 0 : Math.min(100, Math.round((used / total) * 100)));

interface Figures {
  cpuCores: number | null;
  coreCount: number;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
}

const lineOf = ({ cpuCores, coreCount, memoryUsedBytes, memoryTotalBytes }: Figures, isMemoryShort: boolean, ports: number | null): ComputerLine => ({
  cpuPercent: cpuCores === null ? null : share(cpuCores, coreCount),
  cpuCores,
  coreCount,
  memoryPercent: share(memoryUsedBytes, memoryTotalBytes),
  memoryUsedGb: Math.round(memoryUsedBytes / BYTES_PER_GB),
  memoryTotalGb: Math.round(memoryTotalBytes / BYTES_PER_GB),
  memoryUsedBytes,
  memoryTotalBytes,
  isMemoryShort,
  ports,
});

let now: ThisComputer = 'reading';
/** When Work last told a reading of its own, which is then newer than any the bar would ask for. */
let toldAtMs = -Infinity;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function say(next: ThisComputer) {
  now = next;
  for (const listener of listeners) listener();
}

/** The first reading after a pause has no rate: what was known of the cores stands until the next. */
function sayLine(line: ComputerLine) {
  say(line.cpuPercent === null && typeof now === 'object' ? { ...line, cpuPercent: now.cpuPercent, cpuCores: now.cpuCores } : line);
}

/** A reading of Work's, so that the bar and the screen never say two figures of one computer. */
export function tellThisComputer({ status, mac, ports }: LoadRead): void {
  if (status !== 'read' || mac === null) return;
  toldAtMs = performance.now();
  sayLine(lineOf(mac, mac.pressure !== 'normal', ports && new Set(ports.flatMap(row => row.ports)).size));
}

/** Reads this computer while `isOn` and the page is seen. */
export function useThisComputer(isOn: boolean): ThisComputer {
  useEffect(() => {
    if (!isOn) return undefined;
    let isOver = false;
    let next: CancelDelay | undefined;
    let lacksRate = false;
    const isSeen = () => document.visibilityState === 'visible';
    const load = createSwitchedRead(() => setLoadRead(true), ASK_MS);
    const leaves = readsLoad();
    const ask = async () => {
      next = undefined;
      if (isOver || !isSeen()) return;
      if (performance.now() - toldAtMs < ASK_MS) lacksRate = false;
      else {
        const reply = await load.ask(async () => (isSeen() && !isOver ? readThisComputer() : 'unwanted'));
        if (isOver || !isSeen()) return;
        if (reply.kind === 'ok') {
          const read = reply.value;
          lacksRate = read?.kind === 'read' && read.cpuCores === null;
          if (read?.kind === 'read') sayLine(lineOf(read, read.isMemoryShort, read.ports));
          else if (read?.kind === 'unread' && read.why === 'no-source') return say('none');
          else {
            load.tellAgain();
            say('unread');
          }
        } else if (reply.kind === 'failed') {
          load.tellAgain();
          say('unread');
        }
      }
      next = pollAgain(() => void ask(), lacksRate ? SECOND_ASK_MS : ASK_MS);
    };
    const onSeen = () => {
      if (isSeen()) {
        if (next === undefined) void ask();
        return;
      }
      next?.();
      next = undefined;
      load.tellAgain();
      void setLoadRead(false);
    };
    document.addEventListener('visibilitychange', onSeen);
    void ask();
    return () => {
      isOver = true;
      next?.();
      document.removeEventListener('visibilitychange', onSeen);
      leaves();
      say('reading');
    };
  }, [isOn]);
  return useSyncExternalStore(subscribe, () => now, () => 'reading');
}
