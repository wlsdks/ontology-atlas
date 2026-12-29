import { useTranslations } from 'use-intl';

/** Why older lines have no reason in a shallow clone, and what brings them. */
export function HistoryIsCut({ className }: { className?: string }) {
  const t = useTranslations('wikiParts.part');
  return <p data-testid="wiki-history-cut" className={className}>{t.rich('cut', { command: 'git fetch --unshallow', c: (words) => <code className="font-mono text-code">{words}</code> })}</p>;
}
