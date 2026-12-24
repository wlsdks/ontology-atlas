import { useEffect, useMemo, useRef, useState } from 'react';

import type { CancelDelay } from '@/shared/lib/scheduling/delays';
import { readUntilInTime } from '@/shared/lib/work-status/late-read';
import { readCommandLine, type CommandLineRead } from '@/shared/lib/work-status/tauri-work-status';

/** The pause after a command Rust refused to read. A late one says its own. */
const REFUSED_AGAIN_MS = 1000;

/**
 * Rust's reading of each command Running shows waiting (`commandsToRead`), by the command as sent:
 * asked while the page is shown until it is answered, so masking and cutting follow the same rule as
 * a session file's step. A command no longer waiting is forgotten. O(commands).
 */
export function useCommandReads(commands: readonly string[], visible: boolean): ReadonlyMap<string, CommandLineRead> {
  const [reads, setReads] = useState<ReadonlyMap<string, CommandLineRead>>(() => new Map());
  if ([...reads.keys()].some(command => !commands.includes(command))) setReads(new Map([...reads].filter(([command]) => commands.includes(command))));
  /** How to withdraw each ask still on its way; `null` once it was answered. */
  const asked = useRef(new Map<string, CancelDelay | null>());
  useEffect(() => {
    const live = new Set(commands);
    for (const [command, withdraw] of asked.current) {
      if (live.has(command) && (visible || withdraw === null)) continue;
      withdraw?.();
      asked.current.delete(command);
    }
    if (!visible) return;
    for (const command of commands) {
      if (asked.current.has(command)) continue;
      asked.current.set(command, readUntilInTime({
        read: () => readCommandLine(command),
        answered: read => {
          asked.current.set(command, null);
          if (read) setReads(current => new Map(current).set(command, read));
        },
        failed: () => undefined,
        // Without its reading a card has neither Allow nor Deny, so no refusal is final.
        failedAgainMs: REFUSED_AGAIN_MS,
      }));
    }
  }, [commands, visible]);
  useEffect(() => {
    const held = asked.current;
    return () => {
      for (const withdraw of held.values()) withdraw?.();
      held.clear();
    };
  }, []);
  return useMemo(
    () => new Map(commands.flatMap(command => {
      const read = reads.get(command);
      return read ? [[command, read] as const] : [];
    })),
    [commands, reads],
  );
}
