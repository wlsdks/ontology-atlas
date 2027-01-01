import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { LiveAnnouncer } from '@/shared/ui/status/live-announcer';

import { LEDGE_SIZE } from '../ledge/ledge-place';
import { MoruLedgeDoor } from '../ledge/MoruLedgeDoor';
import { useFeetOnLedge } from '../ledge/use-feet-on-ledge';
import { focusHim } from '../lib/focus-him';
import { useWindowSize } from '../lib/use-window-size';
import { placeOfDrop, type MoruCorner } from '../model/kept-place';
import { figureImages } from '../model/figure-clips';
import { moruFirstHideSaid, moruRestMovesPreference, moruShownPreference, useKeptPlace, writeKeptPlace } from '../model/moru-preferences';
import type { MoruTalk } from '../model/moru-talk';
import { pagePlace, usePagePlace } from '../model/page-place';
import { requestIdOf } from '../model/seen-request';
import type { MoruSpot } from '../model/standing-spot';
import { wordsPlace } from '../model/words-place';
import { MoruFigure } from './MoruFigure';
import { MoruMenu } from './MoruMenu';
import { MoruRequestCard } from './MoruRequestCard';
import { useDecoded } from './MoruSprite';
import { MoruWords } from './MoruWords';
import { REACH_MS, useRequestCard } from './use-request-card';
import { useShownState } from './use-shown-state';

const NEWS_STAYS_MS = 6_000;
const HOVER_BEFORE_WORDS_MS = 500;
const LINE_TAIL = 10;
const CARD_TAIL = 12;

interface MoruProps {
  spot: MoruSpot;
  corner: MoruCorner;
  talk: MoruTalk;
  /** The panel was hidden just now, so he may say once that he is the way back. */
  justHidden: boolean;
  /** The screen itself lists what waits, so his card, which would lie over that, does not come. */
  isListedHere?: boolean;
  onOpenTalk: () => void;
  /** Opens the talk that holds the request on his card. */
  onSeeAll: () => void;
  onShowConcept: (id: string) => void;
  onAnswer: (key: string, choice: 'allow_once' | 'reject_once') => void;
  onTakenOff: () => void;
}

/** Moru while he stands, on his spot or where the page draws him: the figure, what he says, his menu. Mounted only then, so nothing of him runs behind the panel. */
export function Moru({ spot, corner, talk, justHidden, isListedHere = false, onOpenTalk, onSeeAll, onShowConcept, onAnswer, onTakenOff }: MoruProps) {
  const t = useTranslations('moru');
  const window = useWindowSize();
  const restMoves = moruRestMovesPreference.use();
  const wasMoved = useKeptPlace(corner.place) !== null;
  const place = usePagePlace();
  const { door } = place;
  const [wasOnThePage, setWasOnThePage] = useState(false);
  if (door && !wasOnThePage) setWasOnThePage(true);
  const lastPlace = useRef(place);
  useLayoutEffect(() => {
    if (lastPlace.current.door !== place.door && place.hadFocus) focusHim();
    lastPlace.current = place;
    pagePlace.focusWasGiven();
  }, [place]);
  const { size } = spot;
  const { state, minutes } = useShownState(talk.facts);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const [isMoving, setMoving] = useState(false);
  const [isCarried, setCarried] = useState(false);
  const noticed = useNoticed();
  useDecoded(useMemo(() => figureImages(size), [size]));

  const news = useStays(state === 'done' || state === 'failed' ? talk.ended?.key ?? null : null, NEWS_STAYS_MS);
  const isQuietNews = useStays(state === 'quiet' ? talk.stepKey : null, NEWS_STAYS_MS);
  const firstHide = useFirstHide(justHidden);

  const { doing, request } = talk;
  const doingWords = doing.concept && doing.kind !== 'any' ? t(`doing.${doing.kind}`, { name: doing.concept.name }) : t('doing.any');
  const stop = talk.ended?.stop ?? null;
  const stoppedWords = stop === null || stop === 'stopped' ? t('mark.stopped') : stop === 'notWhole' ? t('mark.notWhole') : t('mark.failed', { why: t(`why.${stop}`) });
  const answerWords = t('mark.answer', { count: talk.ended?.changed ?? 0 });
  const stateWords = {
    resting: t('resting'),
    working: doing.concept ? `${t('name')}, ${doingWords}` : doingWords,
    quiet: `${t('name')}, ${t('doing.quiet', { minutes })}`,
    waiting: t('mark.needsYou'),
    done: answerWords,
    failed: `${t('name')}, ${stoppedWords}`,
  }[state];

  const thanks = useThanks(state === 'waiting' && request ? requestIdOf(request) : null, talk.facts.working?.startedAt ?? null);
  const card = useRequestCard(state === 'waiting' ? request : null, isListedHere || isMenuOpen || isMoving || isCarried);
  const asks = card.isUp ? request : null;
  // Held as last drawn, not as it first came, so a card on its way out keeps its buttons.
  const heldRequest = useHeldValue(asks, asks && `${asks.key}:${asks.ask.kind}:${asks.read}`);
  const quietSays = !isMenuOpen && !isMoving && !isCarried;
  const isHovered = quietSays && noticed.isNear;
  const says: 'firstHide' | 'quiet' | 'news' | 'doing' | 'open' | null = !quietSays || state === 'waiting' ? null
    : state === 'quiet' ? (isQuietNews || isHovered ? 'quiet' : null)
      : news ? 'news'
        : firstHide ? 'firstHide'
          : state === 'working' && isHovered ? 'doing'
            : state === 'resting' && noticed.isLong ? 'open' : null;
  const heldSays = useHeldValue(says);

  const feetOnLedge = useFeetOnLedge(door, isMenuOpen || says !== null || card.isUp);
  const feet = feetOnLedge ?? spot.feet;
  const besideHim = wordsPlace(feet, door ? LEDGE_SIZE : size, window, door !== null);

  const notice = (next: boolean, by: 'pointer' | 'focus') => {
    if (next) {
      noticed.begin();
      card.enter(by, 'him');
    } else {
      noticed.leave();
      card.leave(by);
    }
  };
  const openMenu = () => {
    noticed.end();
    setMenuOpen(true);
  };
  const closeMenu = useCallback((returnsFocus: boolean) => {
    setMenuOpen(false);
    if (returnsFocus) focusHim();
  }, []);

  return (
    <>
      <LiveAnnouncer message={isMoving ? t('menu.moving') : state === 'waiting' ? t('mark.needsYou') : ''} />
      {door ? (
        <MoruLedgeDoor door={door} state={state} name={stateWords} onPress={onOpenTalk} onMenu={openMenu} onNotice={notice} onReachedByKey={card.reachedByKey} />
      ) : (
        <div className={wasOnThePage ? 'transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)] starting:opacity-0' : undefined}>
          <MoruFigure
            feet={spot.feet}
            size={size}
            window={window}
            state={state}
            stepKey={talk.stepKey}
            name={stateWords}
            label={state === 'quiet' && says === null ? t('doing.quietShort', { minutes }) : null}
            restMoves={restMoves}
            isThankful={thanks.isThankful}
            isProud={(talk.ended?.changed ?? 0) > 0}
            isMoving={isMoving}
            onMovingEnds={() => setMoving(false)}
            onPress={onOpenTalk}
            onPlace={(dropped) => writeKeptPlace(corner.place, placeOfDrop(dropped, corner, size, window))}
            onCarried={setCarried}
            onMenu={openMenu}
            onNotice={notice}
            onReachedByKey={card.reachedByKey}
          />
        </div>
      )}
      <MoruWords open={says !== null} place={besideHim} tailFromEdge={LINE_TAIL} testId="moru-words" className="h-9 px-3">
        <div className="flex h-full items-center gap-2 whitespace-nowrap" onPointerOver={noticed.stay} onPointerLeave={noticed.leave}>
          {heldSays === 'doing' ? (
            <button
              type="button"
              tabIndex={-1}
              disabled={!doing.concept}
              className="flex min-w-0 items-center gap-2 enabled:hover:text-[color:var(--color-text-primary)]"
              onClick={() => doing.concept && onShowConcept(doing.concept.id)}
            >
              <span className="min-w-0 truncate">{doingWords}</span>
              {talk.facts.working ? <Elapsed since={talk.facts.working.startedAt} /> : null}
            </button>
          ) : heldSays === 'open' ? (
            <>
              {t('openTalk')}
              <span className="font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">{commandKey()}J</span>
            </>
          ) : (
            <span className="min-w-0 truncate">
              {heldSays === 'quiet' ? t('doing.quiet', { minutes }) : heldSays === 'news' ? (state === 'failed' ? stoppedWords : answerWords) : heldSays === 'firstHide' ? t('firstHide') : null}
            </span>
          )}
        </div>
      </MoruWords>
      <MoruWords open={asks !== null} place={besideHim} tone="waiting" tailFromEdge={CARD_TAIL} testId="moru-request">
        {heldRequest ? (
          <div
            onPointerOver={() => card.enter('pointer', 'card')}
            onPointerLeave={() => card.leave('pointer')}
            onFocus={() => card.enter('focus', 'card')}
            onBlur={() => card.leave('focus')}
          >
            <MoruRequestCard
              key={requestIdOf(heldRequest)}
              request={heldRequest}
              onAnswer={(key, choice) => {
                if (choice === 'allow_once') thanks.wasAllowed(requestIdOf(heldRequest));
                onAnswer(key, choice);
                card.fold();
              }}
              onSeeAll={onSeeAll}
              onPutAway={card.fold}
            />
          </div>
        ) : null}
      </MoruWords>
      {isMenuOpen ? (
        <MoruMenu
          feet={feet}
          onOpenTalk={onOpenTalk}
          onMove={door ? null : () => {
            setMoving(true);
            focusHim();
          }}
          onFirstPlace={wasMoved && !door ? () => {
            writeKeptPlace(corner.place, null);
            focusHim();
          } : null}
          onOff={() => {
            moruShownPreference.write(false);
            onTakenOff();
          }}
          onClose={closeMenu}
        />
      ) : null}
    </>
  );
}

function Elapsed({ since }: { since: number }) {
  const t = useTranslations('agentActivity');
  const { hours, minutes, seconds } = elapsedParts(useVisibleClock(1_000) - since);
  return (
    <span className="shrink-0 tabular-nums text-[color:var(--color-text-tertiary)]">
      {hours > 0 ? t('elapsedHours', { hours, minutes }) : minutes > 0 ? t('elapsedMinutes', { minutes, seconds }) : t('elapsedSeconds', { seconds })}
    </span>
  );
}

/** Whether the pointer or the keyboard is on him or his words, and whether it has stayed. */
function useNoticed() {
  const [near, setNear] = useState<'no' | 'near' | 'leaving'>('no');
  const [isLong, setLong] = useState(false);
  useEffect(() => {
    if (near === 'near') return holdFor(() => setLong(true), HOVER_BEFORE_WORDS_MS);
    if (near === 'leaving') return holdFor(() => { setNear('no'); setLong(false); }, REACH_MS);
    return undefined;
  }, [near]);
  const begin = useCallback(() => setNear('near'), []);
  const leave = useCallback(() => setNear((was) => (was === 'no' ? 'no' : 'leaving')), []);
  const end = useCallback(() => { setNear('no'); setLong(false); }, []);
  return { isNear: near !== 'no', isLong: near !== 'no' && isLong, begin, leave, stay: begin, end };
}

/** Whether the request that waited last was allowed on his card, the first one of its turn. */
function useThanks(waitingId: string | null, turnStartedAt: number | null) {
  const [allowedId, setAllowedId] = useState<string | null>(null);
  const [thankedTurn, setThankedTurn] = useState<number | null>(null);
  if (waitingId !== null && allowedId !== null && waitingId !== allowedId) setAllowedId(null);
  const wasAllowed = (requestId: string) => {
    if (turnStartedAt !== null && thankedTurn === turnStartedAt) return;
    setThankedTurn(turnStartedAt);
    setAllowedId(requestId);
  };
  return { isThankful: allowedId !== null, wasAllowed };
}

/** True for `ms` after `key` is first seen; a key seen before says nothing again. */
function useStays(key: string | null, ms: number): boolean {
  const [over, setOver] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) return;
    return holdFor(() => setOver(key), ms);
  }, [key, ms]);
  return key !== null && over !== key;
}

/** Said once on this computer, the first time he stands after the panel was put away. */
function useFirstHide(justHidden: boolean): boolean {
  const [says, setSays] = useState(() => justHidden && !moruFirstHideSaid.read());
  useEffect(() => {
    if (!says) return;
    moruFirstHideSaid.write(true);
    return holdFor(() => setSays(false), NEWS_STAYS_MS);
  }, [says]);
  return says;
}
