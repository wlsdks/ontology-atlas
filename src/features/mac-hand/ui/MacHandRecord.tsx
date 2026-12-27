import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { HandAtWork, HandRecord, HandStep } from '../contract';
import { useHandPress } from '../model/use-hand-press';
import { useAppInSentence, useParticle, useTimeOfDay } from '../model/use-hand-words';
import { AppIcon } from './AppIcon';
import { AskMacos } from './AskMacos';
import { HandFailure } from './HandFailure';
import { MacHandSteps } from './MacHandSteps';
import { PermissionSteps } from './PermissionSteps';

interface MacHandRecordProps {
  record: HandRecord;
  /** Its work that still waits after the turn. */
  waiting: HandAtWork | null;
  isListAddedTo: boolean;
  onGoOn: (send: boolean) => void;
}

/** What the hand did in one app in one turn, as Atlas read it and never as the agent told it. */
export function MacHandRecord({ record, waiting, isListAddedTo, onGoOn }: MacHandRecordProps) {
  const t = useTranslations('macHandRecord');
  const { press, pressing, failure } = useHandPress();
  const { title, detail } = useEndingWords(record, waiting);
  const waitsForMacos = waiting?.waits === 'permission' || waiting?.waits === 'app-permission';
  const goOn = async () => {
    const went = await press('go-on', () => offerAndPress('hand_go_on', { conversation: record.conversation, whileInFront: false }));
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
        {record.steps.length > 0 ? <MacHandSteps work={record} isNamed={false} /> : null}
        {waiting?.waits === 'permission' ? <PermissionSteps isListAddedTo={isListAddedTo} className="mt-1" /> : null}
        {waiting ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {waitsForMacos ? <AskMacos isLoud={false} /> : null}
            <Button variant="outline" size="sm" className="w-fit" data-testid="mac-hand-go-on" busy={pressing === 'go-on'} onClick={() => void goOn()}>{t('goOn')}</Button>
          </div>
        ) : null}
        <HandFailure sentence={failure} />
      </div>
    </section>
  );
}

function useEndingWords({ ending, steps, app, readAt }: HandRecord, waiting: HandAtWork | null): { title: string; detail: string | null } {
  const t = useTranslations('macHandRecord');
  const particle = useParticle();
  const timeOfDay = useTimeOfDay();
  const appSaid = useAppInSentence()(app);
  const time = readAt === null ? null : timeOfDay(readAt);
  /** How an act is told, and its words: a text by what was written, a key by itself, anything else by its part. */
  const told = (step: Pick<HandStep, 'act' | 'part' | 'text'>, kind: 'object' | 'topic') => {
    const said = step.act === 'write' ? (step.text === null ? 'set' : 'write') : step.act === 'menu' ? 'press' : step.act;
    const word = spelledOutInProse(said === 'write' ? step.text! : step.part);
    return { said, words: { part: word, text: word, josa: particle(word, kind) } } as const;
  };
  const act = (part: string, kind: 'object' | 'topic' = 'object') => told(steps.findLast((step) => step.part === part) ?? { act: 'press', part, text: null }, kind);
  const last = steps.at(-1);
  const upTo = () => {
    if (!last) return null;
    const { said, words } = told(last, 'object');
    return t(`upTo.${said}`, words);
  };
  switch (ending.kind) {
    case 'shown': {
      const what = spelledOutInProse(ending.what);
      const within = ending.within === null ? null : spelledOutInProse(ending.within);
      const josa = particle(what, 'subject');
      return {
        title: within === null ? t('shown.alone', { what, josa }) : t('shown.within', { what, within, josa }),
        detail: time === null ? t('shown.untimed', { app: appSaid.app }) : t('shown.detail', { app: appSaid.app, time }),
      };
    }
    case 'changed': {
      const { said, words } = act(ending.after);
      return { title: t(`changed.${said}`, words), detail: ending.new === null ? null : t('changed.detail', { what: spelledOutInProse(ending.new) }) };
    }
    case 'nothing-changed': {
      const { said, words } = act(ending.after);
      return { title: t(`nothing.${said}`, words), detail: time === null ? null : t('nothing.detail', { time }) };
    }
    case 'cannot-tell':
      return { title: t('cannotTell.title'), detail: t('cannotTell.detail', { app: appSaid.app }) };
    case 'only-looked':
      return { title: t('onlyLooked.title'), detail: t('onlyLooked.detail', { app: appSaid.app }) };
    case 'stopped': {
      if (ending.sent !== null) {
        const { said, words } = act(ending.sent, 'topic');
        const became = steps.findLast((step) => step.part === ending.sent)?.became;
        const isKnown = became === 'changed' || became === 'nothing';
        return { title: t('stopped.title'), detail: t(`stopped.${isKnown ? 'sent' : 'maybe'}.${said}`, words) };
      }
      const done = upTo();
      return { title: t('stopped.title'), detail: done === null ? t('stopped.nothing') : `${done} ${t('stopped.after')}` };
    }
    case 'waits-for-front':
      return { title: t(waiting ? 'front.waits' : 'front.waited', { app: appSaid.app, josa: appSaid.object }), detail: waiting ? t('front.detail') : upTo() };
    case 'permission-off': {
      const done = upTo() ?? t('permission.nothing');
      if (waiting?.waits === 'app-permission') return { title: t('permission.asked', { app: appSaid.app, josa: appSaid.object }), detail: `${done} ${t('permission.detail')}` };
      return { title: t(waiting ? 'permission.off' : 'permission.wasOff'), detail: waiting ? `${done} ${t('permission.detail')}` : done };
    }
  }
}
