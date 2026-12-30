import { useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { enterCommand } from '@/features/talk-box';
import type { TaskTalk } from '@/shared/lib/agent-chat/talk/task-talk';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';

import { lapsedSignInOf } from '../../../model/talk/talk-seat';
import { AgentsLink } from '../AgentsLink';
import { StageStrip } from '../StageStrip';

const NOTHING_TO_HEAR = () => () => {};
const LOGIN = '/login';
const WORDS = { entered: 'entered', unsure: 'unsure', refused: 'byHand' } as const;

export interface SignInStripProps {
  account: StartedTask['account'];
  terminal: string;
  talk: TaskTalk | null;
  onFocusTerminal: () => void;
}

/** Under a terminal whose agent stopped as its account is no longer signed in: one press enters the command that signs in right there. */
export function SignInStrip({ account, terminal, talk, onFocusTerminal }: SignInStripProps) {
  const t = useTranslations('workStatus.signInLapsed');
  const lapsed = useSyncExternalStore(talk?.subscribe ?? NOTHING_TO_HEAR, () => lapsedSignInOf(talk?.read().talk ?? null));
  /** What came of the press, for the turn it was pressed under. */
  const [pressed, setPressed] = useState<{ turn: string; is: 'goesThere' | keyof typeof WORDS } | null>(null);
  const strip = useRef<HTMLSpanElement>(null);
  if (lapsed === null) return null;
  const stands = pressed?.turn === lapsed ? pressed.is : null;
  const isAsked = stands === null || stands === 'goesThere';
  const signIn = async () => {
    if (stands !== null) return;
    setPressed({ turn: lapsed, is: 'goesThere' });
    const is = await enterCommand(terminal, LOGIN);
    // It may take a moment, in which the person can have gone to write elsewhere.
    const focused = document.activeElement;
    if (focused === null || focused === document.body || strip.current?.contains(focused)) onFocusTerminal();
    setPressed({ turn: lapsed, is });
  };
  return (
    <StageStrip
      testId="work-sign-in"
      text={isAsked ? t('says', { name: account?.name ?? 'none' }) : t(WORDS[stands])}
      action={isAsked ? (
        <span ref={strip} className="flex flex-none gap-2">
          <AgentsLink door="accounts" />
          <Button size="xs" variant="primary" data-testid="work-sign-in-again" aria-disabled={stands === 'goesThere' || undefined} onClick={() => void signIn()}>{t('press')}</Button>
        </span>
      ) : undefined}
    />
  );
}
