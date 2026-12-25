import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslations } from 'use-intl';

import type { RuleNews } from '@/shared/contract/work-status';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { withSearch } from '@/shared/lib/navigation/app-address';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { readRuleNews } from '@/shared/lib/work-status/tauri-build-output';
import { useToast } from '@/shared/ui';

import { attentionBridgeAvailable, sendNotification } from './attention-bridge';
import { attention } from './attention-switches';

/** The answer waits in Rust's memory. */
const ASK_MS = 10_000;
/** A disk that fills all day is cleared again and again: what was cleared since is said at once. */
const SAYS_EACH_MS = 10 * 60_000;
const BYTES_PER_GB = 1_000_000_000;
const wholeGb = (bytes: number) => Math.floor(bytes / BYTES_PER_GB);

/**
 * What Atlas does with build output by itself, on whatever screen the person is. That it cleared some is a
 * message in the app, kept until they look at the window. That it can clear no more is a system notice, as
 * builds stop whichever window is in front: once, and again only after the amount they chose was free.
 */
export function useDiskNews(): void {
  const t = useTranslations('agentAttention.notice');
  const toast = useToast();
  const router = useRouter();
  const navigate = useNavigate({ from: '/$locale' });
  const isShortTold = useRef(false);
  const saidBytes = useRef<number | null>(null);
  const saidAt = useRef(-Infinity);

  const tellShort = async ({ shortFreeBytes }: RuleNews) => {
    if (shortFreeBytes === null) isShortTold.current = false;
    else if (!isShortTold.current && attention.systemNotification.read()) {
      isShortTold.current = await sendNotification(t('diskShort.title', { free: wholeGb(shortFreeBytes) }), t('diskShort.body'));
    }
  };
  const sayCleared = ({ gainedBytes }: RuleNews) => {
    // A page that was loaded again did not hear what was said before.
    saidBytes.current ??= gainedBytes;
    const size = wholeGb(gainedBytes - saidBytes.current);
    if (size < 1 || !document.hasFocus() || performance.now() - saidAt.current < SAYS_EACH_MS) return;
    saidBytes.current = gainedBytes;
    // Resources says it itself.
    if (router.latestLocation.search.view === 'resources') return;
    saidAt.current = performance.now();
    const open = () => void navigate(withSearch(DESTINATION_ADDRESS.workStatus, { view: 'resources' }));
    toast.show(t('diskCleared.message', { size }), 'info', { label: t('diskCleared.open'), onClick: open }, { waits: true });
  };
  const ask = useEffectEvent(async () => {
    const news = await readRuleNews();
    if (news.kind !== 'ok') return;
    sayCleared(news.value);
    await tellShort(news.value);
  });

  useEffect(() => {
    if (!attentionBridgeAvailable()) return undefined;
    let isOver = false;
    let cancel: CancelDelay | null = null;
    const again = () => {
      void ask().then(() => {
        if (!isOver) cancel = pollAgain(again, ASK_MS);
      });
    };
    again();
    return () => {
      isOver = true;
      cancel?.();
    };
  }, []);
}
