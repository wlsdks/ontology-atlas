import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { NewProjectNow, NewProjectSeen, NewProjectWanted } from '@/shared/contract/git-history';
import { formatSize } from '@/shared/lib/format-size';
import { lookForProject, makeProject, type NewProjectRefusal, pickProjectPlace, projectStanding, stopCloning } from '@/shared/lib/new-project/new-project-link';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';
import { Button, CloseButton, Dialog } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

import { FolderPath } from '../../ask/FolderPath';

export type NewProjectKind = NewProjectWanted['kind'];

const TYPING_RESTS_MS = 200;
const STANDING_EVERY_MS = 500;
const LONGEST = { clone: 2_000, empty: 100 } as const;

const wantedOf = (kind: NewProjectKind, typed: string): NewProjectWanted => (kind === 'clone' ? { kind, address: typed } : { kind, name: typed });

/** A repository from its address, or an empty project: what is typed, the folder it goes into, and a press. While a clone runs only Stop closes it. */
export function NewProjectDialog({ kind, isOpen, onClose, onMade }: { kind: NewProjectKind; isOpen: boolean; onClose: () => void; onMade: (folder: string) => void }) {
  const titleId = useId();
  const [isMaking, setMaking] = useState(false);
  return (
    <Dialog open={isOpen} onClose={() => (isMaking ? undefined : onClose())} size="md" labelledBy={titleId} initialFocus="none" testId="new-project" className="border-[color:var(--color-border-strong)] p-7">
      <Opened key={kind} kind={kind} titleId={titleId} isMaking={isMaking} onMaking={setMaking} onClose={onClose} onMade={onMade} />
    </Dialog>
  );
}

function Opened({ kind, titleId, isMaking, onMaking, onClose, onMade }: { kind: NewProjectKind; titleId: string; isMaking: boolean; onMaking: (isMaking: boolean) => void; onClose: () => void; onMade: (folder: string) => void }) {
  const t = useTranslations('workStatus.startWork.newProject');
  const locale = useLocale();
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');
  const [seen, setSeen] = useState<NewProjectSeen | null>(null);
  const [now, setNow] = useState<NewProjectNow | null>(null);
  const [refusal, setRefusal] = useState<NewProjectRefusal | 'place' | null>(null);
  const [looks, setLooks] = useState(0);
  const rested = useDebounced(typed.trim(), TYPING_RESTS_MS);
  useEffect(() => field.current?.focus(), []);
  useEffect(() => {
    let isLeft = false;
    void lookForProject(rested === '' ? null : wantedOf(kind, rested)).then((read) => void (!isLeft && read.kind === 'ok' && setSeen(read.value)));
    return () => void (isLeft = true);
  }, [kind, rested, looks]);
  const readStanding = async () => {
    const read = await projectStanding();
    if (read.kind === 'ok') setNow(read.value);
  };
  const onStanding = useEffectEvent(readStanding);
  useEffect(() => {
    if (!isMaking || kind !== 'clone') return undefined;
    let cancel = () => {};
    let isLeft = false;
    const again = () => {
      cancel = pollAgain(() => void onStanding().then(() => void (isLeft || again())), STANDING_EVERY_MS);
    };
    again();
    return () => {
      isLeft = true;
      cancel();
    };
  }, [isMaking, kind]);
  const make = async (event: FormEvent) => {
    event.preventDefault();
    const wanted = wantedOf(kind, typed.trim());
    if (isMaking || typed.trim() === '') return;
    setRefusal(null);
    setNow(null);
    // What stands on the disk now, and not as the typing rested.
    const read = await lookForProject(wanted);
    if (read.kind !== 'ok') return setRefusal('new-project-place-changed');
    const { folder: free, cannot } = read.value;
    setSeen(read.value);
    if (free === null) return setRefusal(cannot ? `new-project-${cannot}` : 'new-project-no-place');
    onMaking(true);
    const made = await makeProject(wanted, free);
    if ('refusal' in made) await readStanding();
    onMaking(false);
    if ('folder' in made) return onMade(made.folder);
    setRefusal(made.refusal);
    field.current?.focus();
  };
  const pick = async () => {
    const taken = await pickProjectPlace(t('pickPlace'));
    if (taken === null) return;
    setRefusal(taken ? null : 'place');
    setLooks((before) => before + 1);
  };
  // An address half typed is no mistake yet; that nothing can stand there is said at once.
  const wrong = refusal ?? (rested === typed.trim() && rested !== '' && seen?.cannot && seen.cannot !== 'not-an-address' ? (`new-project-${seen.cannot}` as const) : null);
  const folder = seen?.folder ?? seen?.place ?? null;
  const received = now?.receivedBytes ?? 0;
  return (
    <form onSubmit={(event) => void make(event)} data-new-project={kind}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(`${kind}.title`)}</h2>
        {isMaking ? null : <CloseButton label={t('close')} className="-mr-2 -mt-1 shrink-0" onClick={onClose} />}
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
        onChange={({ target }) => {
          setTyped(target.value);
          setRefusal(null);
        }}
      />
      <p className="mb-1 mt-4 text-label leading-label text-[color:var(--color-text-secondary)]">{t(`${kind}.place`)}</p>
      <div className="flex h-(--control-h-lg) items-center gap-3 rounded-card border border-[color:var(--color-border-soft)] pl-3 pr-1">
        {folder ? <FolderPath path={folder} className={seen?.folder ? 'flex-1 text-[color:var(--color-text-primary)]' : 'flex-1 text-[color:var(--color-text-tertiary)]'} /> : <span className="flex-1 text-[color:var(--color-text-tertiary)]">{seen ? t('noPlace') : ''}</span>}
        <Button size="sm" variant="ghost" data-testid="new-project-place" disabled={isMaking} onClick={() => void pick()}>{t(folder ? 'change' : 'choose')}</Button>
      </div>
      <div className="mt-5 flex min-h-(--control-h-lg) items-center gap-4">
        <div className="min-w-0 flex-1 text-body leading-body text-[color:var(--color-text-secondary)]">
          {isMaking ? <p role="status" data-testid="new-project-under-way" className="tabular-nums">{kind === 'empty' ? t('making') : received > 0 ? t('downloaded', { size: formatSize(received, locale) }) : t('connecting')}</p>
            : wrong ? (
              <div role="alert" data-testid="new-project-refused">
                <p className="text-[color:var(--color-status-danger)]">{t(`refused.${wrong}`)}</p>
                {refusal && now?.said ? <p className="mt-1 break-words font-mono text-label leading-label">{now.said}</p> : null}
                {refusal && now?.left ? <p className="mt-1">{t('left')} <FolderPath path={now.left} /></p> : null}
              </div>
            ) : <p>{kind === 'empty' ? t('empty.does') : seen?.host ? t('clone.from', { host: seen.host }) : t('clone.does')}</p>}
        </div>
        {isMaking && kind === 'clone' ? <Button size="lg" variant="outline" data-testid="new-project-stop" onClick={() => void stopCloning()}>{t('stop')}</Button>
          : <Button type="submit" size="lg" variant="primary" data-testid="new-project-make" disabled={isMaking || typed.trim() === ''}>{t(`${kind}.press`)}</Button>}
      </div>
    </form>
  );
}
