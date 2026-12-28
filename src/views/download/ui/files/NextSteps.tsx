import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import type { ReleaseFile, SitePlatform } from '../../lib/release/release-files';
import { Shot } from './Shot';
import { BODY_CLASS, HEADING_CLASS, ITEM_TITLE_CLASS } from './text-class';

const TITLE_ID = 'download-next-title';
const PLATE_CLASS = 'min-w-0 overflow-hidden rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-canvas)]';

/** What a person does once the file is here, up to the first task; the first step is their system's. */
export function NextSteps({ platform, files }: { platform: SitePlatform; files: readonly ReleaseFile[] }) {
  const t = useTranslations('download.files.next');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-next">
      <h2 id={TITLE_ID} className={HEADING_CLASS}>
        {t('title')}
      </h2>
      <ol className="mt-4 grid min-w-0 gap-6 md:grid-cols-[minmax(0,320fr)_minmax(0,415fr)] xl:grid-cols-[minmax(0,320fr)_minmax(0,415fr)_minmax(0,593fr)]">
        <Step number={1} title={t(`${platform}.title`)} text={t(`${platform}.text`)}>
          <div className={cn(PLATE_CLASS, 'flex flex-col items-center justify-center gap-3 px-4 py-6 text-center')}>
            <img src="/gateway/download-app-icon.webp" alt="" width={80} height={80} loading="lazy" decoding="async" />
            <ul className="min-w-0 font-[family-name:var(--font-terminal)] text-code leading-code text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
              {files.map((file) => (
                <li key={file.fileName}>{file.fileName}</li>
              ))}
            </ul>
          </div>
        </Step>
        <Step number={2} title={t('folder.title')} text={t('folder.text')}>
          <div className={PLATE_CLASS}>
            <Shot name="download-start" alt={t('folder.alt')} className="h-full object-cover object-left-top" />
          </div>
        </Step>
        <Step number={3} title={t('task.title')} text={t('task.text')} className="md:col-span-2 xl:col-span-1">
          <div className={cn(PLATE_CLASS, 'pb-3')}>
            <Shot name="download-task" alt={t('task.alt')} />
          </div>
        </Step>
      </ol>
    </section>
  );
}

/** Its words and its picture share the row's two tracks, so every picture starts on one line. */
function Step({ number, title, text, className, children }: { number: number; title: string; text: string; className?: string; children: ReactNode }) {
  return (
    <li className={cn('row-span-2 grid min-w-0 grid-rows-subgrid gap-y-4', className)}>
      <div className="min-w-0">
        <h3 className={cn(ITEM_TITLE_CLASS, 'flex gap-2.5')}>
          <span aria-hidden className="tabular-nums text-[color:var(--color-text-tertiary)]">
            {number}
          </span>
          {title}
        </h3>
        <p className={cn(BODY_CLASS, 'mt-1')}>{text}</p>
      </div>
      {children}
    </li>
  );
}
