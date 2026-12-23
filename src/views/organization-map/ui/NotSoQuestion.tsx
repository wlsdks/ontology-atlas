import { useState } from 'react';
import { CircleSlash } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Button, IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { AnswerRef } from '../model/use-hand-writes';

/** The panel's one question about an answer: which one is asked about, and what pressing does. */
export interface NotSo {
  /** The answer whose question stands open, or `null`. */
  asked: AnswerRef | null;
  /** Why nothing can be written now, or `null`. */
  blocked: string | null;
  onAsk: (answer: AnswerRef, from: HTMLButtonElement) => void;
  onCancel: () => void;
  /** Settles once the ruling was written or refused. */
  onRuleOut: (answer: AnswerRef) => Promise<void>;
}

const same = (a: AnswerRef | null, b: AnswerRef) => a !== null && a.slug === b.slug && a.says === b.says && a.answer === b.answer;

export const isAsked = (notSo: NotSo | null, answer: AnswerRef) => notSo !== null && same(notSo.asked, answer);

/** The quiet mark at an answer's end that asks whether it holds. */
export function NotSoButton({ notSo, answer, label }: { notSo: NotSo; answer: AnswerRef; label: string }) {
  const open = isAsked(notSo, answer);
  return (
    <IconButton
      label={label}
      title={notSo.blocked ?? label}
      size="sm"
      hoverInk="strong"
      hoverSurface="lift"
      className="flex-none"
      disabled={notSo.blocked !== null}
      aria-expanded={open}
      onClick={(event) => (open ? notSo.onCancel() : notSo.onAsk(answer, event.currentTarget))}
      data-testid="organization-map-not-so"
    >
      <CircleSlash size={ICON_SIZE.sm} aria-hidden />
    </IconButton>
  );
}

/** Asked under the answer it is about: what the press does, and the press. */
export function NotSoQuestion({ notSo, answer, label }: { notSo: NotSo; answer: AnswerRef; label: string }) {
  const t = useTranslations('organization');
  const [writing, setWriting] = useState(false);
  const confirm = async () => {
    setWriting(true);
    await notSo.onRuleOut(answer);
    setWriting(false);
  };
  return (
    <div
      role="group"
      aria-label={label}
      data-testid="organization-map-not-so-question"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (!writing) notSo.onCancel();
      }}
      className="my-1 flex flex-col gap-2 rounded-chip border border-[color:var(--color-divider)] p-3"
    >
      <p className="text-label leading-label text-[color:var(--color-text-secondary)]">{t('map.hand.notSo.hint')}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={notSo.onCancel} disabled={writing} autoFocus data-testid="organization-map-not-so-cancel">
          {t('map.hand.cancel')}
        </Button>
        <Button variant="outline" size="sm" onClick={() => void confirm()} disabled={writing || notSo.blocked !== null} data-testid="organization-map-not-so-confirm">
          {t('map.hand.notSo.action')}
        </Button>
      </div>
    </div>
  );
}
