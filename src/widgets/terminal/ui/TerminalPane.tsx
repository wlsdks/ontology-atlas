import '@xterm/xterm/css/xterm.css';
import './terminal.css';

import { Terminal as LibraryTerminal } from '@xterm/xterm';
import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { watchDroppedFiles } from '../input/dropped-files';
import type { OpenTerminal } from '../model/open-terminal';
import { FindBar } from './FindBar';

export interface TerminalPaneProps {
  terminal: OpenTerminal;
  /** What a screen reader calls it: the task and the program. */
  name: string;
  /** Reads the output aloud and lets a screen reader move through the lines. */
  readerMode?: boolean;
  /** The person pressed the key that leaves the terminal; the screen says where the focus goes. */
  onLeave: () => void;
}

/** Shows one open terminal and fills its place. Taking the pane away keeps the terminal as it is. */
export function TerminalPane({ terminal, name, readerMode = false, onLeave }: TerminalPaneProps) {
  const t = useTranslations('terminal');
  const hintId = useId();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const { hasEnded, problem } = useSyncExternalStore(terminal.onStatus, terminal.status);
  const [isFinding, setIsFinding] = useState(false);
  const [isDraggedOver, setIsDraggedOver] = useState(false);
  const leave = useEffectEvent(onLeave);

  useEffect(() => {
    const host = hostRef.current!;
    const takeOut = terminal.show(host, { find: () => setIsFinding(true), leave: () => leave() });
    const stopWatchingDrops = watchDroppedFiles(host, {
      over: setIsDraggedOver,
      drop(text) {
        terminal.type(text);
        terminal.focus();
      },
    });
    return () => {
      stopWatchingDrops();
      takeOut();
      setIsFinding(false);
      setIsDraggedOver(false);
    };
  }, [terminal]);

  useEffect(() => terminal.setName(name, hintId), [terminal, name, hintId]);

  const tooMuchOutput = t('tooMuchOutput');
  useEffect(() => {
    LibraryTerminal.strings.tooMuchOutput = tooMuchOutput;
    terminal.setReaderMode(readerMode);
  }, [terminal, readerMode, tooMuchOutput]);

  function closeFind() {
    setIsFinding(false);
    terminal.focus();
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--terminal-background)]">
      <p id={hintId} hidden>
        {t('leaveHint')}
      </p>
      {/* The padding is outside the measured box: the terminal reads its place's own height. */}
      <div className="flex min-h-0 flex-1 flex-col px-4 py-3">
        <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden" />
      </div>
      {isFinding && <FindBar terminal={terminal.library} onClose={closeFind} />}
      {isDraggedOver && (
        <p className="pointer-events-none absolute inset-x-4 bottom-3 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] px-3 py-2 text-body text-[color:var(--color-text-primary)]">
          {t('drop')}
        </p>
      )}
      <div role="status">{hasEnded && <p className="border-t border-[color:var(--color-divider)] px-4 py-2 text-body text-[color:var(--color-text-secondary)]">{t('ended')}</p>}</div>
      <div role="alert">{problem !== null && <p className="border-t border-[color:var(--color-divider)] px-4 py-2 text-body text-[color:var(--color-status-warning)]">{t('problem')}</p>}</div>
    </div>
  );
}
