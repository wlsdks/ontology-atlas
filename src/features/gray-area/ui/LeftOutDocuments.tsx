import { useTranslations } from 'use-intl';
import { docsVaultAddress } from '@/entities/docs-vault';
import type { GrayAreaLeftOut } from '@/shared/lib/project-source/tauri-gray-area';
import { Link } from '@/shared/ui/routing/link';

/** Few enough to stay above the answer; the rest are counted. */
const SHOWN = 5;

const FAULT = {
  'missing-uid': 'missing',
  'invalid-uid': 'invalid',
  'duplicate-uid': 'duplicate',
  'invalid-merged-uids': 'merged',
  'invalid-merged-uid': 'merged',
  'duplicate-merged-uid': 'merged',
  'primary-merged-uid-collision': 'merged',
} as const satisfies Record<GrayAreaLeftOut['reason'], string>;

/** The documents a check could not tell apart, each a way to open the one to repair. */
export function LeftOutDocuments({ documents, sentence }: { documents: readonly GrayAreaLeftOut[]; sentence: string }) {
  const t = useTranslations('grayArea.leftOut');
  return (
    <div className="space-y-2 rounded-card border border-[color:var(--color-amber-source-a35)] p-3" data-testid="gray-area-left-out">
      <p className="text-body leading-body text-[color:var(--color-text-primary)]">{sentence}</p>
      <ul className="space-y-1">
        {documents.slice(0, SHOWN).map(({ slug, reason }) => (
          <li key={slug} className="text-body leading-body">
            <Link {...docsVaultAddress({ slug })} aria-label={t('open', { path: `${slug}.md` })} className="break-all font-mono text-[color:var(--color-indigo-text-soft)] underline underline-offset-2">{slug}.md</Link>
            <span className="ml-2 text-[color:var(--color-text-secondary)]">{t(FAULT[reason])}</span>
          </li>
        ))}
      </ul>
      {documents.length > SHOWN ? <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('more', { count: documents.length - SHOWN })}</p> : null}
    </div>
  );
}
