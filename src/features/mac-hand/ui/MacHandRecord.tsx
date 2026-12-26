import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { HandAtWork, HandRecord, HandStep } from '../contract';
import { useHandPress } from '../model/use-hand-press';
import { useParticle, useTimeOfDay } from '../model/use-hand-words';
import { AppIcon } from './AppIcon';
import { HandFailure } from './HandFailure';

/** What the hand did in one app in one turn, as Atlas read it and never as the agent told it. `waiting` is its work that still waits after the turn. */
export function MacHandRecord({ record, waiting, onGoOn }: { record: HandRecord; waiting: HandAtWork | null; onGoOn: (send: boolean) => void }) {
  const t = useTranslations('macHandRecord');
  const { press, pressing, failure } = useHandPress();
  const { title, detail } = useEndingWords(record, waiting);
  const goOn = async () => {
    const went = await press('go-on', 'hand_go_on', { conversation: record.conversation, whileInFront: false });
    if (went) onGoOn(went.did.send);
  };
  return (
    <section aria-label={title} data-testid="mac-hand-record" data-ending={record.ending.kind} data-record={record.id} className="flex items-start gap-3 py-1">
      <AppIcon app={record.app} size="row" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="break-keep wrap-anywhere text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {title}
          {record.ending.kind === 'shown' ? <Check aria-hidden size={ICON_SIZE.lg} className="ml-1.5 inline text-[color:var(--color-status-success)]" /> : null}
        </p>
        {detail ? <p className="break-keep wrap-anywhere text-body leading-body text-[color:var(--color-text-secondary)]">{detail}</p> : null}
        {waiting ? <Button variant="outline" size="sm" className="mt-2 w-fit" data-testid="mac-hand-go-on" busy={pressing === 'go-on'} onClick={() => void goOn()}>{t('goOn')}</Button> : null}
        <HandFailure sentence={failure} />
      </div>
    </section>
  );
}

function useEndingWords({ ending, steps, app, readAt }: HandRecord, waiting: HandAtWork | null): { title: string; detail: string | null } {
  const t = useTranslations('macHandRecord');
  const particle = useParticle();
  const timeOfDay = useTimeOfDay();
  const time = readAt === null ? null : timeOfDay(readAt);
  /** How an act is told, and its words: a text by what was written, a key by itself, anything else by its part. */
  const told = (step: Pick<HandStep, 'act' | 'part' | 'text'>) => {
    const said = step.act === 'write' ? (step.text === null ? 'set' : 'write') : step.act === 'menu' ? 'press' : step.act;
    const word = said === 'write' ? step.text! : step.part;
    return { said, words: { part: word, text: word, object: particle(word, 'object'), topic: particle(word, 'topic') } } as const;
  };
  const act = (part: string) => told(steps.findLast((step) => step.part === part) ?? { act: 'press', part, text: null });
  const last = steps.at(-1);
  const upTo = () => {
    if (!last) return null;
    const { said, words } = told(last);
    return t(`upTo.${said}`, words);
  };
  switch (ending.kind) {
    case 'shown': {
      const { what, within } = ending;
      const subject = particle(what, 'subject');
      return {
        title: within === null ? t('shown.alone', { what, subject }) : t('shown.within', { what, within, subject }),
        detail: time === null ? t('shown.untimed', { app: app.name }) : t('shown.detail', { app: app.name, time }),
      };
    }
    case 'changed': {
      const { said, words } = act(ending.after);
      return { title: t(`changed.${said}`, words), detail: ending.new === null ? null : t('changed.detail', { what: ending.new }) };
    }
    case 'nothing-changed': {
      const { said, words } = act(ending.after);
      return { title: t(`nothing.${said}`, words), detail: time === null ? null : t('nothing.detail', { time }) };
    }
    case 'cannot-tell':
      return { title: t('cannotTell.title'), detail: t('cannotTell.detail', { app: app.name }) };
    case 'only-looked':
      return { title: t('onlyLooked.title'), detail: t('onlyLooked.detail', { app: app.name }) };
    case 'stopped': {
      if (ending.sent !== null) {
        const { said, words } = act(ending.sent);
        return { title: t('stopped.title'), detail: t(`stopped.sent.${said}`, words) };
      }
      const done = upTo();
      return { title: t('stopped.title'), detail: done === null ? t('stopped.nothing') : `${done} ${t('stopped.after')}` };
    }
    case 'waits-for-front':
      return { title: t(waiting ? 'front.waits' : 'front.waited', { app: app.name, object: particle(app.name, 'object') }), detail: waiting ? t('front.detail') : upTo() };
    case 'permission-off': {
      const done = upTo() ?? t('permission.nothing');
      return { title: t(waiting ? 'permission.off' : 'permission.wasOff'), detail: waiting ? `${done} ${t('permission.detail')}` : done };
    }
  }
}
