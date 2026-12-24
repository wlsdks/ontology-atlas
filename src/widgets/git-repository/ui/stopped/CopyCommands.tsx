import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { Button } from "@/shared/ui";

interface TerminalCommand {
  command: string;
  label: string;
}

/**
 * Commands of a terminal, each with its copy press. A command is never cut: two of them differ only at
 * their end. Where one does not fit beside its press, every press goes under its command.
 */
export function CopyCommands({ commands, className }: { commands: readonly TerminalCommand[]; className?: string }) {
  const longest = Math.max(...commands.map(({ command }) => command.length));
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {commands.map((each) => (
        <CopyCommand key={each.command} {...each} width={longest} labels={commands.map(({ label }) => label)} />
      ))}
    </div>
  );
}

function CopyCommand({ command, label, width, labels }: TerminalCommand & { width: number; labels: readonly string[] }) {
  const t = useTranslations("atlasGit");
  const { state, copy } = useCopyFeedback();
  const answer = state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1.5">
      <code
        style={{ minWidth: `calc(${width}ch + 1.5rem)` }}
        className="flex h-8 flex-1 items-center rounded-chip bg-[color:var(--color-panel)] px-3 font-mono text-body whitespace-nowrap text-[color:var(--color-text-primary)]"
      >
        {command}
      </code>
      <Button size="sm" variant="outline" onClick={() => void copy(command)} className="grid">
        {/* Every press is as wide as the widest of them, and keeps that under its answer. */}
        {labels.map((each) =>
          each === label ? null : <span key={each} aria-hidden className="invisible col-start-1 row-start-1">{each}</span>,
        )}
        <span aria-hidden={answer !== null || undefined} className={cn("col-start-1 row-start-1", answer !== null && "invisible")}>{label}</span>
        <span role="status" className="col-start-1 row-start-1">{answer}</span>
      </Button>
    </div>
  );
}
