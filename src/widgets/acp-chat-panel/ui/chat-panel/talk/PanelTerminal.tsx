import { useState, useSyncExternalStore } from 'react';

import { openTerminal, TerminalPane, type OpenTerminal } from '@/features/terminal';
import { terminalLink } from '@/shared/lib/terminal-host/tauri-terminal-link';

/** The page's side of the terminal `id`, open for as long as something draws it. */
function shownTerminal(id: string, isOnPurpose: boolean) {
  let opened: OpenTerminal | null = null;
  return {
    read: () => opened,
    subscribe: () => {
      const now = openTerminal(terminalLink(id));
      opened = now;
      now.focus({ isOnPurpose });
      return () => {
        now.close();
        opened = null;
      };
    },
  };
}

interface PanelTerminalProps {
  id: string;
  name: string;
  /** The person pressed for it, so the first key is meant for it. */
  isTurnedTo: boolean;
  onLeave: () => void;
}

/** One terminal drawn whole, for a `key` of its id. Taking it away ends nothing in it. */
export default function PanelTerminal({ id, name, isTurnedTo, onLeave }: PanelTerminalProps) {
  const [shown] = useState(() => shownTerminal(id, isTurnedTo));
  const terminal = useSyncExternalStore(shown.subscribe, shown.read);
  return terminal ? <TerminalPane terminal={terminal} name={name} onLeave={onLeave} /> : null;
}
