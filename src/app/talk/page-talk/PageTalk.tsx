import { useLocale } from 'use-intl';

import { useLocalVault } from '@/entities/vault-session';
import type { AppLocale } from '@/i18n/locales';
import { useHasOwnTalk } from '@/shared/lib/agent-chat/own-talk';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import { getTauriVaultRootPath, isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { ErrorBoundary } from '@/shared/ui/fallbacks/error-boundary';
import { talkOpenPreference, useIsDockLent, usePageDock, type PageDock } from '@/widgets/agent-talk-panel';

import { useTalkPiece } from '../talk-piece';
import { TalkNotDrawn } from '../TalkNotDrawn';
import { talkPlaceOf } from './screen-places';
import { useRoomOnThePage } from './use-room-on-the-page';

/** The app's talk beside the page on show, where that page has a place for it. */
export function PageTalk({ pathname }: { pathname: string }) {
  // Read per render, unmemoized: a memo keyed on the manifest would keep a switched-away folder alive.
  const { handle, manifest } = useLocalVault('handle', 'manifest');
  const hasOwnTalk = useHasOwnTalk();
  const dock = usePageDock();
  const isLent = useIsDockLent();
  const folder = isTauriVaultRuntime() && handle ? getTauriVaultRootPath(handle) ?? null : null;
  if (dock && folder) return <DockOfThePage pathname={pathname} folder={folder} dock={dock} />;
  const isOneOfItsPages = talkPlaceOf(pathname) === 'page' && !hasOwnTalk && !isOrganizationFolder(manifest);
  const hasPlace = folder !== null && manifest !== null && (isLent || isOneOfItsPages);
  return hasPlace ? <PlacedPageTalk pathname={pathname} /> : null;
}

/** Until his code is here the page keeps its own door, so nothing stands in for him. */
function DockOfThePage({ pathname, folder, dock }: { pathname: string; folder: string; dock: PageDock }) {
  const { piece } = useTalkPiece({ hasPlace: true, isOpen: dock.isOpen, locale: useLocale() as AppLocale });
  return piece ? (
    <ErrorBoundary fallback={() => null}>
      <piece.StandingPageDock pathname={pathname} folder={folder} dock={dock} />
    </ErrorBoundary>
  ) : null;
}

function PlacedPageTalk({ pathname }: { pathname: string }) {
  const isOpen = talkOpenPreference.use();
  const { piece, failure, retry } = useTalkPiece({ hasPlace: true, isOpen, locale: useLocale() as AppLocale });
  if (piece) {
    return (
      <ErrorBoundary fallback={({ error, reset }) => <TalkNotDrawn error={error} onRetry={reset} />}>
        <piece.StandingPageTalk pathname={pathname} />
      </ErrorBoundary>
    );
  }
  return (
    <>
      <RoomForWhatComes isOpen={isOpen} />
      {failure ? <TalkNotDrawn error={failure} onRetry={retry} /> : null}
    </>
  );
}

/** The page is laid out for the talk before its code is there, so nothing on it moves when it comes. */
function RoomForWhatComes({ isOpen }: { isOpen: boolean }) {
  useRoomOnThePage(isOpen);
  return null;
}
