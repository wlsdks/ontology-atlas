import { useTranslations } from 'use-intl';
import { DESTINATION_ICON, destinationName } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { AppPicture } from '../app-picture/AppPicture';
import styles from './overview.module.css';
import { GROUP_STARTS, PLACE_IDS, placeOf, type PlaceId } from './places';
import { HEADING_CLASS } from './text-class';
import { useLitPlace } from './use-lit-place';

const TITLE_ID = 'overview-places-title';

/** The app's own rail, and beside it what each of its places looks like. */
export function PlacesSection() {
  const t = useTranslations('overview');
  return (
    <section id="places" aria-labelledby={TITLE_ID} data-testid="overview-places" className={cn(styles.part, styles.far)}>
      <div className={styles.told}>
        <h2 id={TITLE_ID} className={HEADING_CLASS}>
          {t('places.head')}
        </h2>
        <p className={styles.line}>{t('places.line')}</p>
      </div>
      <div className={styles.walk}>
        <PlacesRail />
        <ol className={styles.places}>
          {PLACE_IDS.map((id) => (
            <Place key={id} id={id} />
          ))}
        </ol>
      </div>
    </section>
  );
}

function PlacesRail() {
  const t = useTranslations('overview');
  const tRail = useTranslations('navRail');
  const { lit, choose } = useLitPlace(PLACE_IDS);
  return (
    <nav aria-label={t('places.nav')} data-testid="overview-rail">
      <ol className={styles.rail}>
        {PLACE_IDS.map((id) => (
          <li key={id} className={cn(GROUP_STARTS.has(id) && styles.apart)}>
            <a
              href={`#${id}`}
              aria-current={lit === id || undefined}
              onClick={() => choose(id)}
              className="focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
            >
              <AtlasIcon name={DESTINATION_ICON[id]} size={18} />
              {tRail(destinationName(id))}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Place({ id }: { id: PlaceId }) {
  const t = useTranslations('overview');
  const tRail = useTranslations('navRail');
  type Key = Parameters<typeof t>[0];
  const only = `places.${id}.only` as Key;
  const { half, pictures } = placeOf(id);
  return (
    <li id={id} data-testid="overview-place" className={cn(half && styles.half)}>
      <h3>
        {tRail(destinationName(id))}
        {t.has(only) ? <small>{t(only)}</small> : null}
      </h3>
      <p>{t(`places.${id}.line`)}</p>
      <div className={styles.pictures}>
        {pictures.map(({ wide, phone, alt = 'alt' }) => (
          <AppPicture key={wide ?? phone} wide={wide} phone={phone} alt={t(`places.${id}.${alt}` as Key)} />
        ))}
      </div>
    </li>
  );
}
