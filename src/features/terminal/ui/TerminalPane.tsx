import '@xterm/xterm/css/xterm.css';
import './terminal.css';

import { Terminal as LibraryTerminal } from '@xterm/xterm';
import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { isApplePlatform } from '@/shared/lib/keyboard/command-key';

import { watchDroppedFiles } from '../input/dropped-files';
import type { OpenTerminal } from '../model/open-terminal';
import { defaultLook, type TerminalLook } from '../screen/look';
import { FindBar } from './FindBar';

interface TerminalPaneProps {
  terminal: OpenTerminal;
  /** What a screen reader calls it: the task and the program. */
  name: string;
  /** How it looks; Atlas's own look without one. Pass the same value until something in it changes. */
  look?: TerminalLook;
  /** Reads the output aloud and lets a screen reader move through the lines. */
  readerMode?: boolean;
  /** The screen around it says that the program ended, so the pane does not say it too. */
  isEndSaid?: boolean;
  /** The person pressed the key that leaves the terminal; the screen says where the focus goes. */
  onLeave: () => void;
}

/** Shows one open terminal and fills its place. Taking the pane away keeps the terminal as it is. */
export function TerminalPane({ terminal, name, look: givenLook, readerMode = false, isEndSaid = false, onLeave }: TerminalPaneProps) {
  const t = useTranslations('terminal');
  const [atlasLook] = useState(defaultLook);
  const look = givenLook ?? atlasLook;
  const hintId = useId();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const { hasEnded, problem } = useSyncExternalStore(terminal.onStatus, terminal.status);
  const [isFinding, setIsFinding] = useState(false);
  const [isDraggedOver, setIsDraggedOver] = useState(false);
  const leave = useEffectEvent(onLeave);

  // Before the terminal is shown, so that its first frame has the look.
  useEffect(() => terminal.setLook(look), [terminal, look]);

  useEffect(() => {
    const host = hostRef.current!;
    const takeOut = terminal.show(host, { find: () => setIsFinding(true), leave: () => leave() });
    const stopWatchingDrops = watchDroppedFiles(host, {
      over: setIsDraggedOver,
      drop(text) {
        terminal.type(text);
        terminal.focus({ isOnPurpose: true });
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
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" style={{ backgroundColor: look.theme.colours.ground }}>
      <p id={hintId} hidden>
        {t(isApplePlatform() ? 'leaveHint' : 'leaveHintLinux')}
      </p>
      <div ref={hostRef} className="min-h-0 flex-1" />
      {isFinding && <FindBar terminal={terminal} theme={look.theme} onClose={closeFind} />}
      {isDraggedOver && (
        <p className="pointer-events-none absolute inset-x-4 bottom-3 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] px-3 py-2 text-body text-[color:var(--color-text-primary)]">
          {t('drop')}
        </p>
      )}
      <div role="status">{hasEnded && !isEndSaid && <p className="border-t border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] px-4 py-2 text-body text-[color:var(--color-text-secondary)]">{t('ended')}</p>}</div>
      <div role="alert">{problem !== null && <p className="border-t border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] px-4 py-2 text-body text-[color:var(--color-status-warning)]">{t('problem')}</p>}</div>
    </div>
  );
}
