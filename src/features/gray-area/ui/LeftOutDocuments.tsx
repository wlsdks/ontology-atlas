import { useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { cn } from '@/shared/lib/cn';
import type { GrayAreaLeftOut } from '@/shared/lib/project-source/tauri-gray-area';
import { Link } from '@/shared/ui/routing/link';

import { NOTE, PathText, PRIMARY, TEXT_ACT } from './panel-parts';

/** Few enough to stay readable beside the findings; the rest are counted. */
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
export function LeftOutDocuments({ documents, sentence }: { documents: readonly GrayAreaLeftOut[]; sentence?: string }) {
  const t = useTranslations('grayArea');
  return (
    <div className="space-y-1.5" data-testid="gray-area-left-out">
      <p className={cn(PRIMARY, 'break-keep')}>{sentence ?? t('left', { count: documents.length })}</p>
      <ul className="space-y-3">
        {documents.slice(0, SHOWN).map(({ slug, reason }) => (
          <li key={slug}>
            <p className={NOTE}><PathText path={`${slug}.md`} className="text-[color:var(--map-panel-text-secondary)]" /></p>
            <p className={cn(NOTE, 'mt-0.5 break-keep')}>{t(`leftWhy.${FAULT[reason]}`)}</p>
            <Link {...docsVaultAddress({ slug })} aria-label={`${t('openDoc')}: ${slug}.md`} className={cn(TEXT_ACT, 'mt-1 text-body leading-body')}>{t('openDoc')}</Link>
          </li>
        ))}
      </ul>
      {documents.length > SHOWN ? <p className={NOTE}>{t('leftMore', { count: documents.length - SHOWN })}</p> : null}
    </div>
  );
}
