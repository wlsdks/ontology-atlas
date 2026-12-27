import { useFormatter, useTranslations } from 'use-intl';

import { unreadableIn, type KeptValue } from '@/shared/lib/started-work/new-task-choices';
import type { StartPreview } from '@/shared/lib/started-work/started-work-link';

/** The three rows in Settings, from the top. */
const ROWS = [
  { value: 'starting-point', settingId: 'new-task-starting-point', nameKey: 'base' },
  { value: 'prefix', settingId: 'new-task-prefix', nameKey: 'prefix' },
  { value: 'place', settingId: 'new-task-place', nameKey: 'place' },
] as const satisfies readonly { value: KeptValue; settingId: string; nameKey: string }[];

/** What of the kept settings does not count for this task, and the row in Settings where it is put right. */
export function useKeptAtFault(): (would: Extract<StartPreview, { is: 'would' }>) => { says: string; settingId: string } | null {
  const setting = useTranslations('settingsGathered.newTask');
  const kept = useTranslations('settingsGathered.kept');
  const format = useFormatter();
  return (would) => {
    if (would.baseGone) return { says: setting('baseGone', { ...would.baseGone }), settingId: ROWS[0].settingId };
    if (would.settingsFile !== 'read') return { says: kept(would.settingsFile === 'written-by-newer-atlas' ? 'newer' : 'unreadable'), settingId: ROWS[0].settingId };
    const unreadable = unreadableIn(would);
    const rows = ROWS.filter(({ value }) => unreadable.includes(value));
    if (!rows[0]) return null;
    // Inside a sentence a label loses its capital.
    const names = format.list(rows.map(({ nameKey }) => setting(nameKey).toLowerCase()));
    return { says: kept('namedUnreadable', { setting: names }), settingId: rows[0].settingId };
  };
}
