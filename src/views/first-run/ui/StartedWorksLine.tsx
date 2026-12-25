import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

/** A work taken off as Work was left may still be listed for a moment, so the count is asked again. */
const ASK_AGAIN_MS = 5000;

/** How many works are on Work's list, running or kept from an earlier run: none in a browser or off a Mac. */
function useStartedWorkCount(): number {
  const nowMs = useVisibleClock(ASK_AGAIN_MS);
  const [count, setCount] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    const tell = (works: number) => {
      if (isCurrent) setCount(works);
    };
    // Work itself says why its list cannot be read; here an unread list offers nothing.
    startedWorkLink.list().then((works) => tell(works.is === 'done' ? works.value.length : 0), () => tell(0));
    return () => {
      isCurrent = false;
    };
  }, [nowMs]);
  return count;
}

/** The way to the works while no folder is open and no rail shows; nothing where there are none. */
export function StartedWorksLine() {
  const t = useTranslations('firstRun');
  const rail = useTranslations('navRail');
  const count = useStartedWorkCount();
  if (count === 0) return null;
  return (
    <Link to="/$locale/work-status/" data-testid="first-run-works" className={controlClass({ shape: 'link', tone: 'default', hoverInk: 'strong', className: 'gap-2.5 text-label' })}>
      <AtlasIcon name="workshop" size={16} />
      <span>
        <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{rail('workStatus')}</span>
        {' · '}
        {t('startedWorks', { count })}
      </span>
    </Link>
  );
}
