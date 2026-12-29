import { useTranslations } from 'use-intl';
import { DESTINATION_ICON, destinationName } from '@/shared/config/destinations';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import styles from './overview.module.css';
import type { PlaceId } from './places';

/** The app's own icon and name of the screen a picture shows. */
export function PlaceLabel({ id }: { id: PlaceId }) {
  const t = useTranslations('navRail');
  return (
    <p className={styles.label}>
      <span className={styles.tile}>
        <AtlasIcon name={DESTINATION_ICON[id]} size={18} />
      </span>
      {t(destinationName(id))}
    </p>
  );
}
