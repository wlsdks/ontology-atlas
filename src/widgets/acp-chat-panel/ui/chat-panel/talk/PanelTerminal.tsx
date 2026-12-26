import { useEffect, useState } from 'react';

import { openTerminal, TerminalPane, type OpenTerminal } from '@/features/terminal';
import { terminalLink } from '@/shared/lib/terminal-host/tauri-terminal-link';

/** The terminal `id` drawn whole. Taking it away ends nothing in it. */
export default function PanelTerminal({ id, name, onLeave }: { id: string; name: string; onLeave: () => void }) {
  const [terminal, setTerminal] = useState<OpenTerminal | null>(null);
  useEffect(() => {
    const opened = openTerminal(terminalLink(id));
    setTerminal(opened);
    opened.focus();
    return () => opened.close();
  }, [id]);
  return terminal ? <TerminalPane terminal={terminal} name={name} onLeave={onLeave} /> : null;
}
