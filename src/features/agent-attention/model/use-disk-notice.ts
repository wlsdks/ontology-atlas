import { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { readDiskRunningOut } from '@/shared/lib/work-status/tauri-build-output';

import { attentionBridgeAvailable, sendNotification } from './attention-bridge';
import { attention } from './attention-switches';

/** How often Rust asks the disk itself. */
const ASK_MS = 60_000;
const BYTES_PER_GB = 1_000_000_000;

/**
 * Tells the person once that a disk runs out although Atlas clears build output by itself, and again only
 * after the amount they chose was free. Builds stop whichever window is in front, so focus does not matter.
 */
export function useDiskNotice(): void {
  const t = useTranslations('agentAttention.notice.diskShort');
  const isTold = useRef(false);
  const ask = useEffectEvent(async () => {
    const freeBytes = await readDiskRunningOut();
    if (freeBytes === undefined) return;
    if (freeBytes === null) isTold.current = false;
    else if (!isTold.current && attention.systemNotification.read()) {
      isTold.current = await sendNotification(t('title', { free: Math.floor(freeBytes / BYTES_PER_GB) }), t('body'));
    }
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
