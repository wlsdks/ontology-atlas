import { Maximize2 } from 'lucide-react';
import { useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { waitsForPerson } from '@/widgets/work-monitor';

import type { Slot } from '../../../model/work/side-by-side';
import type { DeskState } from '../../../model/work/work-desk';
import type { RowStandings } from '../list/use-row-standings';
import type { Middle } from '../middle/use-middle';
import type { TaskRow } from '../open/use-what-is-open';
import { TalkSwitch } from '../talk/TalkSwitch';
import { TaskTabs } from '../terminals/TaskTabs';
import type { Startables } from '../terminals/use-startables';
import { aloneKeyWords } from './side-keys';

export interface SideHeadProps {
  slot: Slot;
  row: TaskRow;
  name: string;
  /** Whether it has the keyboard, and with it what the title bar's keys act on. */
  isOpen: boolean;
  middle: Middle;
  state: DeskState;
  standings: RowStandings;
  agents: Startables['agents'];
  idPrefix: string;
  /** The tab of the same task that stands at the other side. */
  tabOpposite: string | null | undefined;
  onPress: (slot: Slot) => void;
  onAlone: (slot: Slot) => void;
  onFocus: () => void;
  nameRef: RefObject<HTMLButtonElement | null>;
  children?: ReactNode;
}

/** The tabs of one side over its own terminal, and what makes it the only one. A press anywhere in it leads to that side first. */
export function SideHead({ slot, row, name, isOpen, middle, state, standings, agents, idPrefix, tabOpposite, onPress, onAlone, onFocus, nameRef, children }: SideHeadProps) {
  const t = useTranslations('workStatus.startWork.sides');
  const { task } = row;
  const stands = standings.standsOf(row);
  const hasComeOver = useRef(false);
  /** The press that led here does no more than that: a second one opens the menu of the name. */
  const onClickCapture = (event: MouseEvent) => {
    if (!hasComeOver.current) return;
    hasComeOver.current = false;
    const target = event.target as Element;
    if (target.closest('[data-tab-close]') || !target.closest('[role="tab"][aria-selected="true"]')) return;
    event.preventDefault();
    event.stopPropagation();
    onFocus();
  };
  return (
    <div
      role="group"
      aria-label={name}
      data-testid="work-side-head"
      data-slot={slot}
      data-open={isOpen || undefined}
      onPointerDownCapture={({ button }) => {
        hasComeOver.current = !isOpen && button === 0;
        if (hasComeOver.current) onPress(slot);
      }}
      // Between the presses there is nothing to take the keyboard from the terminal.
      onMouseDown={(event) => {
        if (!(event.target as Element).closest('button, input')) event.preventDefault();
      }}
      onClickCapture={onClickCapture}
      className="flex min-w-0 flex-1 items-center gap-1"
    >
      <TaskTabs
        key={task.id}
        task={task}
        name={name}
        shownPlain={middle.plain?.id ?? null}
        isAsking={stands ? stands.is === 'waits' : waitsForPerson(row.session)}
        web={middle.web}
        state={state}
        agents={agents}
        idPrefix={idPrefix}
        isTakenOffBelow={false}
        onFocus={onFocus}
        nameRef={nameRef}
        side={{ hasKeyboard: isOpen, tabOpposite }}
      />
      <IconButton label={t('onlyThis')} title={`${t('onlyThis')} ${aloneKeyWords()}\n${t('othersGoOn')}`} size="lg" data-testid="work-side-alone" onClick={() => onAlone(slot)} className="size-(--control-h-md) flex-none rounded-card hover:bg-[color:var(--color-overlay-2)]">
        <Maximize2 size={ICON_SIZE.md} aria-hidden />
      </IconButton>
      {children}
      {middle.canChoosePlace || (!middle.isCovered && middle.agentTalk.offer === 'first') ? <><span className="flex-1" /><TalkSwitch place={middle.agentTalk.place} isLocked={!middle.canChoosePlace} onChoose={middle.turnTo} /></> : null}
    </div>
  );
}
