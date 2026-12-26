import { useTranslations } from 'use-intl';

import { compareText } from '@/shared/lib/locale-text/text-order';
import { controlClass } from '@/shared/ui/control-class';
import { Tooltip } from '@/shared/ui/hints/tooltip';

import type { HandAtWork, PickRow } from '../contract';
import { useHandState } from '../model/use-hand-state';
import { useWorkTitle } from '../model/use-hand-words';
import { AppIconAtWork } from './AppIcon';

/** The app each conversation works in now, on the rail of every screen; a press opens that conversation. */
export function MacHandAtWork({ onOpen }: { onOpen: (conversation: string) => void }) {
  const state = useHandState();
  if (!state?.isOffered) return null;
  const inOrder = state.atWork.filter(({ isTurnOpen }) => isTurnOpen).toSorted((one, other) => compareText(one.lastActAt, other.lastActAt));
  const latest = new Map(inOrder.map((work) => [work.conversation, work]));
  return [...latest.values()].map((work) => (
    <AtWork key={work.conversation} work={work} pick={state.picks.find(({ id }) => id === work.app.id) ?? null} onOpen={() => onOpen(work.conversation)} />
  ));
}

function AtWork({ work, pick, onOpen }: { work: HandAtWork; pick: PickRow | null; onOpen: () => void }) {
  const t = useTranslations('macHandTalk');
  const title = useWorkTitle(work, pick);
  return (
    <Tooltip content={title} side="right">
      <button
        type="button"
        aria-label={t('atWork.open', { title })}
        data-testid="mac-hand-at-work"
        onClick={onOpen}
        className={controlClass({ shape: 'icon', size: 'lg', className: 'size-11' })}
      >
        <AppIconAtWork app={work.app} size="rail" />
      </button>
    </Tooltip>
  );
}
