import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { DEFAULT_RECHECK_LIMIT, DEFAULT_SERVICE_ROUND_LIMIT, type RoundRecord, roundWidens, turnsPerDay } from '@/entities/library-round';
import { RECHECK_MAX_SENT_BYTES } from '@/features/library-rounds';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { controlClass } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { Link } from '@/shared/ui/routing/link';
import { Button } from '@/shared/ui';

import {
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
import { capitalize, unusedRoundName } from '../model/round-presentation';
import { AutomationBlockInset, type InsetView } from './AutomationBlockInset';
import { AutomationChain } from './AutomationChain';
import { useCadenceLabel } from './use-cadence-label';
import styles from './automation-builder.module.css';

/** From this many agent runs a day the cost line changes ink: every thirty minutes or faster. */
const COST_ALARM_TURNS_PER_DAY = 48;

export interface AutomationBuilderProps {
  lane: AutomationLane;
  /** The automation being edited; `null` builds a new one from the lane's default chain. */
  round: RoundRecord | null;
  allowedHere: boolean;
  agentReady: boolean;
  inRepository: boolean | null;
  connectors: readonly { id: string; name: string }[];
  folders: readonly string[];
  /** Names already taken, so a new source check or import is told apart from its sibling. */
  existingNames: readonly string[];
  running: boolean;
  lastFailed: boolean;
  onSave: (record: RoundRecord) => Promise<boolean>;
  onClose: () => void;
  onShowHistory: () => void;
}

const WARNING_INK = 'text-[color:var(--color-amber-source-a90)]';

/** The slot's settings when its block has any; a Then block has none, so its blocks show instead. */
const insetFor = (slot: ChainSlot): InsetView => ({ slot, mode: slot === 'then' ? 'palette' : 'settings' });

export function AutomationBuilder({
  lane, round, allowedHere, agentReady, inRepository, connectors, folders, existingNames, running, lastFailed, onSave, onClose, onShowHistory,
}: AutomationBuilderProps) {
  const t = useTranslations('automations');
  const tRounds = useTranslations('library.rounds');
  const locale = useLocale();
  const cadenceLabel = useCadenceLabel();
  const titleId = useId();
  const doRef = useRef<HTMLButtonElement>(null);
  const [chain, setChain] = useState<Chain>(() => (round ? chainOfRecord(round) : defaultChain(lane)));
  const [settings, setSettings] = useState<AutomationSettings>(() => settingsOfRecord(round, lane));
  const [view, setView] = useState<InsetView>(() => insetFor('do'));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    doRef.current?.focus({ preventScroll: true });
  }, []);

  const problem = chainProblem(chain, settings);
  const derivedName = derivedNameOf(chain.do, settings, existingNames, t, tRounds);
  const name = settings.name?.trim() || derivedName;
  const cadence = settingsCadence(settings);
  const record = chainRecord({ chain, settings, round, name, now: new Date() });
  // A different Do block is a different kind of run, which this Mac never allowed for this automation.
  const widened = round !== null && record !== null && (record.kind !== round.kind || roundWidens(round, record));
  const asksToAllow = round === null || !allowedHere || widened;
  const noGit = chain.do === 'recheckConcepts' && inRepository === false;
  const canSave = record !== null && settingsTimeValid(settings) && !noGit && !saving;
  const previewKey = chainPreviewKey(chain);
  const perDay = turnsPerDay(cadence);

  const pick = (block: ChainBlock) => {
    const slot = slotOfBlock(block);
    setChain((current) => ({ ...current, [slot]: block }));
    if (block === 'importService' && settings.services.length === 0) setSettings((current) => ({ ...current, services: firstServiceDraft(connectors) }));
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
    if (saved) onClose();
    else setFailed(true);
  };

  const cancelOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event) || saving) return;
    event.preventDefault();
    onClose();
  };

  const blockName = (block: ChainBlock) => t(`builder.block.${block}.name`);
  const summaries: Record<ChainSlot, string | null> = {
    when: chain.when ? cadenceLabel(cadence) : null,
    do: doSummary(chain.do, settings, t, tRounds),
    then: chain.then ? t(`builder.block.${chain.then}.hint`) : null,
  };
  const service = settings.services[0];
  const serviceName = service ? [capitalize(service.connectorName), service.location.trim()].filter(Boolean).join(' · ') : '';
  const cost = costLine(chain, perDay, settings, locale, t, tRounds);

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
            <button type="button" onClick={onShowHistory} className={cn(controlClass({ shape: 'link', tone: 'accent' }), 'inline-flex')}>{t('historyTitle')}</button>
          </p>
        ) : null}
        <Input label={t('sheetName')} className="w-full max-w-md" value={settings.name ?? derivedName} disabled={saving}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setSettings((current) => ({ ...current, name: event.target.value }))}
          data-testid="automation-name" />
      </header>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <AutomationChain ref={doRef} chain={chain} name={name} problem={problem} selected={view.slot} running={running}
            summaries={summaries} onSelect={(slot) => setView(chain[slot] ? insetFor(slot) : { slot, mode: 'palette' })} />

          {problem ? (
            <p role="alert" data-testid="automation-problem" data-problem={problem.kind} className={cn('text-body leading-body break-keep', WARNING_INK)}>
              {problem.kind === 'follow'
                ? t('builder.invalid.follow', { then: blockName(problem.then), step: blockName(problem.step) })
                : problem.kind === 'missing'
                  ? t('builder.invalid.missing', { slot: t(`builder.slot.${problem.slot}`) })
                  : t('builder.invalid.noService')}
            </p>
          ) : previewKey ? (
            <div className={styles.preview} data-testid="automation-preview" data-preview={previewKey}>
              <h3 className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('builder.preview.title')}</h3>
              <p key={previewKey} role="status" className="motion-swap-in mt-1.5 max-w-prose text-body-lg leading-body-lg text-[color:var(--color-text-primary)] break-keep">
                {t(`builder.preview.${previewKey}`, {
                  cadence: cadenceLabel(cadence),
                  service: serviceName,
                  limit: chain.do === 'recheckConcepts' ? recheckLimitOf(settings) ?? DEFAULT_RECHECK_LIMIT : settings.serviceLimit ?? DEFAULT_SERVICE_ROUND_LIMIT,
                })}
              </p>
              <p data-testid="automation-cost" data-cost-tone={cost.alarming ? 'alarming' : 'quiet'}
                className={cn('mt-2 text-label leading-label', cost.alarming ? WARNING_INK : 'text-[color:var(--color-text-tertiary)]')}>{cost.text}</p>
              {widened ? <p data-testid="automation-widens" className={cn('mt-2 text-body leading-body', WARNING_INK)}>{t('editWidens')}</p> : null}
            </div>
          ) : null}

          {chainNeedsAgent(chain) && !agentReady ? (
            <div data-testid="automation-no-agent" className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className={cn('text-body leading-body break-keep', WARNING_INK)}>{t('builder.noAgent')}</p>
              <Link {...DESTINATION_ADDRESS.agents} className={cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent' }), 'atlas-touch-floor')}>{t('openAgents')}</Link>
            </div>
          ) : null}
        </div>

        <AutomationBlockInset view={view} block={chain[view.slot]} settings={settings} connectors={connectors} folders={folders}
          inRepository={inRepository} onPick={pick} onChangeBlock={() => setView({ slot: view.slot, mode: 'palette' })}
          onSettings={(change) => setSettings((current) => ({ ...current, ...change }))} />
      </div>

      {failed ? <p role="alert" data-testid="automation-save-failed" className="text-body leading-body text-[color:var(--color-danger-text)]">{t('saveFailed')}</p> : null}

      <footer className="flex justify-end gap-2 border-t border-[color:var(--color-divider)] pt-4">
        <Button variant="ghost" onClick={onClose} disabled={saving} data-testid="automation-cancel" className="atlas-touch-floor atlas-touch-floor-wide">{t('cancel')}</Button>
        <Button onClick={() => void save()} disabled={!canSave} data-testid="automation-save" className="atlas-touch-floor atlas-touch-floor-wide">
          {saving ? (round ? t('savingChanges') : t('saving')) : !round ? t('allowAndSchedule') : asksToAllow ? t('allowAndSave') : t('saveChanges')}
        </Button>
      </footer>
    </section>
  );
}

type AutomationsTranslator = ReturnType<typeof useTranslations<'automations'>>;
type RoundsTranslator = ReturnType<typeof useTranslations<'library.rounds'>>;

function derivedNameOf(step: DoBlock | null, settings: AutomationSettings, existing: readonly string[], t: AutomationsTranslator, tRounds: RoundsTranslator): string {
  switch (step) {
    case 'recheckConcepts':
      return t('recheck.defaultName');
    case 'importService':
      return unusedRoundName(settings.services[0] ? capitalize(settings.services[0].connectorName) : tRounds('name.consistency'), existing);
    case 'checkSources':
      return unusedRoundName(tRounds('name.consistency'), existing);
    default:
      return t('ontology.defaultName');
  }
}

function doSummary(step: DoBlock | null, settings: AutomationSettings, t: AutomationsTranslator, tRounds: RoundsTranslator): string | null {
  switch (step) {
    case 'checkSources': {
      const folders = settings.ownDocumentsOnly ? [...settings.vaultPaths, tRounds('sheet.placeOwn')] : settings.vaultPaths;
      return folders.length > 0 ? folders.join(', ') : t('allowHere.wholeFolder');
    }
    case 'importService': {
      const first = settings.services[0];
      return first ? [capitalize(first.connectorName), first.location.trim()].filter(Boolean).join(' · ') : null;
    }
    case 'recheckConcepts':
      return `${t('recheck.sheet.limit')} · ${recheckLimitOf(settings) ?? '–'}`;
    case 'reviewOntology':
      return settings.focus.trim() ? `${t('scopeLabel')} · ${settings.focus.trim()}` : null;
    default:
      return null;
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
  if (chain.do === 'checkSources') return { text: tRounds(chain.then === 'writeDraft' ? 'sheet.costOnStale' : 'sheet.costNone'), alarming: false };
  return { text: tRounds('sheet.costPerPass', { count: perDay }), alarming: perDay >= COST_ALARM_TURNS_PER_DAY };
}
