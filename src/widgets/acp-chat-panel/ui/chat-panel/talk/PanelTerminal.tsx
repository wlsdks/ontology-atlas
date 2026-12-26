import { useEffect, useRef, useState } from 'react';

import { openTerminal, TerminalPane, type OpenTerminal } from '@/features/terminal';
import { terminalLink } from '@/shared/lib/terminal-host/tauri-terminal-link';

/** The terminal `id` drawn whole. Taking it away ends nothing in it. */
export default function PanelTerminal({ id, name, isTurnedTo, onLeave }: { id: string; name: string; /** The person pressed for it, so the first key is meant for it. */ isTurnedTo: boolean; onLeave: () => void }) {
  const [terminal, setTerminal] = useState<OpenTerminal | null>(null);
  const isOnPurpose = useRef(isTurnedTo);
  useEffect(() => {
    const opened = openTerminal(terminalLink(id));
    setTerminal(opened);
    opened.focus({ isOnPurpose: isOnPurpose.current });
    return () => opened.close();
  }, [id]);
  return terminal ? <TerminalPane terminal={terminal} name={name} onLeave={onLeave} /> : null;
}
