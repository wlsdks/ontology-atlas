import { lazy, useEffect, useState } from 'react';
import { useLocale } from 'use-intl';

import type { AppLocale } from '@/i18n/locales';
import { loadLaterMessages } from '@/i18n/workbench-catalog';
import { NEW_WORKTREE_NAMESPACES } from '@/i18n/workbench-namespaces';
import { newWorktreeKey } from '@/shared/lib/keyboard/new-worktree-key';
import { useShellKeyClaimed } from '@/shared/lib/keyboard/shell-key-claims';
import { blockingSurfaceOpen } from '@/shared/lib/keyboard/use-destination-shortcuts';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { newWorktreeWindow, useIsNewWorktreeOpen } from '@/shared/lib/work-status/new-worktree-window';
import { isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';

const pieceIn = (locale: AppLocale) => lazy(async () => {
  const [piece] = await Promise.all([import('./NewWorktreePiece'), loadLaterMessages(locale, NEW_WORKTREE_NAMESPACES)]);
  return piece;
});
const PIECES: Record<AppLocale, ReturnType<typeof pieceIn>> = { en: pieceIn('en'), ko: pieceIn('ko'), ja: pieceIn('ja'), zh: pieceIn('zh') };

/** A new worktree from every screen of the app. Work draws the window over its own list; over any other screen it is drawn here. */
export function NewWorktreeSeat() {
  const hydrated = useHydrated();
  return hydrated && isWorkStatusAvailable() ? <Seat /> : null;
}

function Seat() {
  const Piece = PIECES[useLocale() as AppLocale];
  const isWorks = useShellKeyClaimed('newWorktree');
  const isOpen = useIsNewWorktreeOpen();
  // It stays through its closing motion.
  const [isDrawn, setIsDrawn] = useState(false);
  if (isOpen && !isWorks && !isDrawn) setIsDrawn(true);
  if (isWorks && isDrawn) setIsDrawn(false);
  // A request nobody drew is not one for the next screen.
  useEffect(() => newWorktreeWindow.close, []);
  useTypingShortcuts([
    {
      combo: newWorktreeKey(),
      inFields: true,
      onFire: () => {
        if (!blockingSurfaceOpen()) newWorktreeWindow.open();
      },
    },
  ]);
  return isDrawn ? <SilentSuspense><Piece onExited={() => setIsDrawn(false)} /></SilentSuspense> : null;
}
