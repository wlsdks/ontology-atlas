import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { availableDemoClips } from '../../model/demo-clips';
import { SectionIntro } from '../SectionIntro';
import { DemoStage } from './DemoStage';

/** The recorded take of the app, a committed file; without one attached the section does not render. */
export function DemoSection() {
  const t = useTranslations('download');
  if (availableDemoClips().length === 0) return null;

  return (
    <section
      id="demo"
      data-testid="gateway-demo-section"
      className={cn(PAGE_GUTTER, 'mt-[var(--gateway-section-gap)] w-full scroll-mt-24')}
    >
      <div className={cn(PAGE_COLUMN, 'min-w-0')}>
        <SectionIntro title={t('demoHeading')} />
        <div className="mt-8 max-w-[64rem]">
          <DemoStage />
        </div>
      </div>
    </section>
  );
}
