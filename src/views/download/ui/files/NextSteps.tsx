import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import type { SitePlatform } from '../../lib/release/release-files';
import phone from '../phone/phone-page.module.css';
import { BODY_CLASS, HEADING_CLASS, ITEM_TITLE_CLASS } from './text-class';

const TITLE_ID = 'download-next-title';

/** What a person does once the file is here, up to the first task; the first step is their system's, and on a phone the link they sent. */
export function NextSteps({ platform }: { platform: SitePlatform | 'handheld' }) {
  const t = useTranslations('download.files.next');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-next">
      <h2 id={TITLE_ID} className={HEADING_CLASS}>
        {platform === 'handheld' ? t('handheld.heading') : t('title')}
      </h2>
      <ol className={cn(phone.steps, 'mt-10 grid min-w-0 gap-x-12 gap-y-8 md:grid-cols-3')}>
        {([platform, 'folder', 'task'] as const).map((step, index) => (
          <li key={step} className="min-w-0 border-t border-[color:var(--color-border-strong)] pt-4">
            <span aria-hidden className={cn(ITEM_TITLE_CLASS, 'tabular-nums text-[color:var(--color-text-tertiary)]')}>
              {index + 1}
            </span>
            <h3 className={cn(ITEM_TITLE_CLASS, 'mt-2 [text-wrap:balance]')}>{t(`${step}.title`)}</h3>
            <p className={cn(BODY_CLASS, 'mt-2')}>{t(`${step}.text`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
