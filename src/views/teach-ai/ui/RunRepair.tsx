import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useAgentDoctor } from '@/features/acp-doctor';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { selectOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { SignInWay } from '@/shared/lib/agent-chat/sign-in-way';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { Button, buttonVariants, useToast } from '@/shared/ui';
import { SignInWays } from '@/shared/ui/agent-dock/sign-in-ways';
import { Link } from '@/shared/ui/routing/link';

import type { RunFailure } from './use-run-failure';

interface Props {
  repair: RunFailure['repair'];
  size?: 'xs' | 'sm';
  variant?: 'outline';
  /** Goes on once the person is signed in. */
  onSignedIn: () => void;
  /** The press that only tries again; it is not there where signing in goes on by itself. */
  children: ReactNode;
}

/** The presses under a failed run: what ends the trouble, with a plain new try beside it where that may help. */
export function RunRepair({ repair, size = 'sm', variant, onSignedIn, children }: Props) {
  const t = useTranslations('acpChat.trouble');
  if (repair?.kind === 'signIn') return <SignIn runtimeId={repair.runtimeId} size={size} variant={variant} onSignedIn={onSignedIn} />;
  return (
    <>
      {children}
      {repair ? (
        <Link
          {...AGENTS_CHAT_ADDRESS}
          onClick={() => selectOnAgentsPage(repair.runtimeId)}
          data-testid="teach-agent-setup"
          className={`${buttonVariants({ size, variant })} flex-none`}
        >
          {t('launch.door')}
        </Link>
      ) : null}
    </>
  );
}

/** Asks which way to sign in to Claude, then signs in in the browser, as the chat's error card does. Until it ends, nothing else can use the sign-in. */
function SignIn({ runtimeId, size, variant, onSignedIn }: Pick<Props, 'size' | 'variant' | 'onSignedIn'> & { runtimeId: string }) {
  const t = useTranslations('acpChat');
  const tSignIn = useTranslations('agentSetup.signIn');
  const toast = useToast();
  const { signIn, signingIn, cancelSignIn, endingSignIn } = useAgentDoctor(runtimeId);
  const [choosingWay, setChoosingWay] = useState(false);
  const goOn = useLatestRef(onSignedIn);
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  const press = async (way: SignInWay) => {
    setChoosingWay(false);
    const end = await signIn(way);
    // A chat that waits for this sign-in on another screen hears it too.
    if (end === 'signedIn') announceAcpRuntimesChanged(runtimeId);
    if (!isHere.current) return;
    if (end === 'signedIn') goOn.current();
    else if (end === 'notFinished') toast.show(t('trouble.auth.signInFailed'), 'error');
  };
  return (
    <>
      {signingIn ? (
        <Button size={size} variant="outline" className="flex-none" disabled={endingSignIn} onClick={() => void cancelSignIn()} data-testid="teach-sign-in-stop">
          {tSignIn(endingSignIn ? 'stopping' : 'stop')}
        </Button>
      ) : null}
      <Button size={size} variant={variant} className="flex-none" disabled={signingIn || choosingWay} onClick={() => setChoosingWay(true)} data-testid="teach-sign-in">
        {t(signingIn ? 'doctor.signingIn' : 'trouble.auth.signIn')}
      </Button>
      {choosingWay ? <div className="basis-full"><SignInWays onChoose={(way) => void press(way)} /></div> : null}
    </>
  );
}
