import { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { autoClearOffer } from '@/shared/lib/preferences/auto-clear-offer-preference';
import { loadRead } from '@/shared/lib/preferences/work-status-preferences';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { computerPanel } from '@/shared/lib/work-status/computer-panel';
import { readBuildOutput } from '@/shared/lib/work-status/tauri-build-output';
import { useToast } from '@/shared/ui';

import { useWorkRepository } from '../../model/use-work-repository';
import { isWorthMeasuring, offeredGb } from './auto-clear-offer';

const EACH_LOOK_MS = 30 * 60_000;
/** A figure nobody asks after for 15 seconds is given up. */
const MEASURING_MS = 2000;
/** The person may look at another window, or read another notice, when there is something to say. */
const UNSEEN_MS = 10_000;

/** What the looks at one repository found so far. */
interface Seen {
  measuredAtFree: number | null;
  isMeasuring: boolean;
  isOver: boolean;
}

/**
 * Says that build cache piled up, with the way to where it can be cleared by itself: once each time Atlas runs, until the
 * person presses or closes it. Whoever has the rule on in a repository that is looked at is told nothing.
 */
export function AutoClearOffer() {
  const { root } = useWorkRepository(true);
  const t = useTranslations('agentAttention.notice.autoClearOffer');
  const toast = useToast();
  const isSaid = useRef(false);

  /** Milliseconds until the next look; `null` when there is none. */
  const look = useEffectEvent(async (repository: string, seen: Seen): Promise<number | null> => {
    if (isSaid.current || !autoClearOffer.read()) return null;
    // The panel shows nothing of the disk while its reads are off.
    if (!loadRead.read()) return EACH_LOOK_MS;
    const reply = await readBuildOutput(repository, 'space');
    if (reply.kind !== 'ok' || seen.isOver) return EACH_LOOK_MS;
    const disk = reply.value;
    if (disk?.kind !== 'offered' || disk.rule === null) return EACH_LOOK_MS;
    if (disk.rule.keepsFree !== null) {
      autoClearOffer.write(false);
      return null;
    }
    if (!seen.isMeasuring && isWorthMeasuring(disk, seen.measuredAtFree)) {
      seen.isMeasuring = true;
      seen.measuredAtFree = disk.freeBytes;
      await readBuildOutput(repository, 'output');
      return MEASURING_MS;
    }
    if (disk.isMeasuring) return MEASURING_MS;
    seen.isMeasuring = false;
    // The panel may have read it before; one given up, as when the Mac slept, is read anew at the next look.
    seen.measuredAtFree = disk.figure === null ? null : seen.measuredAtFree ?? disk.freeBytes;
    const size = offeredGb(disk);
    if (size === null) return EACH_LOOK_MS;
    // The panel shows the row itself; somebody who looks elsewhere would miss a message that goes by itself.
    if (computerPanel.isOpen() || !document.hasFocus()) return UNSEEN_MS;
    isSaid.current = true;
    const isAnswered = () => autoClearOffer.write(false);
    const open = () => {
      isAnswered();
      computerPanel.open();
    };
    toast.show(t('message', { size }), 'info', { label: t('open'), onClick: open }, { waits: true, onClosed: isAnswered });
    return null;
  });

  useEffect(() => {
    if (root === null) return undefined;
    let next: CancelDelay | null = null;
    const seen: Seen = { measuredAtFree: null, isMeasuring: false, isOver: false };
    const again = () => {
      void look(root, seen).then((ms) => {
        if (!seen.isOver && ms !== null) next = pollAgain(again, ms);
      });
    };
    again();
    return () => {
      seen.isOver = true;
      next?.();
    };
  }, [root]);
  return null;
}
