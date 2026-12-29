import { Channel } from '@tauri-apps/api/core';

import { call } from '@/shared/lib/atlas-client/call';
import type { Attached } from '@/shared/contract/terminal';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { codedFailure } from '@/shared/lib/failures/failure-code';

import type { TerminalLink } from './terminal-link';

/** Calls one command of `src-tauri/src/app_shell/terminal.rs`; a refusal rejects with its code. */
async function command<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const invoke = nativeInvoke();
  if (!invoke) throw codedFailure('terminal-not-supported');
  try {
    return await invoke<T>(name, args);
  } catch (error) {
    const { code, detail } = parseNativeError(error);
    throw code ? codedFailure(code, detail) : error;
  }
}

/**
 * Whether a program runs in a plain terminal beside the person's shell, asked before closing it.
 * Null when it cannot be told: ask the person then too. A no comes at once, the rest after 0.3 s.
 */
export const terminalRunsProgram = (id: string): Promise<boolean | null> =>
  command('terminal_runs_program', { id });

/** The terminal `id` that Rust holds. It lives on when nothing listens. */
export function terminalLink(id: string): TerminalLink {
  let waiting = '';
  let sent: Promise<void> = Promise.resolve();
  let next: Promise<void> | null = null;
  let listener: { onProblem: (problem: unknown) => void } | null = null;
  const tell = (problem: unknown) => listener?.onProblem(problem);

  return {
    // One call at a time keeps the order; what is typed meanwhile goes together in the next.
    write(text) {
      waiting += text;
      if (!next) {
        const send = () => {
          const gathered = waiting;
          waiting = '';
          next = null;
          return command<void>('terminal_write', { id, text: gathered });
        };
        next = sent.then(send, send);
        sent = next;
      }
      return next;
    },
    async awaitsLine() {
      const reply = await call('terminal_awaits_line', { terminal: id });
      return reply.kind === 'ok' && reply.value.awaits;
    },
    resize(cols, rows) {
      command('terminal_resize', { id, cols, rows }).catch(tell);
    },
    drawn(bytes) {
      if (listener) command('terminal_drawn', { id, bytes }).catch(tell);
    },
    listen(onSize, onBytes, onProblem) {
      const own = { onProblem };
      listener = own;
      // The output may overtake the answer that says for which size it was drawn.
      let early: Uint8Array[] | null = [];
      const output = new Channel<ArrayBuffer>((message) => {
        if (listener !== own) return;
        const bytes = new Uint8Array(message);
        if (early) early.push(bytes);
        else onBytes(bytes);
      });
      const attached = command<Attached>('terminal_attach', { id, output });
      attached.then(
        ({ cols, rows }) => {
          if (listener !== own) return;
          onSize(cols, rows);
          const waited = early ?? [];
          early = null;
          waited.forEach(onBytes);
        },
        (problem: unknown) => {
          if (listener === own) onProblem(problem);
        },
      );
      return () => {
        if (listener === own) listener = null;
        // By its own number, so a listener that came since is not cut. Without an attach there is
        // nothing to leave, and `onProblem` was told why.
        attached.then(({ attach }) => command('terminal_detach', { id, attach })).catch(tell);
      };
    },
  };
}

/** Ends the terminal and what runs in it. */
export const endTerminal = (id: string): Promise<void> => command('terminal_end', { id });
