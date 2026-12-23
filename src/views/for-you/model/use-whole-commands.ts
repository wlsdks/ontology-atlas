import { useEffect, useMemo, useRef, useState } from 'react';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import type { CancelDelay } from '@/shared/lib/scheduling/delays';
import { COMMAND_AGAIN_MS, readUntilInTime } from '@/shared/lib/work-status/late-read';
import { readCommandLine } from '@/shared/lib/work-status/tauri-work-status';

import type { ForYouAskRow } from './for-you-row';

/**
 * Whether Rust reads each waiting command whole, with nothing cut or masked, asked per command until
 * it answers in time. A command with no entry is still being read; one Rust could not read is not whole.
 */
export function useWholeCommands(rows: readonly ForYouAskRow[]): ReadonlyMap<string, boolean> {
  // NUL never occurs in a command, so a command's own line breaks survive the round trip.
  const joined = [...new Set(rows.flatMap((row) => (row.command === null ? [] : [row.command])))].join('\0');
  const commands = useMemo(() => (joined ? joined.split('\0') : []), [joined]);
  const [whole, setWhole] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const asked = useRef(new Map<string, CancelDelay>());
  useEffect(() => {
    for (const [command, withdraw] of asked.current) {
      if (commands.includes(command) || whole.has(command)) continue;
      withdraw();
      asked.current.delete(command);
    }
    for (const command of commands) {
      if (asked.current.has(command)) continue;
      const settle = (is: boolean) => setWhole((was) => new Map(was).set(command, is));
      asked.current.set(command, readUntilInTime({
        read: () => readCommandLine(command),
        answered: (read) => settle(read?.whole === true),
        failed: (error) => {
          reportWebviewError('unhandledrejection', error);
          settle(false);
        },
        pauseMs: COMMAND_AGAIN_MS,
      }));
    }
  }, [commands, whole]);
  useEffect(() => {
    const held = asked.current;
    return () => {
      for (const withdraw of held.values()) withdraw();
      held.clear();
    };
  }, []);
  return whole;
}

/** The asks with each command's reading: allowed here only what the card can show whole. */
export function withCommandReads(rows: readonly ForYouAskRow[], whole: ReadonlyMap<string, boolean>): readonly ForYouAskRow[] {
  return rows.map((row) => {
    if (row.command === null || row.answer !== 'reading') return row;
    const read = whole.get(row.command);
    return read === undefined ? row : { ...row, answer: read ? 'here' : 'there' };
  });
}
