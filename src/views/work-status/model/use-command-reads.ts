import { useEffect, useMemo, useRef, useState } from 'react';

import type { CancelDelay } from '@/shared/lib/scheduling/delays';
import { COMMAND_AGAIN_MS, LATE, readUntilInTime, type Late } from '@/shared/lib/work-status/late-read';
import { readCommandLine, type CommandLineRead } from '@/shared/lib/work-status/tauri-work-status';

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
        // Without its reading a card has neither Allow nor Deny, so no refusal is final.
        read: () => readCommandLine(command).catch((): Late => LATE),
        answered: read => {
          asked.current.set(command, null);
          if (read) setReads(current => new Map(current).set(command, read));
        },
        failed: () => undefined,
        pauseMs: COMMAND_AGAIN_MS,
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
