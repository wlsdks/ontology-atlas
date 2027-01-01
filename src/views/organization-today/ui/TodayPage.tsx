import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useLocale } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { cn } from '@/shared/lib/cn';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { folderRoles } from '@/shared/lib/organization/folder-roles';
import { holderUnread } from '@/shared/lib/organization/unread-files';
import { useOrganizationSeat, writeOrganizationSeat } from '@/shared/lib/preferences/organization-seat-preference';
import type { OrganizationRisk, OrganizationToday } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { removeFile as removeVaultFile } from '@/shared/lib/vault-folder/checked-save';
import { contentsOfFolder, isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import { Button, FeatureStage, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { ROW } from '@/shared/ui/controls/row-list';
import { SectionHeading } from '@/shared/ui/layout/section-heading';

import { useOrganizationAgent } from '@/widgets/agent-talk-panel';
import { StartStage, UnreadFilesNote, useFolderProblems } from '@/widgets/organization-claim';
import { ClosePromiseDialog, type OpenPromise } from '@/widgets/organization-hand-form';

import { useClaimsRead } from '../model/use-claims-read';
import { useKeepNote } from '../model/use-keep-note';
import { useTodayRead } from '../model/use-today-read';
import { PromisesSection, SeatLine } from './PromisesSection';
import { RiskDetail } from './RiskDetail';
import { askText, RiskCompactList, RiskLead, RiskRows } from './RiskParts';
import { AskSection, CalmDay, DraftsSection, NewSection, UnreadHeadline } from './TodaySections';
import { StepKey } from './StepKey';
import { TodayArtwork } from './TodayArtwork';
import { TodayField } from './TodayField';
import { dayDate, useTodayWords, type TodayWords } from './today-words';

type TodayState = 'no-folder' | 'nothing-read' | 'loading' | 'reading' | 'failed' | 'day' | 'calm';

/** The risk open in place, by what it is about, so a re-read that keeps it keeps it open. */
const riskKey = (risk: OrganizationRisk) => `${risk.kind}\u0000${risk.about.map((about) => about.slug).join('|')}`;

/** The open promise a risk is about, whose ending can be recorded; `null` for any other risk. */
const promiseOf = (risk: OrganizationRisk, today: OrganizationToday): OpenPromise | null =>
  today.promises.find((promise) => promise.commitment.slug === risk.about[0]?.slug)?.commitment ?? null;

/** Two columns from this width of the page's own column; one below it. */
const COLUMNS = '@[60rem]/today:grid-cols-[minmax(0,11fr)_minmax(0,7fr)] @[60rem]/today:gap-x-16';
/** The day's areas: stacked in one column; in two, the second column spans both rows of the first. */
const DAY_AREAS = "[grid-template-areas:'risks'_'side'_'rest'] @[60rem]/today:[grid-template-areas:'risks_side'_'rest_side'] @[60rem]/today:grid-rows-[auto_1fr]";

/**
 * `/today`: the first screen of an organization folder each morning. What might break (the first
 * risk large, the rest as rows), what arrived in the last seven days, the open promises by day,
 * a few questions to ask and of whom, drafts waiting and sources not yet read, all from one read of
 * `organization_today`; on a day with nothing, one sentence and the next five days. The field at
 * the top keeps a typed sentence as a note. A risk opens in place, its list at the left and its
 * detail at the right; Escape closes it and gives the focus back to its row.
 */
export function TodayPage() {
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const organizationFolder = isOrganizationFolder(vault.manifest);
  // A folder that holds only its template has nothing Today could say: it points to Organization,
  // where sources are read, instead of calling the day calm before anything was read.
  const nothingRead = organizationFolder && !contentsOfFolder(vault.manifest).shape.organizationDocuments;
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const readRoot = organizationFolder && !nothingRead && !vaultLoading ? rootPath : null;
  const seatSlug = useOrganizationSeat(readRoot);
  const problems = useFolderProblems(readRoot, vault.manifest);
  const words = useTodayWords(useMemo(() => holderUnread(problems), [problems]));
  const { t } = words;
  const read = useTodayRead(readRoot, vault.manifest, seatSlug);
  const locale = useLocale();
  const roles = useMemo(() => folderRoles(vault.manifest?.docs ?? [], locale, problems), [locale, problems, vault.manifest]);
  const toast = useToast();

  const handle = vault.handle;
  const removeFile = useMemo(() => (handle ? (path: string, written: string) => removeVaultFile(handle, path, { text: written }) : null), [handle]);
  const keepNote = useKeepNote({ rootPath, removeFile, onChanged: read.reread });

  const today = read.value;
  // The open risk waits for the person's return, by Back or by the menu.
  const [openKey, setOpenKey] = useArrivalMemory<string | null>(rootPath && `${rootPath}:today-risk`, null);
  const openIndex = today && openKey !== null ? today.risks.findIndex((risk) => riskKey(risk) === openKey) : -1;
  const openRisk = openIndex >= 0 && today ? today.risks[openIndex] ?? null : null;
  // The day and an open risk keep their own places, so closing a risk returns to where the day stood.
  const pageScroll = useKeptScroll(rootPath && `${rootPath}:today${openRisk ? `:${riskKey(openRisk)}` : ''}`);
  const leadOpenRef = useRef<HTMLButtonElement | null>(null);
  const rowsRef = useRef<HTMLElement | null>(null);
  const focusIntent = useFocusIntent();
  const claims = useClaimsRead(readRoot, openRisk !== null, vault.manifest);

  const open = useCallback((index: number) => {
    const risk = today?.risks[index];
    if (risk) setOpenKey(riskKey(risk));
  }, [setOpenKey, today]);
  /** Closes the open risk and hands the focus back to its row in the day's own list, once it is drawn again. */
  const close = useCallback(() => {
    const index = openIndex;
    setOpenKey(null);
    // A calm day draws no row per risk: its one line of risks takes the focus back.
    focusIntent.focus(() =>
      (index === 0 ? null : rowsRef.current?.querySelector<HTMLElement>(`[data-testid="today-risk-row"][data-index="${index}"]`)) ?? leadOpenRef.current,
    );
  }, [focusIntent, openIndex, setOpenKey]);
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || !openRisk || event.defaultPrevented) return;
    event.stopPropagation();
    close();
  };
  const copyAsk = useCallback(async (risk: OrganizationRisk) => {
    if (await copyText(askText(risk, words))) toast.show(t('today.risks.copied'), 'info');
  }, [t, toast, words]);

  // The folder is kept with the promise: one switched under the form closes it.
  /** What Deliverables reads as the document the person left open, so the press arrives on this one. */
  const openDraft = (path: string) => writeArrivalMemory(`${rootPath}:deliverables-document`, { kind: 'deliverable', path });
  const [ending, setEnding] = useState<{ rootPath: string; promise: OpenPromise } | null>(null);
  const recordingOf = (risk: OrganizationRisk) => {
    const promise = today && rootPath ? promiseOf(risk, today) : null;
    return promise && rootPath ? () => setEnding({ rootPath, promise }) : null;
  };
  /** The promise has left the day: what is now first takes its place, and the focus. */
  const recorded = () => {
    setEnding(null);
    setOpenKey(null);
    focusIntent.focus(() => leadOpenRef.current ?? document.getElementById('main'));
  };

  const state: TodayState = vaultLoading
    ? 'loading'
    : mode === 'no-folder'
      ? 'no-folder'
      : nothingRead
        ? 'nothing-read'
        : read.failed
        ? 'failed'
        : !today ? 'reading' : today.calm ? 'calm' : 'day';
  const seatLine = today && rootPath ? (
    <SeatLine seat={today.seat} roles={roles} words={words} onChoose={(slug) => writeOrganizationSeat(rootPath, slug)} />
  ) : null;
  const shown = state === 'day' || state === 'calm';

  return (
    <div ref={pageScroll} className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        data-testid="today"
        data-today-state={state}
        data-today-open={openRisk ? openIndex : undefined}
        onKeyDown={closeOnEscape}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          title={t('today.title')}
          meta={today ? (
            <p data-testid="today-date" className="whitespace-nowrap text-body leading-body text-[color:var(--color-text-tertiary)]">
              {words.format.dateTime(dayDate(today.today), { month: 'long', day: 'numeric', weekday: 'long' })}
            </p>
          ) : null}
          actions={shown ? seatLine : null}
        />
        <div className={cn(PAGE_FRAME, '@container/today flex flex-col gap-6', shown ? 'pb-16' : PAGE_STAGE_FILL)}>
          {/* A sentence of its own, so it still reads whole if the page's title is one day left to the rail. */}
          {shown ? <p data-testid="today-purpose" className="break-words text-body leading-body text-[color:var(--color-text-secondary)]">{t('today.purpose')}</p> : null}
          {shown ? <TodayField folder={rootPath} label={t('today.field.label')} what={t('today.field.what')} disabled={!rootPath} onKeep={keepNote} /> : null}
          {shown ? <UnreadFilesNote problems={problems} /> : null}
          {state === 'loading' || state === 'reading' ? (
            <WaitStage mark="reading" delayed data-testid="today-reading" className={PAGE_WAIT_LIFT} title={t('today.reading')} />
          ) : state === 'failed' ? (
            <WaitStage
              title={t('readFailed')}
              data-testid="today-failed"
              className={PAGE_WAIT_LIFT}
              action={(
                <Button type="button" variant="outline" className="mt-5" onClick={read.retry} data-testid="today-read-again">
                  {t('readAgain')}
                </Button>
              )}
            />
          ) : state === 'no-folder' ? (
            <FeatureStage
              data-testid="today-no-folder"
              art={() => <TodayArtwork />}
              title={t('today.purpose')}
              action={<OpenVaultCta testId="today-open-vault" />}
            />
          ) : state === 'nothing-read' ? (
            <TodayStart rootPath={rootPath} title={t('today.nothingReadTitle')} />
          ) : today && openRisk ? (
            <div className="grid min-w-0 gap-8 pt-2 @[60rem]/today:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
              <nav aria-labelledby="today-risks-open" className="min-w-0 @[60rem]/today:sticky @[60rem]/today:top-6 @[60rem]/today:self-start">
                <SectionHeading id="today-risks-open" title={t('today.risks.title')} count={today.risks.length} />
                <RiskCompactList risks={today.risks} open={openIndex} words={words} onOpen={open} />
                <div className="pt-6"><StepKey words={words} narrow /></div>
              </nav>
              <RiskDetail risk={openRisk} today={today} index={openIndex} documents={claims} words={words} onClose={close} onCopy={() => void copyAsk(openRisk)} onRecord={recordingOf(openRisk)} />
            </div>
          ) : today ? (
            <>
            {today.sourcesUnread.length > 0 ? <UnreadHeadline sources={today.sourcesUnread} rootPath={rootPath} words={words} /> : null}
            <TodayDay today={today} words={words} leadOpenRef={leadOpenRef} rowsRef={rowsRef} onOpenDraft={openDraft} onOpen={open} onCopy={(risk) => void copyAsk(risk)} recordingOf={recordingOf} />
            </>
          ) : null}
        </div>
      </main>
      {ending && ending.rootPath === rootPath ? (
        <ClosePromiseDialog
          promise={ending.promise}
          roles={roles}
          rootPath={ending.rootPath}
          onChanged={read.reread}
          onRecorded={recorded}
          onClose={() => setEnding(null)}
        />
      ) : null}
    </div>
  );
}

/** Today of a folder nobody has read yet: its own component, so an agent is looked for only while it shows. */
function TodayStart({ rootPath, title }: { rootPath: string | null; title: string }) {
  const { route } = useOrganizationAgent(rootPath);
  return <StartStage testId="today-nothing-read" art={() => <TodayArtwork />} title={title} rootPath={rootPath} agentMissing={route === 'unavailable'} kind="commitment" />;
}

/**
 * The day at rest: the two columns; on a day with nothing, one column of the sentence, the next five
 * days, and one line each for what might break and whom to ask.
 */
function TodayDay({ today, words, leadOpenRef, rowsRef, onOpen, onOpenDraft, onCopy, recordingOf }: {
  today: OrganizationToday;
  words: TodayWords;
  leadOpenRef: Ref<HTMLButtonElement>;
  rowsRef: Ref<HTMLElement>;
  onOpenDraft: (path: string) => void;
  onOpen: (index: number) => void;
  onCopy: (risk: OrganizationRisk) => void;
  recordingOf: (risk: OrganizationRisk) => (() => void) | null;
}) {
  const { t } = words;
  const [lead, ...rest] = today.risks;
  if (today.calm) {
    return (
      <div className={cn('grid min-w-0 pt-2', COLUMNS)}>
        <div className="flex min-w-0 flex-col gap-10">
          <div className="flex min-w-0 flex-col gap-3">
            <CalmDay today={today} words={words} />
          </div>
          <div className="flex min-w-0 flex-col gap-6 border-t border-[color:var(--color-divider)] pt-4">
            {lead ? (
              <button
                ref={leadOpenRef}
                type="button"
                data-testid="today-risk-row"
                data-index={0}
                onClick={() => onOpen(0)}
                className={cn(ROW, 'h-10 w-auto justify-self-start grid-flow-col justify-start -mx-2')}
              >
                <span className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                  {t('today.risks.title')} <span className="tabular-nums">{today.risks.length}</span>
                </span>
                <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('today.calm.noneNew')}</span>
              </button>
            ) : null}
            <AskSection today={today} words={words} questionsShown={false} />
            <DraftsSection today={today} words={words} onOpen={onOpenDraft} />
          </div>
        </div>
      </div>
    );
  }
  // One column reads risks, then the promises and whom to ask, then what is new; two columns keep
  // the second column beside both, its extra height going to the lower row only.
  return (
    <div className={cn('grid min-w-0 gap-y-12 pt-2', COLUMNS, DAY_AREAS)}>
      {lead ? (
        <section ref={rowsRef} aria-labelledby="today-risks" data-testid="today-risks" className="flex min-w-0 flex-col [grid-area:risks]">
          <SectionHeading id="today-risks" title={t('today.risks.title')} count={today.risks.length} />
          <div className="flex min-w-0 flex-col gap-4">
            <RiskLead risk={lead} today={today} words={words} openRef={leadOpenRef} onOpen={() => onOpen(0)} onCopy={() => onCopy(lead)} onRecord={recordingOf(lead)} />
            {rest.length > 0 ? <RiskRows risks={rest} offset={1} words={words} onOpen={onOpen} /> : null}
          </div>
          <div className="pt-6"><StepKey words={words} /></div>
        </section>
      ) : null}
      <div className="flex min-w-0 flex-col gap-12 [grid-area:side]">
        <PromisesSection today={today.today} promises={today.promises} seat={today.seat} words={words} />
        <AskSection today={today} words={words} />
        <DraftsSection today={today} words={words} onOpen={onOpenDraft} />
      </div>
      <div className="flex min-w-0 flex-col gap-12 [grid-area:rest]">
        <NewSection today={today} words={words} />
        {lead ? null : <StepKey words={words} />}
      </div>
    </div>
  );
}
