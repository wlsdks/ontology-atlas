import { useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { typeCommand } from '@/features/talk-box';
import type { TaskTalk } from '@/shared/lib/agent-chat/talk/task-talk';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';

import { lapsedSignInOf } from '../../../model/talk/talk-seat';
import { AgentsLink } from '../AgentsLink';
import { StageStrip } from '../StageStrip';

const NOTHING_TO_HEAR = () => () => {};
const LOGIN = '/login';

export interface SignInStripProps {
  account: StartedTask['account'];
  terminal: string;
  talk: TaskTalk | null;
  onFocusTerminal: () => void;
}

/** Under a terminal whose agent stopped as its account is no longer signed in: one press types the command that signs in right there. */
export function SignInStrip({ account, terminal, talk, onFocusTerminal }: SignInStripProps) {
  const t = useTranslations('workStatus.signInLapsed');
  const lapsed = useSyncExternalStore(talk?.subscribe ?? NOTHING_TO_HEAR, () => lapsedSignInOf(talk?.read().talk ?? null));
  /** What came of the press, for the turn it was pressed under. */
  const [pressed, setPressed] = useState<{ turn: string; is: 'typed' | 'byHand' } | null>(null);
  if (lapsed === null) return null;
  const stands = pressed?.turn === lapsed ? pressed.is : null;
  const signIn = async () => {
    const isTyped = await typeCommand(terminal, LOGIN);
    setPressed({ turn: lapsed, is: isTyped ? 'typed' : 'byHand' });
    onFocusTerminal();
  };
  return (
    <StageStrip
      testId="work-sign-in"
      text={stands === null ? t('says', { name: account?.name ?? 'none' }) : t(stands)}
      action={stands === null ? (
        <span className="flex flex-none gap-2">
          <AgentsLink door="accounts" />
          <Button size="xs" variant="primary" data-testid="work-sign-in-again" onClick={() => void signIn()}>{t('press')}</Button>
        </span>
      ) : undefined}
    />
  );
}
