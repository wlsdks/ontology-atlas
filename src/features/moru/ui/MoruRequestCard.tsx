import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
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
const SEE_ALL_AFTER_MS = 2_000;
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
  const tPermission = useTranslations('agentTalk.permission');
  const { ask } = request;
  const raw = ask.kind === 'command' ? ask.command : ask.kind === 'outsideAccess' ? ask.path : null;
  const words = raw === null ? null : spelledOut(raw);
  const folder = ask.kind === 'command' ? ask.folder : null;
  const where = ask.kind !== 'command' || folder === null ? null : displayFolderPath(spelledOut(folder), ask.ownFolder);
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
    <div className="relative w-[312px] max-w-full px-4 pt-3.5 pb-4">
      <p className="mr-7 break-keep font-[var(--font-weight-signature)]">
        {ask.kind === 'command' ? tPermission('commandTitle') : ask.kind === 'outsideAccess' ? tPermission('title') : t('mark.needsYou')}
      </p>
      {words !== null ? (
        <code ref={wordsRef} data-testid="moru-request-words" className="mt-1.5 line-clamp-2 font-mono text-body leading-body [overflow-wrap:anywhere] whitespace-pre-wrap">
          {words}
        </code>
      ) : null}
      {ask.kind === 'command' ? (
        <p ref={whereRef} title={folder ?? undefined} className="mt-2 line-clamp-3 whitespace-pre-wrap break-keep text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
          {where === null ? t('ask.whereUnsaid') : t('ask.where', { folder: where })}
        </p>
      ) : null}
      {ask.kind === 'inThePanel' ? <Wants ask={ask} /> : null}
      {words === null ? <CardButtons key="talk" buttons={[{ label: t('openTalk'), act: onSeeAll }]} />
        : request.read === 'reading' ? <StillReading key="reading" isCommand={ask.kind === 'command'} onSeeAll={onSeeAll} />
          : request.read === 'whole' && isShownWhole ? <CardButtons key="answers" buttons={answers} />
            : <CardButtons key="whole" buttons={[{ label: t('ask.whole'), act: onSeeAll }]} />}
      {/* Last for the Tab key, whose first stop is an answer. */}
      <IconButton label={t('ask.putAway')} className="absolute top-3.5 right-4 size-5" onClick={onPutAway}>
        <X size={ICON_SIZE.md} aria-hidden />
      </IconButton>
    </div>
  );
}

/** What a request answered in the panel would do, and to which file. */
function Wants({ ask: { action, files, title } }: { ask: Extract<MoruAsk, { kind: 'inThePanel' }> }) {
  const t = useTranslations('moru.ask.wants');
  const [file] = files;
  const isOfFiles = action === 'edit' || action === 'delete' || action === 'read';
  const wants = action === 'execute' ? t('execute')
    : !isOfFiles || file === undefined ? null
      : files.length > 1 ? t('files', { count: files.length })
        : t.rich(action, { file: () => <MiddleCutName key="file" path={spelledOut(file)} keepEnd={FILE_ENDING_KEPT} testId="moru-request-file" className="text-[color:var(--color-text-primary)]" /> });
  if (wants === null) {
    if (title === null) return null;
    return <p data-testid="moru-request-title" className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{spelledOut(title)}</p>;
  }
  return <p className="mt-1.5 flex min-w-0 whitespace-pre text-[color:var(--color-text-secondary)]">{wants}</p>;
}

/** What stands where the buttons will: that the command is being read, then, when that takes long, the way to all of it. */
function StillReading({ isCommand, onSeeAll }: { isCommand: boolean; onSeeAll: () => void }) {
  const t = useTranslations('moru.ask');
  const [isLate, setLate] = useState(false);
  useEffect(() => holdFor(() => setLate(true), SEE_ALL_AFTER_MS), []);
  if (isLate) return <CardButtons buttons={[{ label: t('whole'), act: onSeeAll }]} />;
  return <p role="status" data-testid="moru-request-reading" className="mt-3.5 flex h-8 items-center text-[color:var(--color-text-tertiary)]">{isCommand ? t('reading') : null}</p>;
}

interface CardAnswer {
  label: string;
  variant?: 'outline';
  act: () => void;
}

/**
 * Buttons that take no press in their first {@link NO_PRESS_YET_MS} on the card, so none meant for what
 * stood there before lands on them. Keyed on what they do.
 */
function CardButtons({ buttons }: { buttons: readonly CardAnswer[] }) {
  const [takesPress, setTakesPress] = useState(false);
  useEffect(() => holdFor(() => setTakesPress(true), NO_PRESS_YET_MS), []);
  return (
    <div
      inert={!takesPress}
      data-testid="moru-request-answers"
      className="mt-3.5 grid grid-flow-col auto-cols-fr gap-2"
    >
      {buttons.map(({ label, variant, act }) => (
        <Button key={label} variant={variant} size="sm" onClick={firstPress(() => { if (takesPress) act(); })}>{label}</Button>
      ))}
    </div>
  );
}
