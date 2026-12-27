import { useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef } from 'react';
import { flushSync } from 'react-dom';

import { followInstallLinks } from '@/shared/lib/navigation/tauri-install-link';
import { requestSettingsOpen, requestSurfacesClose } from '@/shared/lib/keyboard/surface-requests';
import { addressOfText, addressSearch } from '@/shared/lib/navigation/app-address';
import { cancelMapNavigation } from '@/shared/lib/navigation/map-navigation-pending';
import { arrivingSession, pressedHandTalk, pressedSession, pressedSessionOf } from '@/shared/lib/navigation/session-arrival';
import { hasUnsavedText } from '@/shared/lib/navigation/unsaved-text';

/** What the menu bar's panel names in place of an address, before the id of one setting. */
const SETTING = 'setting:';
/** What the hand's control on the screen names (`keep_hand_talk` in `src-tauri/src/app_shell/deep_link.rs`). */
const HAND_TALK = 'hand-talk:';

/**
 * Goes to the connector form a pressed "Add to Atlas" link names, by the router, so the page is not
 * loaded again: the folder stays open, and what outlives a change of screen outlives this one. It
 * stands above every screen of a language, the guide's included. Any open dialog closes first: the
 * form is a dialog too. Where a form holds unsaved text, `LeaveQuestion` asks before the move and closes
 * the dialogs once the person chose to leave. A press in the menu bar's panel comes the same way,
 * and names a setting, which opens over the screen on show, an address, or a session, which `PressedSessionArrival`
 * brings the person to.
 */
export function InstallLinkArrivals() {
  const navigate = useNavigate({ from: '/$locale' });
  const router = useRouter();

  /** The last press, which is the one to open: the form shows one connector. */
  const newest = useRef('');
  const clearing = useRef(false);

  const openSetting = useEffectEvent(async (settingId: string) => {
    // At once, since an open settings sheet that is still closing would take the ask as answered.
    if (!hasUnsavedText()) flushSync(requestSurfacesClose);
    if (requestSettingsOpen({ settingId })) return;
    await navigate({ to: '/$locale/work-status/' });
    requestSettingsOpen({ settingId });
  });

  const openLink = useEffectEvent(async (text: string) => {
    const session = pressedSessionOf(text);
    // Any later press takes the place of a session still on its way, or looked for on Work.
    pressedSession.write(session);
    arrivingSession.write(null);
    pressedHandTalk.write(null);
    if (session) {
      // The guide stands outside the folder's own screens, where nobody follows it yet.
      if (!pressedSession.isFollowed()) await navigate({ to: '/$locale/work-status/' });
      return;
    }
    if (text.startsWith(HAND_TALK)) {
      // Settings would stand over the conversation.
      if (!hasUnsavedText()) requestSurfacesClose();
      pressedHandTalk.write(text.slice(HAND_TALK.length));
      if (!pressedHandTalk.isFollowed()) await navigate({ to: '/$locale/work-status/' });
      return;
    }
    if (text.startsWith(SETTING)) {
      await openSetting(text.slice(SETTING.length));
      return;
    }
    newest.current = text;
    cancelMapNavigation();
    if (!hasUnsavedText()) requestSurfacesClose();
    // The press that is still clearing the address opens this one in its own place.
    if (clearing.current) return;
    const address = addressOfText(text);
    const { install } = addressSearch(address);
    // One without a form is a screen of its own, to which Back leads again.
    if (install === undefined || router.latestLocation.search.install !== install) {
      await navigate(address);
      return;
    }
    // Going to the address already shown changes nothing, so a closed form would stay closed.
    clearing.current = true;
    try {
      // By the router itself: from `/$locale`, `./` is the language's root screen, not the one on show.
      await router.navigate({
        to: './',
        params: (current) => current,
        search: ({ install: _shown, ...rest }: Record<string, unknown>) => rest,
        replace: true,
        resetScroll: false,
      });
    } finally {
      clearing.current = false;
    }
    await navigate({ ...addressOfText(newest.current), replace: true });
  });

  useEffect(() => followInstallLinks((text) => void openLink(text)), []);
  return null;
}
