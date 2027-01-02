import { useRef } from 'react';
import { useTranslations } from 'use-intl';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { IN_REST } from '../../lib/phone/part-names';
import { PHONE } from '../../lib/phone/width';
import { RELEASE_FILES, type ReleaseFiles } from '../../lib/release/release-files';
import { noFileReason, useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { Chapters } from '../chapters/Chapters';
import look from '../look.module.css';
import { PhoneDay } from '../phone/PhoneDay';
import { PhoneEnd, PhoneScreen } from '../phone/PhoneEnd';
import { PhoneParts } from '../phone/PhoneParts';
import { ShareLink } from '../phone/ShareLink';
import { Player, type PlayerHandle } from '../play/Player';
import { SiteFooter } from '../SiteFooter';
import { GetFile } from './GetFile';
import styles from './overview.module.css';

const REST_TITLE_ID = 'overview-rest-title';
const END_TITLE_ID = 'overview-end-title';

/** What the page names after the six things a visitor did by hand. */
const REST = ['tickets', 'changes', 'architecture', 'library', 'thisComputer', 'menuBar', 'atlasHand', 'myConstellation', 'moru', 'browser'] as const;
/** A phone has a section for each of these (`PhoneParts`). */
const EXPLAINED_ON_PHONE: ReadonlySet<string> = new Set(Object.values(IN_REST));
/** The systems a thing runs on, where that is not all of them. */
const ONLY_ON = ['changes', 'architecture', 'thisComputer', 'menuBar', 'atlasHand', 'browser'] as const;
type OnlyOnSome = (typeof ONLY_ON)[number];
const isOnlyOnSome = (id: string): id is OnlyOnSome => (ONLY_ON as readonly string[]).includes(id);

/**
 * Serves /overview: one window of the app that the visitor plays by hand, six subjects from it that show
 * themselves one by one, the rest of the app by name, and the file once more. A phone gets a page of its own
 * (`PhoneDay`, `PhoneParts`), which shares only the rest of the app; the prerendered HTML holds both, and the width says which one stands.
 */
export function OverviewPage({ release = RELEASE_FILES }: { release?: ReleaseFiles }) {
  const visitor = useVisitorDesktopPlatform();
  const download = { release, thisComputer: visitorCardPlatform(visitor), noFile: noFileReason(visitor) };
  const player = useRef<PlayerHandle>(null);
  const t = useTranslations('overview');
  const isPhone = useMediaQuery(PHONE);

  return (
    <div className={`${look.page} relative flex min-h-full w-full flex-col`}>
      <GatewayNav
        overPicture
        phoneAction={
          <div data-for="handheld">
            <ShareLink testId="overview-bar-send" label={t('phone.send')} isInBar />
          </div>
        }
      />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        {isPhone ? null : (
          <div className={styles.wide}>
            <Player ref={player} download={<GetFile {...download} testId="overview-hero" />} />
          </div>
        )}
        <div>
          {isPhone ? null : (
            <div className={styles.wide}>
              <Chapters />
            </div>
          )}
          <PhoneDay />
          <PhoneScreen />
          <PhoneParts />
          <section id="rest" aria-labelledby={REST_TITLE_ID} data-testid="overview-rest" className={styles.rest}>
            <h2 id={REST_TITLE_ID} className={look.heading}>
              {t('rest.title')}
            </h2>
            <ul>
              <li className={styles.onlyOnPhone}>
                <h3>
                  {t('phone.accounts.name')}
                  <small>{t('rest.changes.only')}</small>
                </h3>
                <p>{t('phone.accounts.line')}</p>
              </li>
              {REST.map((id) => (
                <li key={id} className={EXPLAINED_ON_PHONE.has(id) ? styles.notOnPhone : undefined}>
                  <h3>
                    {t(`rest.${id}.name`)}
                    {isOnlyOnSome(id) ? <small>{t(`rest.${id}.only`)}</small> : null}
                  </h3>
                  <p>{t(`rest.${id}.line`)}</p>
                </li>
              ))}
            </ul>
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
          <PhoneEnd file={<GetFile {...download} testId="overview-phone" isAlone />} />
        </div>
        <SiteFooter />
      </main>
    </div>
  );
}
