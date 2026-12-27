import { cn } from '@/shared/lib/cn';

/** An agent often starts a command with the way to its folder, which would fill the one line there is. */
const TO_ITS_FOLDER = /^cd (?:"[^"]*"|'[^']*'|\S+) && /;

/** The commands an agent left running, each on one line, whole in its tooltip; nothing where none is known by name. */
export function LeftCommands({ commands, className }: { commands: readonly string[]; className?: string }) {
  // Keyed by place, for one command can run twice.
  return commands.map((command, at) => (
    <code key={at} data-testid="talk-left-command" title={command} className={cn('block min-w-0 max-w-full truncate font-mono text-label leading-label text-[color:var(--color-text-primary)]', className)}>
      {command.replace(TO_ITS_FOLDER, '')}
    </code>
  ));
}
