import { useRef } from 'react';
import { useTranslations } from 'use-intl';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { RELEASE_FILES, type ReleaseFiles } from '../../lib/release/release-files';
import { noFileReason, useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { Chapters } from '../chapters/Chapters';
import look from '../look.module.css';
import { Fold } from '../phone/Fold';
import { PhoneDeck } from '../phone/PhoneDeck';
import { PhoneDock } from '../phone/PhoneDock';
import { Player, type PlayerHandle } from '../play/Player';
import { SiteFooter } from '../SiteFooter';
import { GetFile } from './GetFile';
import styles from './overview.module.css';

const REST_TITLE_ID = 'overview-rest-title';
const END_TITLE_ID = 'overview-end-title';

/** What the page names after the six things a visitor did by hand. */
const REST = ['tickets', 'changes', 'architecture', 'library', 'thisComputer', 'menuBar', 'atlasHand', 'myConstellation', 'moru', 'browser'] as const;
/** The systems a thing runs on, where that is not all of them. */
const ONLY_ON = ['changes', 'architecture', 'thisComputer', 'menuBar', 'atlasHand', 'browser'] as const;
type OnlyOnSome = (typeof ONLY_ON)[number];
const isOnlyOnSome = (id: string): id is OnlyOnSome => (ONLY_ON as readonly string[]).includes(id);

/**
 * Serves /overview: one window of the app that the visitor plays by hand, six subjects from it that show
 * themselves one by one, the rest of the app by name, and the file once more. A phone lays the six down as
 * cards that its finger moves, folds what tells more of them, and keeps one button in reach. Every word and the first picture stand in the prerendered HTML.
 */
export function OverviewPage({ release = RELEASE_FILES }: { release?: ReleaseFiles }) {
  const visitor = useVisitorDesktopPlatform();
  const download = { release, thisComputer: visitorCardPlatform(visitor), noFile: noFileReason(visitor) };
  const player = useRef<PlayerHandle>(null);
  const t = useTranslations('overview');

  return (
    <div className={`${look.page} relative flex min-h-full w-full flex-col`}>
      <GatewayNav overPicture />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <Player ref={player} download={<GetFile {...download} testId="overview-hero" />} />
        {/* The bar at a phone's foot comes with what is under the played window: over the window it would hide what to press. */}
        <div>
          <PhoneDeck />
          <Chapters />
          <section id="rest" aria-labelledby={REST_TITLE_ID} data-testid="overview-rest" className={styles.rest}>
            <Fold titleId={REST_TITLE_ID} title={t('rest.title')} heading={look.heading}>
              <ul>
                {REST.map((id) => (
                  <li key={id}>
                    <h3>
                      {t(`rest.${id}.name`)}
                      {isOnlyOnSome(id) ? <small>{t(`rest.${id}.only`)}</small> : null}
                    </h3>
                    <p>{t(`rest.${id}.line`)}</p>
                  </li>
                ))}
              </ul>
            </Fold>
          </section>
          <section aria-labelledby={END_TITLE_ID} data-testid="overview-closing" className={styles.end}>
            <h2 id={END_TITLE_ID}>{t('end.title')}</h2>
            <div>
              <GetFile {...download} testId="overview-closing" />
              <button type="button" className={styles.again} onClick={(event) => player.current?.startOver(event.detail === 0)}>
                {t('story.again')}
              </button>
            </div>
          </section>
          <PhoneDock testId="overview-dock">
            <GetFile {...download} testId="overview-dock" isAlone />
          </PhoneDock>
        </div>
        <SiteFooter />
      </main>
    </div>
  );
}
