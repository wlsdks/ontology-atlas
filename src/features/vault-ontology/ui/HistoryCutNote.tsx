import { useLocale, useTranslations } from 'use-intl';

import type { CodeSource } from '@/shared/lib/open-vault/evidence-protocol';

/** Brings the commits a shallow clone left out. */
const FETCH_THE_REST = 'git fetch --unshallow';

const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** What a history that is cut short leaves unknown, in which folder, and the command that brings the rest. */
export function HistoryCutNote({ sources, className }: { sources: readonly CodeSource[]; className?: string }) {
  const t = useTranslations('codeFolder');
  const locale = useLocale();
  return <p data-testid="history-cut" className={className}>
    {t.rich('historyCut', {
      folder: new Intl.ListFormat(locale).format(sources.map(({ root }) => folderName(root))),
      count: sources.reduce((sum, { undated }) => sum + undated, 0),
      command: FETCH_THE_REST,
      code: (command) => <code className="select-all whitespace-nowrap font-mono text-[color:var(--color-text-primary)]">{command}</code>,
    })}
  </p>;
}
