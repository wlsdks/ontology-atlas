import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { DEFAULT_RECHECK_LIMIT, DEFAULT_SERVICE_ROUND_LIMIT, roundWidens, type ScheduleRecord, turnsPerDay } from '@/entities/library-round';
import { RECHECK_MAX_SENT_BYTES, type AgentReadiness, type RoundsRunnerValue } from '@/features/library-rounds';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { closeKeepingUnsavedText, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { controlClass } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { Link } from '@/shared/ui/routing/link';
import { Button } from '@/shared/ui';

import {
  NIGHTLY,
  blockWordsOf,
  chainNeedsAgent,
  chainOfRecord,
  chainPreviewKey,
  chainProblem,
  chainRecord,
  defaultChain,
  recheckLimitOf,
  settingsCadence,
  settingsOfRecord,
  settingsTimeValid,
  slotOfBlock,
  type AutomationChain as Chain,
  type AutomationLane,
  type AutomationSettings,
  type ChainBlock,
  type ChainSlot,
  type DoBlock,
} from '../model/automation-chain';
import { formatRecheckSize } from '../model/recheck-size';
import { firstServiceDraft } from '../model/round-draft';
import { capitalize, serviceLabel, unusedRoundName } from '../model/round-presentation';
import { usableServices, type ServiceList, type UsableServices } from '../model/usable-services';
import { AutomationBlockInset, type InsetView } from './AutomationBlockInset';
import { AutomationChain } from './AutomationChain';
import { holdsSavedAnswers, useFolderLabel } from './use-folder-label';
import { useCadenceLabel } from './use-cadence-label';
import styles from './automation-builder.module.css';

/** From this many agent runs a day the cost line changes ink: every thirty minutes or faster. */
const COST_ALARM_TURNS_PER_DAY = 48;

/** Why an import has no service picked; the inset beside it says what to do about the first three. */
const NO_SERVICE_PICKED = {
  unread: 'builder.invalid.serviceNotReady',
  waiting: 'builder.invalid.serviceNotReady',
  off: 'builder.invalid.serviceNotReady',
  none: 'builder.invalid.noService',
  usable: 'builder.invalid.pickService',
} as const satisfies Record<Exclude<UsableServices['kind'], 'reading'>, string>;

export interface AutomationBuilderProps {
  lane: AutomationLane;
  /** The automation being edited; `null` builds a new one from the lane's default chain. */
  round: ScheduleRecord | null;
  /** The blocks a new one starts on, when a screen asked for them by name. */
  startsOn?: Chain;
  allowedHere: boolean;
  agent: AgentReadiness;
  agentStarts: RoundsRunnerValue['agentStarts'];
  inRepository: boolean | null;
  services: ServiceList;
  folders: readonly string[];
  /** Names already taken, so a new source check or import is told apart from its sibling. */
  existingNames: readonly string[];
  running: boolean;
  /** Whether any automation is running now; a new source check then waits for its next due time. */
  anyRunning: boolean;
  lastFailed: boolean;
  onSave: (record: ScheduleRecord) => Promise<boolean>;
  onClose: () => void;
  onShowHistory: () => void;
}

const WARNING_INK = 'text-[color:var(--color-amber-source-a90)]';

/** The slot's settings when its block has any; a Then block has none, so its blocks show instead. */
const insetFor = (slot: ChainSlot): InsetView => ({ slot, mode: slot === 'then' ? 'palette' : 'settings' });

export function AutomationBuilder({
  lane, round, startsOn, allowedHere, agent, agentStarts, inRepository, services, folders, existingNames, running, anyRunning, lastFailed, onSave, onClose, onShowHistory,
}: AutomationBuilderProps) {
  const t = useTranslations('automations');
  const tRounds = useTranslations('library.rounds');
  const locale = useLocale();
  const cadenceLabel = useCadenceLabel();
  const folderLabel = useFolderLabel();
  const titleId = useId();
  const doRef = useRef<HTMLButtonElement>(null);
  const [chain, setChain] = useState<Chain>(() => (round ? chainOfRecord(round) : startsOn ?? defaultChain(lane)));
  const [settings, setSettings] = useState<AutomationSettings>(() => {
    const start = settingsOfRecord(round, lane);
    if (round === null && startsOn?.do === 'checkMap') return { ...start, ...NIGHTLY };
    return round === null && startsOn?.do === 'importService' ? { ...start, services: servicesToStartOn(services) } : start;
  });
  const [cadenceChosen, setCadenceChosen] = useState(false);
  const [view, setView] = useState<InsetView>(() => insetFor('do'));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const [opened] = useState({ chain, settings });
  const kept = useUnsavedText(opened.chain !== chain || opened.settings !== settings);
  const close = () => closeKeepingUnsavedText(onClose);

  useEffect(() => {
    doRef.current?.focus({ preventScroll: true });
  }, []);

  const problem = chainProblem(chain, settings, inRepository);
  const usable = usableServices(services);
  const derivedName = derivedNameOf(chain.do, settings, existingNames, t);
  const name = settings.name?.trim() || derivedName;
  const cadence = settingsCadence(settings);
  const record = chainRecord({ chain, settings, round, name, now: new Date() });
  // A different Do block is a different kind of run, which this Mac never allowed for this automation.
  const kindChanges = round !== null && record !== null && record.kind !== round.kind;
  const widened = round !== null && record !== null && !kindChanges && roundWidens(round, record);
  const asksToAllow = round === null || !allowedHere || kindChanges || widened;
  const canSave = record !== null && problem === null && settingsTimeValid(settings) && !saving;
  const previewKey = chainPreviewKey(chain);
  const checksNothing = chain.do === 'checkSources' && settings.vaultPaths.length > 0 && settings.vaultPaths.every(holdsSavedAnswers);
  const perDay = turnsPerDay(cadence);

  const pick = (block: ChainBlock) => {
    const slot = slotOfBlock(block);
    setChain((current) => ({ ...current, [slot]: block }));
    if (block === 'importService' && settings.services.length === 0) setSettings((current) => ({ ...current, services: servicesToStartOn(services) }));
    if (block === 'checkMap' && round === null && !cadenceChosen) setSettings((current) => ({ ...current, ...NIGHTLY }));
    setView(insetFor(slot));
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setFailed(false);
    let saved = false;
    try {
      saved = await onSave(chainRecord({ chain, settings, round, name, now: new Date() })!);
    } catch {
      saved = false;
    }
    setSaving(false);
    if (saved) {
      kept();
      onClose();
    }
    else setFailed(true);
  };

  const cancelOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event) || saving) return;
    event.preventDefault();
    close();
  };

  const blockName = (block: ChainBlock) => t(`builder.block.${blockWordsOf(block, chain.do)}.name`);
  const serviceNames = new Intl.ListFormat(locale, { type: 'conjunction' }).format(settings.services.map(serviceLabel));
  const summaries: Record<ChainSlot, string | null> = {
    when: cadenceLabel(cadence),
    do: doSummary(chain.do, settings, serviceNames, (path) => folderLabel(path).name, t, tRounds),
    then: t(`builder.block.${blockWordsOf(chain.then, chain.do)}.hint`),
  };
  // Saving a new source check starts its first run at once, unless another run holds the turn.
  const firstRun = round === null && record?.kind === 'consistency' ? tRounds(anyRunning ? 'sheet.readbackQueued' : 'sheet.readbackNow') : '';
  const startsOnPress = agentStarts === 'on-a-press' && chainNeedsAgent(chain);
  const cost = startsOnPress && chain.do !== 'checkSources' ? { text: t('builder.costOnPress'), alarming: false } : costLine(chain, perDay, settings, locale, t, tRounds);

  return (
    <section aria-labelledby={titleId} data-testid="automation-builder" data-chain-valid={problem === null} onKeyDown={cancelOnEscape}
      className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-4">
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)] break-keep">
          {round ? t('builder.editTitle', { name: round.name }) : t('builder.newTitle')}
        </h2>
        {running ? <p role="status" data-testid="automation-builder-running" className="text-body leading-body text-[color:var(--color-indigo-text-soft)]">{t('builder.running')}</p> : null}
        {lastFailed && !running ? (
          <p data-testid="automation-builder-last-failed" className={cn('text-body leading-body', WARNING_INK)}>
            {t('builder.lastFailed')}{' '}
            <button type="button" onClick={() => closeKeepingUnsavedText(onShowHistory)} className={cn(controlClass({ shape: 'link', tone: 'accent' }), 'inline-flex')}>{t('historyTitle')}</button>
          </p>
        ) : null}
        <Input label={t('sheetName')} className="w-full max-w-md" value={settings.name ?? derivedName} disabled={saving}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setSettings((current) => ({ ...current, name: event.target.value }))}
          data-testid="automation-name" />
      </header>

      <div className="grid min-w-0 gap-6 grid-cols-[minmax(0,1fr)_18rem] items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <AutomationChain ref={doRef} chain={chain} name={name} problem={problem} selected={view.slot} running={running}
            summaries={summaries} onSelect={(slot) => setView(insetFor(slot))} />

          {problem?.kind === 'noService' && usable.kind === 'reading' ? null : problem ? (
            <p role="alert" data-testid="automation-problem" data-problem={problem.kind} className={cn('text-body leading-body break-keep', WARNING_INK)}>
              {problem.kind === 'follow'
                ? t('builder.invalid.follow', { then: blockName(problem.then), step: blockName(problem.step) })
                : problem.kind === 'noService' ? usable.kind !== 'reading' && t(NO_SERVICE_PICKED[usable.kind]) : t('recheck.sheet.noGit')}
            </p>
          ) : previewKey ? (
            <div className={styles.preview} data-testid="automation-preview" data-preview={previewKey}>
              <h3 className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('builder.preview.title')}</h3>
              <p key={previewKey} role="status" className="motion-swap-in mt-1.5 max-w-prose text-body-lg leading-body-lg text-[color:var(--color-text-primary)] break-keep">
                {t(`builder.preview.${checksNothing ? 'checkSourcesNothing' : previewKey}`, {
                  cadence: cadenceLabel(cadence),
                  starts: startsOnPress ? 'press' : 'clock',
                  service: serviceNames,
                  limit: chain.do === 'recheckConcepts' ? recheckLimitOf(settings) ?? DEFAULT_RECHECK_LIMIT : settings.serviceLimit ?? DEFAULT_SERVICE_ROUND_LIMIT,
                })}
                {checksNothing ? null : firstRun}
              </p>
              <p data-testid="automation-cost" data-cost-tone={cost.alarming ? 'alarming' : 'quiet'}
                className={cn('mt-2 text-label leading-label', cost.alarming ? WARNING_INK : 'text-[color:var(--color-text-tertiary)]')}>{cost.text}</p>
              {startsOnPress ? <p data-testid="automation-starts-on-press" className="mt-2 text-body leading-body text-[color:var(--color-text-secondary)]">{t('builder.startsOnPress')}</p> : null}
              {kindChanges ? <p data-testid="automation-kind-changes" className={cn('mt-2 text-body leading-body', WARNING_INK)}>{t('builder.kindChanges')}</p> : null}
              {widened ? <p data-testid="automation-widens" className={cn('mt-2 text-body leading-body', WARNING_INK)}>{t('editWidens')}</p> : null}
            </div>
          ) : null}

          {chainNeedsAgent(chain) && (agent === 'none' || agent === 'unknown') ? (
            <div data-testid="automation-no-agent" data-agent={agent} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className={cn('text-body leading-body break-keep', WARNING_INK)}>{t(agent === 'none' ? 'builder.noAgent' : 'builder.agentUnknown')}</p>
              <Link {...DESTINATION_ADDRESS.agents} className={controlClass({ shape: 'link', size: 'lg', tone: 'accent' })}>{t('openAgents')}</Link>
            </div>
          ) : null}
        </div>

        <AutomationBlockInset view={view} block={chain[view.slot]} step={chain.do} settings={settings} usable={usable} folders={folders}
          onPick={pick} onChangeBlock={() => setView({ slot: view.slot, mode: 'palette' })}
          onSettings={(change) => {
            if (view.slot === 'when') setCadenceChosen(true);
            setSettings((current) => ({ ...current, ...change }));
          }} />
      </div>

      {failed ? <p role="alert" data-testid="automation-save-failed" className="text-body leading-body text-[color:var(--color-danger-text)]">{t('saveFailed')}</p> : null}

      <footer className="flex justify-end gap-2 border-t border-[color:var(--color-divider)] pt-4">
        <Button variant="ghost" onClick={close} disabled={saving} data-testid="automation-cancel">{t('cancel')}</Button>
        <Button onClick={() => void save()} busy={saving} busyLabel={t(round ? 'savingChanges' : 'saving')} disabled={!canSave} data-testid="automation-save">
          {!round ? t('allowAndSchedule') : asksToAllow ? t('allowAndSave') : t('saveChanges')}
        </Button>
      </footer>
    </section>
  );
}

function servicesToStartOn(services: ServiceList) {
  const usable = usableServices(services);
  return firstServiceDraft(usable.kind === 'usable' ? usable.services : []);
}

type AutomationsTranslator = ReturnType<typeof useTranslations<'automations'>>;
type RoundsTranslator = ReturnType<typeof useTranslations<'library.rounds'>>;

function derivedNameOf(step: DoBlock, settings: AutomationSettings, existing: readonly string[], t: AutomationsTranslator): string {
  switch (step) {
    case 'recheckConcepts':
      return t('recheck.defaultName');
    case 'importService':
      return unusedRoundName(settings.services[0] ? t('builder.importName', { service: capitalize(settings.services[0].connectorName) }) : t('builder.block.importService.name'), existing);
    case 'checkSources':
      return unusedRoundName(t('builder.block.checkSources.name'), existing);
    case 'reviewOntology':
      return t('ontology.defaultName');
    case 'checkMap':
      return t('mapCheck.defaultName');
  }
}

function doSummary(step: DoBlock, settings: AutomationSettings, serviceNames: string, folderName: (path: string) => string, t: AutomationsTranslator, tRounds: RoundsTranslator): string | null {
  switch (step) {
    case 'checkSources': {
      const folders = settings.vaultPaths.map(folderName);
      if (settings.ownDocumentsOnly) folders.push(tRounds('sheet.placeOwn'));
      return folders.length > 0 ? folders.join(', ') : t('allowHere.wholeFolder');
    }
    case 'importService':
      return serviceNames || null;
    case 'recheckConcepts':
      return `${t('recheck.sheet.limit')} · ${recheckLimitOf(settings) ?? '–'}`;
    case 'reviewOntology':
      return settings.focus.trim() ? `${t('scopeLabel')} · ${settings.focus.trim()}` : null;
    case 'checkMap':
      return t('allowHere.wholeFolder');
  }
}

/** What a run costs in agent runs, in the sentences the forms used. */
function costLine(chain: Chain, perDay: number, settings: AutomationSettings, locale: string, t: AutomationsTranslator, tRounds: RoundsTranslator) {
  if (chain.do === 'recheckConcepts') {
    return {
      text: t('recheck.sheet.cost', { limit: recheckLimitOf(settings) ?? DEFAULT_RECHECK_LIMIT, size: formatRecheckSize(RECHECK_MAX_SENT_BYTES, locale), count: perDay }),
      alarming: perDay >= COST_ALARM_TURNS_PER_DAY,
    };
  }
  if (chain.do === 'checkMap') return { text: tRounds('sheet.costNone'), alarming: false };
  if (chain.do === 'checkSources') return { text: tRounds(chain.then === 'writeDraft' ? 'sheet.costOnStale' : 'sheet.costNone'), alarming: false };
  return { text: tRounds('sheet.costPerPass', { count: perDay }), alarming: perDay >= COST_ALARM_TURNS_PER_DAY };
}
