import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { MapEvidence } from '../model/use-map-evidence-states';

/** Brings the commits a shallow clone left out. */
const FETCH_THE_REST = 'git fetch --unshallow';

/** The command, and how a sentence sets it, for copy that holds `<code>{command}</code>`. */
export const FETCH_THE_REST_IN_COPY = {
  command: FETCH_THE_REST,
  code: (command: ReactNode) => <code className="select-all whitespace-nowrap font-mono text-[color:var(--color-text-primary)]">{command}</code>,
};

const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** The top folder of each repository whose history is cut short, once per concept it leaves untold. */
export function cutHistories(untold: MapEvidence['untold']): string[] {
  return [...untold.values()].filter((source) => source.reached).map((source) => source.root);
}

/** What a history that is cut short leaves unknown, in which folder, and the command that brings the rest; nothing where none is. */
export function HistoryCutNote({ untold, className }: { untold: MapEvidence['untold']; className?: string }) {
  const t = useTranslations('codeFolder');
  const locale = useLocale();
  const roots = cutHistories(untold);
  if (roots.length === 0) return null;
  return <p data-testid="history-cut" className={className}>
    {t.rich('historyCut', {
      folder: new Intl.ListFormat(locale).format([...new Set(roots)].map(folderName)),
      count: roots.length,
      ...FETCH_THE_REST_IN_COPY,
    })}
  </p>;
}
