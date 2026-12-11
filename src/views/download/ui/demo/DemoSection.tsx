import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { MotionToggle } from '@/shared/ui/controls/motion-toggle';
import { availableDemoClips } from '../../model/demo-clips';
import { SectionIntro } from '../SectionIntro';
import { DemoStage } from './DemoStage';

/**
 * The recorded take of the app, a committed file; without one attached the section does not render.
 * The take loops while in view, so its pause sits beside its heading, not only in the footer.
 */
export function DemoSection({ motionLabels }: { motionLabels: { pause: string; play: string } }) {
  const t = useTranslations('download');
  if (availableDemoClips().length === 0) return null;

  return (
    <section
      id="demo"
      data-testid="gateway-demo-section"
      className={cn(PAGE_GUTTER, 'mt-[var(--gateway-section-gap)] w-full scroll-mt-24')}
    >
      <div className={cn(PAGE_COLUMN, 'min-w-0')}>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0">
            <SectionIntro title={t('demoHeading')} />
          </div>
          <MotionToggle labels={motionLabels} testId="gateway-demo-motion-toggle" className="touch-hit-expand gap-1.5" />
        </div>
        <div className="mt-8 max-w-[64rem]">
          <DemoStage />
        </div>
      </div>
    </section>
  );
}
