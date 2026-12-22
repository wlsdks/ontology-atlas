import { useTranslations } from "use-intl";

/** The last lines Git or a hook wrote before it refused. */
export function GitsWords({ lines }: { lines: readonly string[] }) {
  const t = useTranslations("atlasGit");
  if (lines.length === 0) return null;
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={t("commitRefused.output")}
      data-testid="git-words"
      className="mt-2 max-h-66 overflow-y-auto overscroll-contain rounded-chip bg-[color:var(--color-panel)] px-4 py-3 font-mono text-label leading-body break-words whitespace-pre-wrap text-[color:var(--color-text-secondary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset [@media(max-height:759px)]:max-h-36"
    >
      {lines.join("\n")}
    </div>
  );
}
