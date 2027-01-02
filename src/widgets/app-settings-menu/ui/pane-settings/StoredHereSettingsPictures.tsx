import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { forgetPictures } from '@/shared/lib/agent-chat/chat-pictures';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { call } from '@/shared/lib/atlas-client/call';
import { ArmedChip } from '@/shared/ui/controls/armed-chip';

import { SettingsRow } from '../settings-primitives';
import { formatStoredBytes } from './stored-bytes';

type Held = { pictures: number; sizeBytes: number } | 'reading' | 'unread';

const readHeld = async (): Promise<Held> => {
  const reply = await call('talk_pictures_held', {});
  return reply.kind === 'ok' ? reply.value : 'unread';
};

/** The pictures of messages in Stored on this computer: how many, their size and Delete. */
export function StoredHereSettingsPictures() {
  const t = useTranslations('settingsPrivacy.storedHere');
  const locale = useLocale();
  const [held, setHeld] = useState<Held>('reading');
  const [outcome, setOutcome] = useState<'deleted' | 'failed' | null>(null);

  useEffect(() => {
    let isShown = true;
    void readHeld().then((next) => isShown && setHeld(next));
    return () => {
      isShown = false;
    };
  }, []);

  const remove = async () => {
    const pressed = await offerAndPress('talk_pictures_delete', {});
    const isDone = pressed.kind === 'ok' && pressed.value[0]?.kind === 'done';
    // One that stayed is shown again as its message is drawn anew.
    forgetPictures();
    setOutcome(isDone ? 'deleted' : 'failed');
    setHeld(await readHeld());
  };

  const caption = () => {
    if (outcome === 'failed') return t('picturesFailed');
    if (held === 'reading') return t('sizeReading');
    if (held === 'unread') return t('picturesUnread');
    if (held.pictures > 0) return t('picturesCaption', { count: held.pictures, size: formatStoredBytes(held.sizeBytes, locale) });
    return t(outcome === 'deleted' ? 'picturesDeleted' : 'picturesEmpty');
  };

  return (
    <SettingsRow
      settingId="stored-here"
      testId="app-settings-pictures"
      label={t('picturesLabel')}
      caption={caption()}
      captionTone={outcome === 'failed' || held === 'unread' ? 'danger' : 'neutral'}
      control={
        typeof held === 'object' && held.pictures > 0 ? (
          <ArmedChip label={t('delete')} armedLabel={t('deleteArmed')} ariaLabel={t('picturesLabel')} onConfirm={remove} testId="app-settings-pictures-delete" />
        ) : null
      }
    />
  );
}
