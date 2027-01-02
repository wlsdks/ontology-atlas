import { Search } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { nativeOrganizationMapFind } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { TypeGlyphSvg, type OrganizationMapDocument } from '@/widgets/organization-map';

import { FIND_LIST_CLOSED, findListAfterQuery, findListMove, type FindListMove, type FindListState } from '../model/find-list';

/**
 * Find, at the top of the Map's floating list: typing lists the documents whose title matches, by the app's name
 * matcher in Rust, best first, at most eight; each row is the type mark, the title and the unit the
 * document sits in. The field keeps the focus: the arrows move the active row, Enter or a press
 * chooses it, Escape closes the list and hands the focus back to the map. While a way or a relation
 * is being picked, the field says so and choosing picks its other end.
 */
export function MapFind({
  documents,
  documentOf,
  typeLabel,
  picking,
  onChoose,
  onEscape,
  onMark,
  inputRef,
}: {
  documents: readonly OrganizationMapDocument[];
  documentOf: (slug: string) => OrganizationMapDocument | null;
  typeLabel: (type: OrganizationMapDocument['type']) => string;
  /** The title the way or relation being picked starts from, or `null` when neither is. */
  picking: { title: string; purpose: 'way' | 'relation' } | null;
  onChoose: (slug: string) => void;
  onEscape: () => void;
  /** The row the arrows or the pointer are on, `null` with the list closed; stable. */
  onMark?: (slug: string | null) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const t = useTranslations('organization');
  const listId = useId();
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<string[]>([]);
  /** The query `rows` answer: until the latest query's answer arrives, the rows are an older one's. */
  const [rowsFor, setRowsFor] = useState('');
  const [list, setList] = useState<FindListState>(FIND_LIST_CLOSED);
  const asked = useRef(0);
  /** Enter was pressed before the answer arrived: the answer's first row is chosen when it does. */
  const chooseOnAnswer = useRef(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const chosen = useRef(onChoose);
  useEffect(() => {
    chosen.current = onChoose;
  });

  const choose = (slug: string) => {
    asked.current += 1;
    chooseOnAnswer.current = false;
    setQuery('');
    setRows([]);
    setRowsFor('');
    setList(FIND_LIST_CLOSED);
    chosen.current(slug);
  };
  const chooseLater = useRef(choose);
  useEffect(() => {
    chooseLater.current = choose;
  });

  // Each keystroke asks the matcher; an answer to an older query than the latest is dropped.
  useEffect(() => {
    if (query.trim() === '') return;
    const ask = ++asked.current;
    void nativeOrganizationMapFind(query, documents).then((found) => {
      if (ask !== asked.current) return;
      const slugs = (found ?? []).map((row) => row.slug);
      if (chooseOnAnswer.current && slugs.length > 0) {
        chooseLater.current(slugs[0]);
        return;
      }
      chooseOnAnswer.current = false;
      setRows(slugs);
      setRowsFor(query);
      setList(findListAfterQuery(query, slugs.length));
    });
  }, [documents, query]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter reaches the list only once a composition has ended, so the list itself knows no key.
    const findMove = (key: string): FindListMove | undefined => {
      if (key === 'ArrowDown') return 'down';
      if (key === 'ArrowUp') return 'up';
      if (key === 'Escape') return 'close';
      return key === 'Enter' && !isImeComposing(event) ? 'choose' : undefined;
    };
    if (event.key === 'Enter' && isImeComposing(event)) return;
    if (event.key === 'Enter' && query.trim() !== '' && rowsFor !== query) {
      event.preventDefault();
      chooseOnAnswer.current = true;
      return;
    }
    const move = findMove(event.key);
    if (move === undefined) return;
    const step = findListMove(list, move, rows.length);
    if (!step.handled) return;
    event.preventDefault();
    event.stopPropagation();
    setList(step.state);
    if (step.action === 'choose') choose(rows[step.state.active]);
    else if (step.action === 'close') onEscape();
  };
  const optionId = (index: number) => `${listId}-option-${index}`;
  const open = list.open && query.trim() !== '';
  const marked = open && list.active >= 0 ? rows[list.active] ?? null : null;
  useEffect(() => {
    onMark?.(marked);
    return () => onMark?.(null);
  }, [marked, onMark]);
  const label = !picking ? t('map.find.label') : t(picking.purpose === 'way' ? 'map.find.pickingLabel' : 'map.find.joiningLabel', { title: picking.title });
  const placeholder = !picking ? t('map.find.placeholder') : t(picking.purpose === 'way' ? 'map.find.pickingPlaceholder' : 'map.find.joiningPlaceholder', { title: picking.title });

  return (
    <div ref={boxRef} className="relative w-full min-w-0">
      <div
        data-testid="organization-map-find-box"
        className="flex h-8 min-w-0 items-center gap-2 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-2.5 transition-colors focus-within:border-[color:var(--color-indigo-focus-ring)]"
      >
        <Search size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />
        <Input
          ref={inputRef}
          frame="bare"
          className="min-w-0 flex-1"
          type="search"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-keyshortcuts="/"
          aria-activedescendant={open && list.active >= 0 && list.active < rows.length ? optionId(list.active) : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={query}
          onChange={(event) => {
            const next = event.target.value;
            chooseOnAnswer.current = false;
            setQuery(next);
            if (next.trim() !== '') return;
            asked.current += 1;
            setRows([]);
            setRowsFor('');
            setList(FIND_LIST_CLOSED);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => setList(findListAfterQuery(query, rows.length))}
          onBlur={(event) => {
            if (!boxRef.current?.contains(event.relatedTarget as Node | null)) setList(FIND_LIST_CLOSED);
          }}
          data-testid="organization-map-find"
        />
        {query === '' ? (
          <kbd aria-hidden className="flex-none rounded-micro border border-[color:var(--color-overlay-3)] bg-[color:var(--color-overlay-2)] px-1.5 font-mono text-caption leading-caption text-[color:var(--color-text-tertiary)]">
            /
          </kbd>
        ) : null}
      </div>
      {open ? (
        rows.length === 0 ? (
          <p
            id={listId}
            role="status"
            data-testid="organization-map-find-none"
            className="absolute left-0 top-full z-10 mt-1.5 w-[26rem] max-w-[calc(100vw-2rem)] rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] px-3 py-2.5 text-body leading-body text-[color:var(--color-text-tertiary)] shadow-[var(--shadow-elevation-2)]"
          >
            {t('map.find.none')}
          </p>
        ) : (
          <div
            id={listId}
            role="listbox"
            aria-label={t('map.find.listLabel')}
            data-testid="organization-map-find-list"
            className="absolute left-0 top-full z-10 mt-1.5 flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col gap-0.5 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-1 shadow-[var(--shadow-elevation-2)]"
          >
            {rows.map((slug, index) => {
              const document = documentOf(slug);
              if (!document) return null;
              const unit = document.home && document.home !== document.slug ? documentOf(document.home) : null;
              const active = index === list.active;
              return (
                <div
                  key={slug}
                  id={optionId(index)}
                  role="option"
                  aria-selected={active}
                  data-testid="organization-map-find-row"
                  data-slug={slug}
                  onPointerDown={(event) => event.preventDefault()}
                  onPointerMove={() => {
                    if (!active) setList({ open: true, active: index });
                  }}
                  onClick={() => choose(slug)}
                  className={controlClass({
                    shape: 'row',
                    size: 'sm',
                    tone: 'muted',
                    active,
                    hoverInk: 'strong',
                    className: 'min-h-9 cursor-pointer gap-2.5 px-2.5',
                  })}
                >
                  <TypeGlyphSvg type={document.type} size={14} className="flex-none text-[color:var(--color-text-tertiary)]" />
                  <span className="sr-only">{typeLabel(document.type)}, </span>
                  <span className="min-w-0 flex-1 truncate text-left text-body leading-body text-[color:var(--color-text-primary)]">{document.title}</span>
                  {unit ? <span className="max-w-[9rem] flex-none truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{unit.title}</span> : null}
                </div>
              );
            })}
          </div>
        )
      ) : null}
    </div>
  );
}
