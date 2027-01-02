import { memo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import { cn } from '@/shared/lib/cn';
import { AskedThing } from '@/widgets/work-monitor';

import type { TalkRow } from '../../../model/talk/talk-rows';
import { Decided, RowFrame } from './RowFrame';
import { TERMINAL_CLASS } from './talk-classes';
import { useShownCommand } from './use-shown-command';

/** What the person was asked, and what they picked at its right. */
export const Picks = ({ picks }: { picks: Extract<TalkRow, { kind: 'picks' }>['picks'] }) => picks.map(({ question, answer }) => (
  <RowFrame key={question} testId="talk-picks" title={spelledOut(question)} label="" end={<Decided>{spelledOut(answer)}</Decided>} />
));

export function Record({ said, about, isBackInTerminal }: Extract<TalkRow, { kind: 'record' }>) {
  const t = useTranslations('workStatus.conversation');
  const { shown, whole } = useShownCommand()(about);
  const became = isBackInTerminal ? t('answeredThere') : t(said === 'asked' ? 'asked' : 'refused');
  return <RowFrame testId="talk-record" hint={whole} label="" title={<span className={cn(TERMINAL_CLASS, 'block truncate')}>{shown}</span>} end={said === 'refused' ? <Decided>{became}</Decided> : became} />;
}

const PRESSED_OF = { planAllowed: 'planGo', planKept: 'planKeep' } as const;

/** A plan the person was asked about, and what they said to it. It opens to the plan. */
export const PlanRecord = memo(function PlanRecord({ became, about, plan, isBackInTerminal, onPress }: Omit<Extract<TalkRow, { kind: 'plan' }>, 'kind' | 'id'> & { onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const ofCard = useTranslations('workStatus.answerHere');
  const [isOpen, setIsOpen] = useState(false);
  const shown = spelledOut(about);
  const said = became === 'asked' ? t(isBackInTerminal ? 'answeredThere' : 'asked') : ofCard(PRESSED_OF[became]);
  return (
    <RowFrame
      testId="talk-plan"
      ground="page"
      title={shown}
      label={[shown, said].filter(Boolean).join(', ')}
      end={became === 'asked' ? said : <Decided>{said}</Decided>}
      isOpen={isOpen}
      onPress={plan.trim() === '' ? undefined : () => { onPress(); setIsOpen(!isOpen); }}
    >
      <div data-testid="talk-plan-text"><AskedThing what={{ kind: 'plan', plan }} /></div>
    </RowFrame>
  );
});
