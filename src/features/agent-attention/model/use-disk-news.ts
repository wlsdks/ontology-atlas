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
 * message in the app, kept until they look at the window. That it can clear no more is that and a system
 * notice, as builds stop whichever window is in front: once, and again only after the amount they chose was free.
 *
 * macOS shows no banner over the app in front, and none for the first notice an app ever sends: it asks
 * whether to allow them instead. So that question comes when the rule is switched on, by a notice nothing depends on.
 */
export function useDiskNews(): void {
  const t = useTranslations('agentAttention.notice');
  const toast = useToast();
  const router = useRouter();
  const navigate = useNavigate({ from: '/$locale' });
  const wasOn = useRef<boolean | null>(null);
  const isShortTold = useRef(false);
  const isShortSaid = useRef(false);
  const saidBytes = useRef<number | null>(null);
  const saidAt = useRef(-Infinity);

  const show = (message: string, tone: 'info' | 'warning') => {
    const open = () => void navigate(withSearch(DESTINATION_ADDRESS.workStatus, { view: 'resources' }));
    toast.show(message, tone, { label: t('diskCleared.open'), onClick: open }, { waits: true });
  };
  // Resources says it itself.
  const isOnResources = () => router.latestLocation.search.view === 'resources';
  const tellOn = async ({ isOn }: RuleNews) => {
    const isNew = isOn && wasOn.current === false;
    wasOn.current = isOn;
    if (isNew && attention.systemNotification.read()) await sendNotification(t('diskRuleOn.title'), t('diskRuleOn.body'));
  };
  const sayShort = ({ shortFreeBytes }: RuleNews) => {
    if (shortFreeBytes === null) isShortSaid.current = false;
    else if (!isShortSaid.current && document.hasFocus()) {
      isShortSaid.current = true;
      if (!isOnResources()) show(t('diskShort.message', { free: wholeGb(shortFreeBytes) }), 'warning');
    }
  };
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
    if (isOnResources()) return;
    saidAt.current = performance.now();
    show(t('diskCleared.message', { size }), 'info');
  };
  const ask = useEffectEvent(async () => {
    const news = await readRuleNews();
    if (news.kind !== 'ok') return;
    sayCleared(news.value);
    sayShort(news.value);
    await tellOn(news.value);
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
