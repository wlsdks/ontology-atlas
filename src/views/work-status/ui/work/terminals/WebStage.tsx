import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { ArrowLeft, ArrowRight, Globe, LoaderCircle, RotateCw, SquareArrowOutUpRight, X } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { PageState } from '@/shared/contract/web-pages';
import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { cn } from '@/shared/lib/cn';
import { afterRest, pollAgain } from '@/shared/lib/scheduling/delays';
import { terminalPorts } from '@/shared/lib/started-work/tauri-started-work-link';
import { placeOf } from '@/shared/lib/web-tab/seat-cover';
import { pagesStandInAtlas, webTabLink } from '@/shared/lib/web-tab/tauri-web-tab';
import type { WebTab } from '@/shared/lib/web-tab/web-tabs';
import { Button, IconButton } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { StageStrip } from '../StageStrip';
import { webTabs } from '../web-desk';
import { FOCUS_CLASS } from '../work-classes';
import { hostOf } from './use-web-tabs';
import { useSeat } from './use-seat';

const PORTS_AGAIN_MS = 2000;
/** A load that takes the place of one just begun rests in between, for a moment that no one sees. */
const NOTHING_LOADS_AFTER_MS = 500;
const AS_AN_ADDRESS = { inputMode: 'url', spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', autoComplete: 'off' } as const;
const withCommand = (key: string) => (isApplePlatform() ? { key, meta: true, withoutShift: true, withoutControl: true, alt: false } : { key, meta: true, shift: true, alt: false });

/** The first press takes the whole address, as in a browser; the next one sets the cursor. */
const takeWhole = (event: MouseEvent<HTMLInputElement>) => {
  if (document.activeElement === event.currentTarget) return;
  event.preventDefault();
  event.currentTarget.focus();
};

export interface WebStageProps {
  tab: WebTab;
  /** Of the task or the project it stands in, whose terminals may serve a page. */
  terminals: readonly string[];
  idPrefix: string;
  name: string;
  fieldRef: RefObject<HTMLInputElement | null>;
}

/** A browser tab: a field and what is served here, then the page under its bar. */
export function WebStage({ tab, terminals, idPrefix, name, fieldRef }: WebStageProps) {
  const seat = useRef<HTMLDivElement>(null);
  const { id, state } = tab;
  const isAsked = tab.page !== null || tab.isOpening;
  const picture = useSeat(seat, state?.trouble ? null : tab.page, state?.hasKeyboard === true);
  const go = useCallback(async (address: string) => {
    if (address.trim() === '' || !seat.current) return false;
    const isOpened = await webTabs.go(id, address, placeOf(seat.current));
    // The person may have gone to another tab, or left Work, before the answer.
    if (isOpened && seat.current) webTabs.focus(id);
    return isOpened;
  }, [id]);
  return (
    <section role="tabpanel" id={`${idPrefix}-tabpanel-${id}`} aria-labelledby={`${idPrefix}-tab-${id}`} aria-label={name} data-testid="work-browser" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {isAsked ? <PageBar tab={tab} fieldRef={fieldRef} onGo={go} /> : null}
      {state?.refusedDownload != null ? <DownloadStrip address={state.refusedDownload} /> : null}
      <div ref={seat} aria-busy={state?.isLoading === true} data-testid="work-browser-seat" className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {picture ? <img src={picture} alt="" className="absolute top-0 left-0 h-full max-w-none object-cover object-left-top" /> : null}
        {!isAsked ? <Start tab={tab} terminals={terminals} fieldRef={fieldRef} onGo={go} /> : state?.trouble ? <DidNotCome trouble={state.trouble} address={state.address} onAgain={() => webTabs.step(id, 'reload')} /> : null}
      </div>
    </section>
  );
}

function PageBar({ tab, fieldRef, onGo }: { tab: WebTab; fieldRef: RefObject<HTMLInputElement | null>; onGo: (address: string) => Promise<boolean> }) {
  const t = useTranslations('workStatus.startWork.browser');
  const { id, state } = tab;
  const address = state?.address ?? '';
  const isLoading = state?.isLoading === true;
  /** What the person writes over the address. */
  const [draft, setDraft] = useState<string | null>(null);
  /** What they asked for last, until its page comes or nothing loads; the field goes on naming the page that stands. */
  const [asked, setAsked] = useState<string | null>(null);
  const [said, setSaid] = useState({ address, isLoading });
  if (said.address !== address || said.isLoading !== isLoading) {
    setSaid({ address, isLoading });
    if (said.address !== address) setAsked(null);
  }
  useEffect(() => (asked === null || isLoading ? undefined : afterRest(() => setAsked(null), NOTHING_LOADS_AFTER_MS)), [asked, isLoading]);
  const typed = draft ?? address;
  const isWritten = draft !== null;
  useLayoutEffect(() => {
    // An address that changes under the typing focus stays selected, so the next key replaces it.
    if (!isWritten && document.activeElement === fieldRef.current) fieldRef.current?.select();
  }, [address, isWritten, fieldRef]);
  const send = async () => {
    setAsked(typed === address ? null : typed.trim());
    if (await onGo(typed)) setDraft((now) => (now === typed ? null : now));
    else setAsked(null);
  };
  const step = (to: 'back' | 'forward' | 'reload' | 'stop') => () => {
    setAsked(null);
    webTabs.step(id, to);
  };
  useTypingShortcuts([
    { combo: withCommand('l'), inFields: true, once: true, onFire: () => fieldRef.current?.select() },
    { combo: withCommand('r'), inFields: true, once: true, onFire: step('reload') },
  ]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    // WebKit hands a key that no one took to whoever has the keyboard next, which is the page.
    event.preventDefault();
    if (event.key === 'Enter') void send();
    else {
      event.stopPropagation();
      setDraft(null);
      webTabs.focus(id);
    }
  };
  return (
    <div data-testid="work-browser-bar" className="flex min-h-10 flex-none items-start gap-1.5 border-b border-[color:var(--color-divider)] p-1.5">
      <div className="flex h-7 flex-none items-center gap-0.5">
        <IconButton size="sm" label={t('back')} title={t('back')} data-testid="work-browser-back" disabled={!state?.canGoBack} onClick={step('back')}><ArrowLeft aria-hidden size={ICON_SIZE.md} /></IconButton>
        <IconButton size="sm" label={t('forward')} title={t('forward')} data-testid="work-browser-forward" disabled={!state?.canGoForward} onClick={step('forward')}><ArrowRight aria-hidden size={ICON_SIZE.md} /></IconButton>
        {isLoading ? (
          <IconButton size="sm" label={t('stop')} title={t('stop')} data-testid="work-browser-stop" onClick={step('stop')}><X aria-hidden size={ICON_SIZE.md} /></IconButton>
        ) : (
          <IconButton size="sm" label={t('reload')} title={t('reload')} data-testid="work-browser-reload" onClick={step('reload')}><RotateCw aria-hidden size={ICON_SIZE.md} /></IconButton>
        )}
      </div>
      <Input
        ref={fieldRef}
        {...AS_AN_ADDRESS}
        aria-label={t('address')}
        data-testid="work-browser-address"
        size="sm"
        value={typed}
        error={tab.refused && isWritten ? t(tab.refused === 'not-an-address' ? 'notAnAddress' : 'notOpened') : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onMouseDown={takeWhole}
        onFocus={(event) => event.target.select()}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1"
      />
      {asked !== null && isLoading ? (
        <span role="status" data-testid="work-browser-opening" title={asked} className="flex h-7 max-w-[40%] min-w-0 flex-none items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
          <LoaderCircle aria-hidden size={ICON_SIZE.sm} className="flex-none motion-safe:animate-spin" />
          <span className="truncate">{t('opening', { address: asked })}</span>
        </span>
      ) : null}
      <div className="flex h-7 flex-none items-center">
        <IconButton size="sm" label={t('openOutside')} title={t('openOutside')} data-testid="work-browser-outside" disabled={address === ''} onClick={() => webTabLink.openInOwnBrowser(address)}><SquareArrowOutUpRight aria-hidden size={ICON_SIZE.md} /></IconButton>
      </div>
    </div>
  );
}

/** The ports that the programs of these terminals serve, while this is drawn; `null` before the first answer. */
function usePorts(terminals: readonly string[]): readonly number[] | null {
  const [ports, setPorts] = useState<readonly number[] | null>(null);
  const asked = terminals.join(' ');
  useEffect(() => {
    let isLeft = false;
    let cancel = () => {};
    const read = async () => {
      const now = await terminalPorts(asked === '' ? [] : asked.split(' '));
      if (isLeft) return;
      if (now) setPorts((before) => (before?.join() === now.join() ? before : now));
      cancel = pollAgain(() => void read(), PORTS_AGAIN_MS);
    };
    void read();
    return () => {
      isLeft = true;
      cancel();
    };
  }, [asked]);
  return ports;
}

function Start({ tab, terminals, fieldRef, onGo }: { tab: WebTab; terminals: readonly string[]; fieldRef: RefObject<HTMLInputElement | null>; onGo: (address: string) => Promise<boolean> }) {
  const t = useTranslations('workStatus.startWork.browser');
  const ports = usePorts(terminals);
  const [typed, setTyped] = useState('');
  const rows = useRef<HTMLUListElement>(null);
  useEffect(() => fieldRef.current?.focus({ preventScroll: true }), [fieldRef]);
  const walk = (event: KeyboardEvent) => {
    if (isImeComposing(event) || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    const stops = [fieldRef.current, ...(rows.current?.querySelectorAll('button') ?? [])];
    const to = stops[stops.indexOf(document.activeElement as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1)];
    if (!to) return;
    event.preventDefault();
    to.focus();
  };
  const refused = tab.refused ? t(tab.refused === 'not-an-address' ? 'notAnAddress' : 'notOpened') : undefined;
  return (
    <div onKeyDown={walk} className="mx-auto flex w-full max-w-120 flex-col px-6 pt-[max(2.5rem,18cqh)]">
      <Input
        ref={fieldRef}
        {...AS_AN_ADDRESS}
        aria-label={t('address')}
        data-testid="work-browser-first"
        size="lg"
        placeholder={t('placeholder')}
        value={typed}
        error={refused}
        hint={pagesStandInAtlas() ? undefined : t(tab.wentOutside ? 'wentOutside' : 'opensOutside')}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || isImeComposing(event)) return;
          event.preventDefault();
          void onGo(typed);
        }}
      />
      {ports && ports.length > 0 ? (
        <ul ref={rows} aria-label={t('servedHere')} className="motion-swap-in mt-3">
          {ports.map((port) => (
            <li key={port}>
              <button type="button" data-testid="work-browser-port" onClick={() => void onGo(String(port))} className={cn('flex h-10 w-full items-center gap-3 rounded-chip px-3 text-left text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>
                <Globe aria-hidden size={ICON_SIZE.md} className="flex-none text-[color:var(--color-text-tertiary)]" />
                <span className="font-terminal text-code leading-code">{`localhost:${port}`}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const TROUBLE = { offline: 'offline', 'no-answer': 'noAnswer', 'not-secure': 'notSecure', stopped: 'stopped' } as const;

function DidNotCome({ trouble, address, onAgain }: { trouble: NonNullable<PageState['trouble']>; address: string; onAgain: () => void }) {
  const t = useTranslations('workStatus.startWork.browser');
  const says = TROUBLE[trouble];
  return <ReadFailedStage data-testid="work-browser-failed" title={t(`${says}.title`, { host: hostOf(address) ?? address })} body={t(`${says}.body`)} action={{ label: t('again'), testId: 'work-browser-again', onClick: onAgain }} />;
}

function DownloadStrip({ address }: { address: string }) {
  const t = useTranslations('workStatus.startWork.browser');
  // A file that the page made itself has no address outside it.
  const isOnTheWeb = /^https?:/i.test(address);
  return <StageStrip testId="work-browser-download" text={t('noDownloads')} action={isOnTheWeb ? <Button size="xs" variant="outline" onClick={() => webTabLink.openInOwnBrowser(address)}>{t('openOutside')}</Button> : undefined} />;
}
