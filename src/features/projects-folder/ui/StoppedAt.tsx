import { useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { shownName, shownPath } from '@/shared/lib/projects-folder/shown-name';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui/controls/button';

import { useIsStill } from '../model/use-is-still';
import type { WindowCase } from '../model/window-case';
import { STILL_MS } from './ChooseProjects';
import { useFocusOnMount } from './use-focus-on-mount';
import { WhatWasNotSeen } from './WhatWasNotSeen';

export interface StoppedAtProps {
  folder: string;
  at: Exclude<WindowCase, { kind: 'list' }>;
  /** An agent works in a conversation of the open folder, which ends as another opens. */
  endsChats: boolean;
  failure: string | null;
  /** The folder is looked through again behind this. */
  isLooking: boolean;
  /** `null` where no folder is there to look through again. */
  onAgain: (() => void) | null;
  onAdd: () => void;
  onOpenAsOne: () => void;
  onShowSettings: () => void;
  onPickAnother: () => void;
}

/** Where there is no list: what stands in the way, in a sentence, and each way on. */
export function StoppedAt({ folder: path, at, endsChats, failure, isLooking, onAgain, onAdd, onOpenAsOne, onShowSettings, onPickAnother }: StoppedAtProps) {
  const t = useTranslations('projects.choose');
  const rootRef = useRef<HTMLDivElement>(null);
  useFocusOnMount(rootRef);
  const folder = shownPath(displayFolderPath(path));
  const isStill = useIsStill(at, STILL_MS);
  const another = <Button key="another" variant="outline" size="sm" onClick={onPickAnother}>{t('pickAnother')}</Button>;
  const again = onAgain === null ? null : <Button key="again" size="sm" busy={isLooking} onClick={onAgain}>{t('again')}</Button>;
  const said = ((): { title: string; body?: string; presses: ReactNode } => {
    switch (at.kind) {
      case 'looking':
        return { title: t('looking', { folder }), body: isStill ? t('lookingStill') : t('looked', { count: at.looked }), presses: another };
      case 'as-one':
        // Seen only where it could not be opened, which `failure` says.
        return { title: t('unansweredTitle'), presses: <>{another}<Button size="sm" onClick={onOpenAsOne}>{t('openAgain')}</Button></> };
      case 'nothing':
        return {
          title: t('nothingTitle', { folder }),
          body: t('nothingBody', { count: at.found.looked }),
          presses: (
            <>
              <Button variant="outline" size="sm" onClick={onOpenAsOne}>{t('asDocuments')}</Button>
              <Button variant="outline" size="sm" onClick={onAdd}>{t('addByHand')}</Button>
              <Button size="sm" onClick={onPickAnother}>{t('pickAnother')}</Button>
            </>
          ),
        };
      case 'inside': {
        const name = shownName(at.name);
        return {
          title: t('insideTitle', { name }),
          body: t('insideBody', { folder, name }),
          presses: <>{another}<Button size="sm" onClick={onOpenAsOne}>{t('insideOpen', { name })}</Button></>,
        };
      }
      case 'refused': {
        const isMac = hostPlatformFrom(navigator.userAgent) === 'macos';
        return {
          title: t(isMac ? 'refusedTitle' : 'refusedOtherTitle'),
          body: t(isMac ? 'refusedBody' : 'refusedOtherBody'),
          presses: <>{another}{isMac ? <Button size="sm" onClick={onShowSettings}>{t('showSettings')}</Button> : again}</>,
        };
      }
      case 'gone':
        return { title: t('goneTitle', { folder }), body: t('goneBody'), presses: <>{another}{again}</> };
      case 'unanswered':
        return { title: t('unansweredTitle'), body: t('unansweredBody'), presses: <>{another}{again}</> };
      case 'barred':
        return { title: t(at.isHome ? 'homeTitle' : 'systemTitle'), body: t(at.isHome ? 'homeBody' : 'systemBody'), presses: <Button size="sm" onClick={onPickAnother}>{t('pickAnother')}</Button> };
    }
  })();
  return (
    <div ref={rootRef} tabIndex={-1} className="p-6 focus:outline-none" data-testid={`projects-window-${at.kind}`}>
      <h2 id="projects-window-title" className="break-keep pr-9 text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{said.title}</h2>
      {said.body === undefined ? null : <p className="mt-1 break-keep text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{said.body}</p>}
      {at.kind === 'nothing' ? <WhatWasNotSeen found={at.found} onShowSettings={onShowSettings} /> : null}
      {endsChats && (at.kind === 'nothing' || at.kind === 'inside') ? <p data-testid="projects-window-ends-chats" className="mt-2 break-keep text-body text-[color:var(--color-text-secondary)]">{t('endsChats')}</p> : null}
      {failure !== null ? <p role="alert" className="mt-2 break-keep text-body text-[color:var(--color-danger-text)]">{failure}</p> : null}
      <div className="mt-6 flex flex-wrap items-center justify-end gap-2">{said.presses}</div>
    </div>
  );
}
