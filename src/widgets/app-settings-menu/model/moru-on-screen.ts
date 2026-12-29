import { MORU_SIZE_NAMES, moruShownPreference, moruSizePreference, type MoruSizeName } from '@/features/moru';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { settingPreference } from '@/shared/lib/settings/setting-preference';

export type MoruOnScreen = 'faceOnly' | MoruSizeName;
export const MORU_ON_SCREEN_CHOICES: readonly MoruOnScreen[] = ['faceOnly', ...MORU_SIZE_NAMES];

const choiceOf = (isShown: boolean, size: MoruSizeName): MoruOnScreen => (isShown ? size : 'faceOnly');

export const useMoruOnScreen = (): MoruOnScreen => choiceOf(moruShownPreference.use(), moruSizePreference.use());

/** His face alone keeps the size he had, so his own menu brings him back as he was. */
export function writeMoruOnScreen(choice: MoruOnScreen): void {
  if (choice !== 'faceOnly') moruSizePreference.write(choice);
  moruShownPreference.write(choice !== 'faceOnly');
}

/** Two preferences read as one value: whether he stands on the screen, and how large. */
export const moruOnScreenPreference = settingPreference<MoruOnScreen>({
  read: () => choiceOf(moruShownPreference.read(), moruSizePreference.read()),
  fallback: moruSizePreference.fallback,
  reset: () => writeMoruOnScreen(moruSizePreference.fallback),
  subscribe: subscribeToPreferenceChange,
});
