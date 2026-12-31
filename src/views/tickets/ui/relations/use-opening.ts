import { useCallback, useEffect, useRef } from 'react';

import { addressOfOpened, type OpenedAddress, type OpenedRelation } from '../../model/relations/opened-relation';

const TAB = '#tickets-tab-relations';

interface Opening {
  opened: OpenedRelation | null;
  isStacked: boolean;
  onShow: (opened: OpenedAddress) => void;
}

/** Opens one thing at a time and closes it again, and leads the focus where the row that had it went away. */
export function useOpening({ opened, isStacked, onShow }: Opening) {
  const area = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** What a press left behind: where the focus goes if it is lost, once what is open changed. */
  const leaving = useRef<{ key: string | null; isSettled: boolean } | null>(null);
  const name = opened ? `${opened.kind} ${opened.key}` : null;
  const openedKey = opened?.key ?? null;
  /** The row of a line that became a weaker one, or is one no more, stands in another list. */
  const isWeaker = opened?.kind === 'line' && opened.line.number === null;
  const last = useRef({ name, key: openedKey, isWeaker });
  /** What had the focus last. A new answer may take it away, and nobody pressed anything. */
  const focused = useRef<Element | null>(null);

  useEffect(() => {
    const here = panel.current;
    const note = ({ target }: FocusEvent) => {
      focused.current = target as Element;
    };
    // A press on empty space takes the focus away, and the person with it.
    const settle = () => {
      const { activeElement } = document;
      focused.current = here?.contains(activeElement) ? activeElement : null;
    };
    here?.addEventListener('focusin', note);
    document.addEventListener('pointerup', settle);
    return () => {
      here?.removeEventListener('focusin', note);
      document.removeEventListener('pointerup', settle);
    };
  }, []);

  useEffect(() => {
    const before = last.current;
    if (before.name === name && before.isWeaker === isWeaker) return;
    last.current = { name, key: openedKey, isWeaker };
    if (before.name !== name && area.current) area.current.scrollTop = 0;
    const pressed = leaving.current;
    leaving.current = null;
    if (pressed === null && focused.current?.isConnected !== false) return;
    const left = pressed ?? { key: before.key, isSettled: false };
    if (pressed !== null && isStacked && name !== null) area.current?.scrollIntoView({ block: 'start' });
    const { activeElement } = document;
    if (activeElement !== null && activeElement !== document.body) return;
    const find = (selector: string) => panel.current?.querySelector<HTMLElement>(selector) ?? null;
    const rowOf = (key: string | null) => {
      if (key === null) return null;
      const name = CSS.escape(key);
      // A place without tickets of its own stands in no list of parts, but in a line that leads to it.
      return find(`[data-relation="${name}"], [data-part-row="${name}"]`) ?? find(`[data-relation$=">${name}"]`);
    };
    const target = name === null
      ? (rowOf(left.key) ?? (left.isSettled ? find('[data-relation-group]') : null) ?? document.querySelector<HTMLElement>(TAB))
      : (find('[data-relation][data-opened]') ?? find('[data-opened-head]'));
    target?.focus({ preventScroll: name !== null });
  }, [name, openedKey, isWeaker, isStacked]);

  const openedKind = opened?.kind ?? null;
  const close = useCallback(() => {
    leaving.current = { key: openedKey, isSettled: false };
    onShow({});
  }, [openedKey, onShow]);
  const press = useCallback((kind: OpenedRelation['kind'], key: string) => {
    if (kind === openedKind && key === openedKey) return close();
    leaving.current = { key: openedKey, isSettled: false };
    onShow(addressOfOpened(kind, key));
  }, [openedKind, openedKey, onShow, close]);
  const settling = () => {
    leaving.current = { key: openedKey, isSettled: true };
  };
  return { panel, area, press, close, settling };
}
