import { cn } from '@/shared/lib/cn';

/** The commands an agent left running, each on one line as it was written; nothing where none is known by name. */
export function LeftCommands({ commands, className }: { commands: readonly string[]; className?: string }) {
  // Keyed by place, for one command can run twice.
  return commands.map((command, at) => (
    <code key={at} data-testid="acp-left-command" title={command} className={cn('block min-w-0 max-w-full truncate font-mono text-label leading-label text-[color:var(--color-text-primary)]', className)}>
      {command}
    </code>
  ));
}
