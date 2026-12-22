import { useEffect, useMemo, useRef, useState } from 'react';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { readCommandLine } from '@/shared/lib/work-status/tauri-work-status';

import type { ForYouAskRow } from './for-you-row';

/**
 * Whether Rust reads each waiting command whole, with nothing cut or masked, asked once per command.
 * A command with no entry is still being read; one Rust could not read is not whole.
 */
export function useWholeCommands(rows: readonly ForYouAskRow[]): ReadonlyMap<string, boolean> {
  // NUL never occurs in a command, so a command's own line breaks survive the round trip.
  const joined = [...new Set(rows.flatMap((row) => (row.command === null ? [] : [row.command])))].join('\0');
  const commands = useMemo(() => (joined ? joined.split('\0') : []), [joined]);
  const [whole, setWhole] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const command of commands) {
      if (asked.current.has(command)) continue;
      asked.current.add(command);
      const settle = (is: boolean) => setWhole((was) => new Map(was).set(command, is));
      readCommandLine(command).then(
        (read) => settle(read?.whole === true),
        (error: unknown) => {
          reportWebviewError('unhandledrejection', error);
          settle(false);
        },
      );
    }
  }, [commands]);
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
