import { useEffect, useMemo, useRef, useState } from 'react';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { readCommandLine, type CommandLineRead } from '@/shared/lib/work-status/tauri-work-status';

/**
 * Rust's reading of each command Running shows waiting (`commandsToRead`), by the command as sent:
 * asked once per command while the page is shown, so masking and cutting follow the same rule as
 * a session file's step. A command no longer waiting is forgotten. O(commands).
 */
export function useCommandReads(commands: readonly string[], visible: boolean): ReadonlyMap<string, CommandLineRead> {
  const [reads, setReads] = useState<ReadonlyMap<string, CommandLineRead>>(() => new Map());
  if ([...reads.keys()].some(command => !commands.includes(command))) setReads(new Map([...reads].filter(([command]) => commands.includes(command))));
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const live = new Set(commands);
    for (const command of asked.current) if (!live.has(command)) asked.current.delete(command);
    if (!visible) return;
    for (const command of commands) {
      if (asked.current.has(command)) continue;
      asked.current.add(command);
      readCommandLine(command).then(
        read => {
          if (read && asked.current.has(command)) setReads(current => new Map(current).set(command, read));
        },
        (error: unknown) => {
          asked.current.delete(command);
          reportWebviewError('unhandledrejection', error);
        },
      );
    }
  }, [commands, visible]);
  return useMemo(
    () => new Map(commands.flatMap(command => {
      const read = reads.get(command);
      return read ? [[command, read] as const] : [];
    })),
    [commands, reads],
  );
}
