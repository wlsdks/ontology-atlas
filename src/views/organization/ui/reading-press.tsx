import { useEffect, useRef, type FocusEvent } from 'react';
import { Plug } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { buttonVariants } from '@/shared/ui';
import { StopButton } from '@/shared/ui/controls/stop-button';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { readingStep } from '../model/reading-progress';

export interface StartReading {
  /** The files it was sent, in their order; `null` for one that ran on while the page was closed. */
  sent: readonly string[] | null;
  /** The composed paths of those it has read. */
  read: ReadonlySet<string>;
  /** How many documents it has written. */
  written: number;
  /** `ending`: the turn is over and the folder is read again. */
  phase: 'running' | 'asking' | 'stopping' | 'ending';
}

/** What a reading says of itself, wherever the page draws it. */
export function useReadingWords(agent: string) {
  const t = useTranslations('organization');
  const tCard = useTranslations('workCard');
  const locale = useLocale();
  // A line that stands alone elsewhere ends without a full stop: it gets one when a sentence follows.
  const [stop, space] = locale === 'ja' || locale === 'zh' ? ['。', ''] : ['.', ' '];
  const inOne = (first: string | null, next: string | null) => (first && next ? `${first}${/[.。]$/u.test(first) ? '' : stop}${space}${next}` : first ?? next ?? '');
  const step = ({ sent, read, written }: StartReading & { sent: readonly string[] }) => {
    switch (readingStep({ sent: sent.length, read: read.size, written })) {
      case 'written': return t('readingWritten', { count: written });
      case 'allRead': return t('readingAllRead');
      case 'reading': return read.size > 0 ? t('start.readingProgress', { agent, count: sent.length, read: read.size }) : t('readingSources', { count: sent.length });
    }
  };
  /** How far a reading has come, and how many of the page's `files` it leaves for the next one. */
  const progress = (now: StartReading, files: number) => {
    if (now.phase === 'stopping') return tCard('turn.stoppingTitle', { agent });
    const { sent } = now;
    if (sent === null) return now.phase === 'asking' ? t('start.readingAsks', { agent }) : t('readingTitle');
    const next = files - sent.length;
    return inOne(now.phase === 'asking' ? t('start.readingAsks', { agent }) : step({ ...now, sent }), next > 0 ? t('start.waitNext', { count: next }) : null);
  };
  return { inOne, progress };
}

/** Stops what runs; it can no longer once the turn is stopping or over. */
export function StopReading({ reading, onStop }: { reading: Pick<StartReading, 'phase'>; onStop: () => void }) {
  const t = useTranslations('teachAi');
  return <StopButton label={t('stop')} testId="organization-stop" onStop={onStop} disabled={reading.phase === 'stopping' || reading.phase === 'ending'} />;
}

/** The way to an agent, where the press that reads would stand. */
export function ConnectAgent({ look = 'primary' }: { look?: 'primary' | 'outline' }) {
  const t = useTranslations('organization');
  return (
    <Link {...AGENTS_CHAT_ADDRESS} data-testid="organization-agent-setup" className={buttonVariants({ size: 'sm', variant: look })}>
      <Plug size={ICON_SIZE.sm} aria-hidden />
      {t('start.connect')}
    </Link>
  );
}

const OPEN_DIALOG = '[aria-modal="true"]';

/**
 * The presses take turns in one place. When the one a person pressed gives way to the next, the focus
 * goes to that one, also after the dialog it had opened closes.
 */
export function usePressInPlace(press: string) {
  const ref = useRef<HTMLDivElement>(null);
  const isHeld = useRef(false);
  const focus = useFocusIntent();
  const last = useRef(press);
  useEffect(() => {
    if (last.current === press) return;
    last.current = press;
    if (!isHeld.current) return;
    focus.focus(() => (document.activeElement?.closest(OPEN_DIALOG) ? null : ref.current?.querySelector<HTMLElement>('button, a')));
  }, [focus, press]);
  return {
    ref,
    onFocus: () => {
      isHeld.current = true;
    },
    onBlur: ({ target, relatedTarget }: FocusEvent<HTMLDivElement>) => {
      // A press that can no longer act loses the focus by itself.
      const isTaken = target.matches(':disabled') || relatedTarget?.closest(OPEN_DIALOG);
      if (!isTaken) isHeld.current = false;
    },
  };
}
