import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useIsNewWorktreeOpen } from '@/shared/lib/work-status/new-worktree-window';
import { ToolTabs, type ToolTab, type ToolTabBy } from '@/shared/ui';

import { HeadQuestion } from '../head/HeadQuestion';
import { AddMenu, type AddMenuProps } from './AddMenu';
import { useTabKeys } from './use-tab-keys';

export interface WorkTab extends Omit<ToolTab, 'close'> {
  isClosable: boolean;
  /** What its cross says, where it is no terminal's. */
  closes?: string;
}

export interface WorkTabsProps {
  label: string;
  idPrefix: string;
  tabs: readonly WorkTab[];
  shown: string;
  onChoose: (key: string) => void;
  /** Gives what the shown tab holds the typing focus. */
  onFocus: () => void;
  /** Whether a tab can close without a question: nothing but its shell is known to run in it. */
  runsNothing: (key: string) => Promise<boolean>;
  onClose: (key: string) => Promise<void>;
  /** What `+` opens; `null` where nothing can open in the folder. */
  add: AddMenuProps | null;
  /** Another side of the middle has the keyboard, and the keys of the tabs with it, where this is false. */
  hasKeyboard?: boolean;
  /** Before the tabs, and what hangs from them. */
  children?: ReactNode;
  hanging?: ReactNode;
}

/** The title bar's row of what stands open in one folder, with `+` behind it, or that alone where no tab is shown. The same for a project's own folder and for a task. */
export function WorkTabs({ label, idPrefix, tabs, shown, onChoose, onFocus, runsNothing, onClose, add, hasKeyboard = true, children, hanging }: WorkTabsProps) {
  const t = useTranslations('workStatus.startWork');
  const row = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState<{ key: string; left: number } | null>(null);
  if (useIsNewWorktreeOpen() && asking) setAsking(null);
  // The tab that was chosen or came forward has its panel only once it is drawn.
  const [wantsFocus, setWantsFocus] = useState(0);
  const focus = useRef(onFocus);
  useEffect(() => {
    focus.current = onFocus;
  });
  useEffect(() => {
    if (wantsFocus > 0) focus.current();
  }, [wantsFocus]);
  const focusShown = useCallback(() => setWantsFocus((times) => times + 1), []);

  const choose = (key: string, by: ToolTabBy) => {
    onChoose(key);
    if (by === 'press') focusShown();
  };
  const closeNow = async (key: string, by: ToolTabBy) => {
    setAsking(null);
    await onClose(key);
    if (by === 'press') focusShown();
  };
  const close = async (key: string, by: ToolTabBy) => {
    if (await runsNothing(key)) return closeNow(key, by);
    onChoose(key);
    const [box, tab] = [row.current, document.getElementById(`${idPrefix}-tab-${key}`)];
    setAsking({ key, left: box && tab ? Math.max(0, tab.getBoundingClientRect().left - box.getBoundingClientRect().left) : 0 });
  };
  const canClose = (key: string) => tabs.some((tab) => tab.key === key && tab.isClosable);
  useTabKeys(!hasKeyboard ? null : {
    keys: tabs.map(({ key }) => key),
    shown,
    onChoose: (key) => choose(key, 'press'),
    onAdd: () => add?.onOpen(),
    onClose: () => {
      if (canClose(shown)) void close(shown, 'press');
    },
  });
  return (
    <div ref={row} data-testid="work-tabs" className="relative flex min-w-0 items-center">
      {children}
      {tabs.length === 0 ? null : <ToolTabs
        label={label}
        idPrefix={idPrefix}
        shown={shown}
        isQuiet={!hasKeyboard}
        onChoose={choose}
        tabs={tabs.map(({ isClosable, closes, ...tab }) => ({ ...tab, close: isClosable ? { label: closes ?? t('closeTerminal'), onClose: (by) => void close(tab.key, by) } : undefined }))}
      />}
      {add ? <AddMenu {...add} /> : null}
      {hanging}
      {asking && canClose(asking.key) ? (
        <div className="absolute top-full" style={{ left: asking.left }}>
          <HeadQuestion key={asking.key} testId="work-close-ask" className="left-0 mt-2.5" yes={t('closeNow')} onYes={() => void closeNow(asking.key, 'press')} onAway={() => setAsking(null)} onStay={() => { setAsking(null); focusShown(); }}>{t('closeAsk')}</HeadQuestion>
        </div>
      ) : null}
    </div>
  );
}
