import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useMotionPaused } from '@/shared/motion/motion-pause';
import { BrandCompanion } from '@/shared/ui/marks/moru/brand-companion';
import { MoruPlayEntry } from './MoruPlayEntry';

/** Moru beside the section that plays with it: the companion to pet, and the way into its mini game. */
export function MoruGreeting({ className }: { className?: string }) {
  const moru = useTranslations('moru');
  const motionPaused = useMotionPaused();

  return (
    <div className={cn('flex min-w-0 flex-col items-start gap-3', className)}>
      <BrandCompanion
        context="welcome"
        stilled={motionPaused}
        labels={{ pause: moru('pause'), resume: moru('resume'), still: moru('still'), interact: moru('interact') }}
      />
      <MoruPlayEntry />
    </div>
  );
}
