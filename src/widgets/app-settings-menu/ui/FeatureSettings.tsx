import { FEATURES } from '@/features/listed';

import type { SettingsSectionId } from '../model/catalog/settings-catalog-entry';

/** The listed features' groups of one section, below the section's own. */
export function FeatureSettings({ section }: { section: SettingsSectionId }) {
  return FEATURES.map(({ id, settings }) => (settings?.section === section ? <settings.group key={id} /> : null));
}
