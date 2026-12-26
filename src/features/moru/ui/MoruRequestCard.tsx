import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui/controls/button';
import { IconButton } from '@/shared/ui/controls/controls';
import { MiddleCutName } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { MoruAsk, MoruRequest } from '../model/moru-talk';
import { useFits } from './use-fits';

/** Longer than a hand already on its way takes to stop. */
export const NO_PRESS_YET_MS = 500;
const FILE_ENDING_KEPT = 14;

interface MoruRequestCardProps {
  request: MoruRequest;
  onAnswer: (key: string, choice: 'allow_once' | 'reject_once') => void;
  onSeeAll: () => void;
  onPutAway: () => void;
}

/**
 * The open request, answered in place. Allow is drawn only when the whole request is on the card. It
 * never takes focus, so no key answers it until the person goes there. Keyed on the request.
 */
export function MoruRequestCard({ request, onAnswer, onSeeAll, onPutAway }: MoruRequestCardProps) {
  const t = useTranslations('moru');
  const tPermission = useTranslations('acpChat.permission');
  const { ask } = request;
  const raw = ask.kind === 'command' ? ask.command : ask.kind === 'outsideAccess' ? ask.path : null;
  const words = raw === null ? null : spelledOut(raw);
  const folder = ask.kind === 'command' ? ask.folder : null;
  const where = folder === null ? null : displayFolderPath(spelledOut(folder));
  const wordsRef = useRef<HTMLElement>(null);
  const whereRef = useRef<HTMLParagraphElement>(null);
  const wordsFit = useFits(wordsRef, words);
  const whereFits = useFits(whereRef, where);
  const isShownWhole = words === raw && (folder === null || spelledOut(folder) === folder) && wordsFit && whereFits;
  const answers: readonly CardAnswer[] = [
    { label: tPermission('reject'), variant: 'outline', act: () => onAnswer(request.key, 'reject_once') },
    { label: tPermission('allowOnce'), act: () => onAnswer(request.key, 'allow_once') },
  ];

  return (
    <div className="w-[312px] max-w-full px-4 pt-3.5 pb-4">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-keep font-[var(--font-weight-signature)]">
          {ask.kind === 'command' ? tPermission('commandTitle') : ask.kind === 'outsideAccess' ? tPermission('title') : t('mark.needsYou')}
        </p>
        <IconButton label={t('ask.putAway')} className="size-5 shrink-0" onClick={onPutAway}>
          <X size={ICON_SIZE.md} aria-hidden />
        </IconButton>
      </div>
      {words !== null ? (
        <code ref={wordsRef} data-testid="moru-request-words" className="mt-1.5 line-clamp-2 font-mono text-body leading-body [overflow-wrap:anywhere] whitespace-pre-wrap">
          {words}
        </code>
      ) : null}
      {ask.kind === 'command' ? (
        <p ref={whereRef} title={folder ?? undefined} className="mt-2 line-clamp-3 break-keep text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
          {where === null ? t('ask.whereUnsaid') : t('ask.where', { folder: where })}
        </p>
      ) : null}
      {ask.kind === 'inThePanel' ? <Wants ask={ask} /> : null}
      {words === null ? <CardButtons key="talk" buttons={[{ label: t('openTalk'), act: onSeeAll }]} />
        : request.read === 'reading' ? <CardButtons key="reading" buttons={answers} isUnread />
          : request.read === 'whole' && isShownWhole ? <CardButtons key="answers" buttons={answers} />
            : <CardButtons key="whole" buttons={[{ label: t('ask.whole'), act: onSeeAll }]} />}
    </div>
  );
}

/** What a request answered in the panel would do, and to which file. */
function Wants({ ask: { action, files } }: { ask: Extract<MoruAsk, { kind: 'inThePanel' }> }) {
  const t = useTranslations('moru.ask.wants');
  const [file] = files;
  const isOfFiles = action === 'edit' || action === 'delete' || action === 'read';
  const wants = action === 'execute' ? t('execute')
    : !isOfFiles || file === undefined ? null
      : files.length > 1 ? t('files', { count: files.length })
        : t.rich(action, { file: () => <MiddleCutName key="file" path={spelledOut(file)} keepEnd={FILE_ENDING_KEPT} testId="moru-request-file" className="text-[color:var(--color-text-primary)]" /> });
  if (wants === null) return null;
  return <p className="mt-1.5 flex min-w-0 whitespace-pre text-[color:var(--color-text-secondary)]">{wants}</p>;
}

interface CardAnswer {
  label: string;
  variant?: 'outline';
  act: () => void;
}

/**
 * Buttons that take no press in their first {@link NO_PRESS_YET_MS} on the card, so none meant for what
 * stood there before lands on them. Unread, they hold their room and are not drawn. Keyed on what they do.
 */
function CardButtons({ buttons, isUnread = false }: { buttons: readonly CardAnswer[]; isUnread?: boolean }) {
  const [takesPress, setTakesPress] = useState(false);
  useEffect(() => (isUnread ? undefined : holdFor(() => setTakesPress(true), NO_PRESS_YET_MS)), [isUnread]);
  return (
    <div
      inert={!takesPress}
      data-testid="moru-request-answers"
      className={cn('mt-3.5 grid grid-flow-col auto-cols-fr gap-2 transition-opacity duration-[var(--motion-fast)]', isUnread ? 'invisible' : !takesPress && 'opacity-40')}
    >
      {buttons.map(({ label, variant, act }) => (
        <Button key={label} variant={variant} size="sm" onClick={firstPress(() => { if (takesPress) act(); })}>{label}</Button>
      ))}
    </div>
  );
}
