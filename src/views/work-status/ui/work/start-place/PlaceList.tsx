import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Search } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { normalizeForMatch } from '@/shared/lib/search-match/normalize-for-match';
import { Button } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { menuRow } from '@/shared/ui/surfaces/menu-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { StartPlace } from '../../../model/work/start-place';

const QUIET = 'text-[color:var(--color-text-tertiary)]';

export interface PlaceListProps {
  id: string;
  /** `null` while they could not be read. */
  places: readonly StartPlace[] | null;
  /** The slug of the one that was picked before. */
  chosen: string | null;
  onPick: (place: StartPlace) => void;
  onAgain: () => void;
}

/** A field over the places of the map; Enter picks the marked one. */
export function PlaceList({ id, places, chosen, onPick, onAgain }: PlaceListProps) {
  const t = useTranslations('workStatus.startWork.placeOnMap');
  const [typed, setTyped] = useState('');
  const [marked, setMarked] = useState<number | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
  }, []);

  const wanted = normalizeForMatch(typed);
  const found = useMemo(() => (places ?? []).filter(({ title, folder, slug }) => [title, folder, slug].some((text) => normalizeForMatch(text).includes(wanted))), [places, wanted]);
  const first = wanted === '' ? Math.max(0, found.findIndex(({ slug }) => slug === chosen)) : 0;
  const at = Math.min(marked ?? first, found.length - 1);

  if (places === null) {
    return (
      <div role="alert" className="flex items-center gap-3 p-2">
        <p className="min-w-0 flex-1 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{t('listFailed')}</p>
        <Button size="sm" variant="outline" onClick={onAgain}>{t('again')}</Button>
      </div>
    );
  }
  const mark = (next: number) => {
    setMarked(next);
    list.current?.querySelector(`[data-option="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (found.length > 0) mark(Math.min(found.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (found[at]) onPick(found[at]);
    }
  };
  return (
    <>
      <div className="relative flex-none">
        <Search aria-hidden size={ICON_SIZE.md} className={cn('pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2', QUIET)} />
        <Input
          ref={field}
          type="text"
          size="md"
          role="combobox"
          aria-expanded
          aria-controls={id}
          aria-activedescendant={found.length > 0 ? `${id}-${at}` : undefined}
          aria-label={t('find')}
          placeholder={t('find')}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setMarked(null);
            list.current?.scrollTo({ top: 0 });
          }}
          onKeyDown={onKeyDown}
          className="[&_input]:pl-8"
        />
      </div>
      <ul ref={list} id={id} role="listbox" aria-label={t('list')} className="mt-1.5 max-h-70 min-h-0 overflow-y-auto overscroll-contain">
        {found.map((place, index) => (
          <li
            key={place.slug}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === at}
            data-option={index}
            data-testid="start-place-option"
            // A press keeps the caret in the field.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={index === at ? undefined : () => setMarked(index)}
            onClick={() => onPick(place)}
            className={cn(menuRow('app', { active: index === at }), 'h-11 cursor-default py-1')}
          >
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-body leading-body text-[color:var(--color-text-primary)]">{place.title}</span>
              <span className={cn('block truncate font-mono text-label leading-label', QUIET)}>{place.folder}</span>
            </span>
            {place.slug === chosen ? <Check size={ICON_SIZE.md} aria-hidden /> : null}
          </li>
        ))}
        {found.length === 0 ? <li role="presentation" className={cn('flex h-11 items-center px-2.5 text-body leading-body', QUIET)}>{t('noMatch')}</li> : null}
      </ul>
    </>
  );
}
