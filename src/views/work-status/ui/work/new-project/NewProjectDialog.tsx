import { useEffect, useEffectEvent, useId, useRef, type FormEvent, type MouseEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { formatSize } from '@/shared/lib/format-size';
import { isNewProjectCode as isCode, pickProjectPlace } from '@/shared/lib/new-project/new-project-link';
import { isSecondPressHere } from '@/shared/lib/overlays/second-press';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';
import { Button, CloseButton, Dialog } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

import { newProjectWindow, type NewProjectState, useNewProjectWindow } from '../../../model/work/new-project-window';
import { FolderPath } from '../../ask/FolderPath';

const TYPING_RESTS_MS = 200;
const STANDING_EVERY_MS = 500;
const LONGEST = { clone: 2_000, empty: 100 } as const;

/** A repository from its address, or an empty project: what is typed, the folder it goes into, and a press. While a clone runs only Stop closes it. */
export function NewProjectDialog({ onMade }: { onMade: (folder: string) => void }) {
  const titleId = useId();
  const state = useNewProjectWindow();
  const { made } = state;
  const take = useEffectEvent((folder: string) => {
    newProjectWindow.taken();
    onMade(folder);
  });
  // Also one that was finished while another screen was open.
  useEffect(() => {
    if (made !== null) take(made);
  }, [made]);
  return (
    <Dialog open={state.isOpen} onClose={newProjectWindow.close} size="md" labelledBy={titleId} initialFocus="none" testId="new-project" className="border-[color:var(--color-border-strong)] p-7">
      <Opened key={state.kind} titleId={titleId} state={state} />
    </Dialog>
  );
}

function Opened({ titleId, state: { kind, typed, seen, isMaking, now, refusal } }: { titleId: string; state: NewProjectState }) {
  const t = useTranslations('workStatus.startWork.newProject');
  const codes = useTranslations('failures');
  const locale = useLocale();
  const field = useRef<HTMLInputElement>(null);
  const rested = useDebounced(typed.trim(), TYPING_RESTS_MS);
  useEffect(() => {
    if (!isMaking) field.current?.focus();
  }, [isMaking]);
  useEffect(() => newProjectWindow.look(), [rested]);
  useEffect(() => {
    if (!isMaking || kind !== 'clone') return undefined;
    let isLeft = false;
    let cancel = () => {};
    const again = () => {
      cancel = pollAgain(() => void newProjectWindow.readStanding().then(() => void (isLeft || again())), STANDING_EVERY_MS);
    };
    again();
    return () => {
      isLeft = true;
      cancel();
    };
  }, [isMaking, kind]);
  const make = (event: FormEvent) => {
    event.preventDefault();
    void newProjectWindow.make();
  };
  const stop = (event: MouseEvent) => {
    // It stands where Clone stood, and a double click meant that one.
    if (!isSecondPressHere(event)) newProjectWindow.stop();
  };
  const pick = async () => {
    const taken = await pickProjectPlace(t('pickPlace'));
    if (taken === null) return;
    newProjectWindow.refuse(taken ? null : 'place');
    newProjectWindow.look();
  };
  // An address half typed is no mistake yet; that nothing can stand there is said at once.
  const wrong = refusal ?? (rested === typed.trim() && rested !== '' && seen?.cannot && seen.cannot !== 'not-an-address' ? (`new-project-${seen.cannot}` as const) : null);
  const folder = seen?.folder ?? seen?.place ?? null;
  const received = now?.receivedBytes ?? 0;
  return (
    <form onSubmit={make} data-new-project={kind}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(`${kind}.title`)}</h2>
        {isMaking ? null : <CloseButton label={t('close')} className="-mr-2 -mt-1 shrink-0" onClick={newProjectWindow.close} />}
      </div>
      <Input
        ref={field}
        label={t(`${kind}.field`)}
        size="lg"
        value={typed}
        maxLength={LONGEST[kind]}
        placeholder={kind === 'clone' ? 'https://github.com/owner/repository.git' : undefined}
        readOnly={isMaking}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        data-testid="new-project-typed"
        className="mt-5"
        onChange={({ target }) => newProjectWindow.type(target.value)}
      />
      <p className="mb-1 mt-4 text-label leading-label text-[color:var(--color-text-secondary)]">{t(`${kind}.place`)}</p>
      <div className="flex h-(--control-h-lg) items-center gap-3 rounded-card border border-[color:var(--color-border-soft)] pl-3 pr-1 text-body">
        {folder ? <FolderPath path={folder} className={seen?.folder ? 'flex-1 text-[color:var(--color-text-primary)]' : 'flex-1 text-[color:var(--color-text-tertiary)]'} /> : <span className="flex-1 text-[color:var(--color-text-tertiary)]">{seen ? t('noPlace') : ''}</span>}
        <Button size="sm" variant="ghost" data-testid="new-project-place" disabled={isMaking} onClick={() => void pick()}>{t(folder ? 'change' : 'choose')}</Button>
      </div>
      <div className="mt-5 flex min-h-(--control-h-lg) items-center gap-4">
        <div className="min-w-0 flex-1 text-body leading-body text-[color:var(--color-text-secondary)]">
          {isMaking ? <p role="status" data-testid="new-project-under-way" className="tabular-nums">{kind === 'empty' ? t('making') : received > 0 ? t('downloaded', { size: formatSize(received, locale) }) : t('connecting')}</p>
            : wrong ? (
              <div role="alert" data-testid="new-project-refused">
                <p className="text-[color:var(--color-status-danger)]">{isCode(wrong) ? codes(wrong) : t(`refused.${wrong}`)}</p>
                {refusal && now?.said ? <p className="mt-1 break-words font-mono text-label leading-label">{now.said}</p> : null}
                {refusal && now?.left ? <p className="mt-1">{t('left')} <FolderPath path={now.left} /></p> : null}
              </div>
            ) : <p>{kind === 'empty' ? t('empty.does') : seen?.host ? t('clone.from', { host: seen.host }) : t('clone.does')}</p>}
        </div>
        {isMaking && kind === 'clone' ? <Button size="lg" variant="outline" data-testid="new-project-stop" onClick={stop}>{t('stop')}</Button>
          : <Button type="submit" size="lg" variant="primary" data-testid="new-project-make" disabled={isMaking || typed.trim() === ''}>{t(`${kind}.press`)}</Button>}
      </div>
    </form>
  );
}
