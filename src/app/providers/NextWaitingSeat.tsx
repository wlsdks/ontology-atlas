import { useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';

import { nextWaitingKeys } from '@/shared/lib/keyboard/next-waiting-key';
import { blockingSurfaceOpen } from '@/shared/lib/keyboard/use-destination-shortcuts';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';
import { useToast } from '@/shared/ui';
import { nextWaitingTask, pageAsks, useTaskAsks } from '@/widgets/work-monitor';

const WORK = '/work-status/';

/** From every screen of the app: one key opens the next task whose agent waits for an answer, with the keyboard on its question. */
export function NextWaitingSeat() {
  const hydrated = useHydrated();
  return hydrated && isWorkStatusAvailable() ? <Seat /> : null;
}

function Seat() {
  const t = useTranslations('navRail');
  const toast = useToast();
  const router = useRouter();
  const navigate = useNavigate({ from: '/$locale' });
  const asks = useTaskAsks(true);
  const goToNext = () => {
    if (blockingSurfaceOpen()) return;
    const { pathname, search } = router.latestLocation;
    const onShow = stripLocalePrefix(pathname) === WORK && 'task' in search && typeof search.task === 'string' ? search.task : null;
    const task = nextWaitingTask(asks, onShow);
    if (task === null) return void toast.show(t('nobodyWaits'), 'info');
    pageAsks.goTo(task);
    if (task !== onShow) void navigate({ to: '/$locale/work-status/', search: { task } });
  };
  useTypingShortcuts(nextWaitingKeys().map((combo) => ({ combo, inFields: true, once: true, onFire: goToNext })));
  return null;
}
