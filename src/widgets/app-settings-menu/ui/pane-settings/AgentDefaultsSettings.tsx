import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { isGuardedRuntime, offeredModels } from '@/features/acp-session';
import { detectAcpRuntimes, type AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import {
  AUTOMATIC,
  resetAgentDefaults,
  useAgentDefaults,
  writeAutomationsRuntimeDefault,
  writeConversationModelDefault,
  writeConversationRuntimeDefault,
} from '@/shared/lib/preferences/agent-default-preferences';
import { controlClass } from '@/shared/ui/control-class';
import { Select, type SelectOption } from '@/shared/ui/fields/select';

import { RESET_LINK_INK, SettingsGroup, SettingsRow } from '../settings-primitives';

type Readiness = 'ready' | 'signIn' | 'unchecked' | 'missing';

/** Only a guarded runtime ever opens an in-app conversation, so only those can be a default. */
function guardedRuntimes(detected: readonly AcpRuntimeStatus[] | null): AcpRuntimeStatus[] {
  return (detected ?? []).filter((runtime) => isGuardedRuntime(runtime.id, runtime.isolated));
}

function readinessOf(runtime: AcpRuntimeStatus): Readiness {
  if (runtime.state === 'ready') return runtime.verified ? 'ready' : 'unchecked';
  if (runtime.state === 'login-needed') return 'signIn';
  if (runtime.state === 'login-unknown' || runtime.state === 'cli-unknown') return 'unchecked';
  return 'missing';
}

const READINESS_KEY = {
  ready: 'stateReady',
  signIn: 'stateSignIn',
  unchecked: 'stateUnchecked',
  missing: 'stateMissing',
} as const;

/** The fast scan names what is on disk; only the login check can call a runtime ready. */
function useDetectedRuntimes(): { runtimes: AcpRuntimeStatus[]; checked: boolean } {
  const [detected, setDetected] = useState<{ runtimes: AcpRuntimeStatus[]; checked: boolean }>({
    runtimes: [],
    checked: false,
  });
  useEffect(() => {
    let cancelled = false;
    void detectAcpRuntimes()
      .then((fast) => {
        if (!cancelled) setDetected({ runtimes: guardedRuntimes(fast), checked: false });
        return detectAcpRuntimes({ probeLogin: true });
      })
      .then((full) => {
        if (!cancelled) setDetected({ runtimes: guardedRuntimes(full), checked: true });
      })
      .catch(() => {
        if (!cancelled) setDetected((previous) => ({ ...previous, checked: true }));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return detected;
}

function RuntimeSelect({
  value,
  runtimes,
  label,
  onChange,
  testId,
}: {
  value: string;
  runtimes: readonly AcpRuntimeStatus[];
  label: string;
  onChange: (value: string) => void;
  testId: string;
}) {
  const t = useTranslations('agentDefaults');
  const options: SelectOption[] = [
    { value: AUTOMATIC, label: t('automatic'), description: t('automaticOption') },
    ...runtimes.map((runtime) => ({
      value: runtime.id,
      label: runtime.label,
      description: t(READINESS_KEY[readinessOf(runtime)]),
    })),
  ];
  if (!options.some((option) => option.value === value)) {
    options.push({ value, label: value, description: t('stateAbsent') });
  }
  return (
    <Select
      size="md"
      value={value}
      onChange={onChange}
      options={options}
      ariaLabel={label}
      className="w-56 max-w-full"
      data-testid={testId}
    />
  );
}

/**
 * The caption of a runtime default: what a new start uses, or, once the login check has answered,
 * that the chosen runtime is not ready and which one runs meanwhile.
 */
function useRuntimeCaption(
  value: string,
  detected: { runtimes: readonly AcpRuntimeStatus[]; checked: boolean },
  copy: { automatic: string; chosen: 'conversationChosenCaption' | 'automationsChosenCaption' },
): { caption: string; tone: 'neutral' | 'warning' } {
  const t = useTranslations('agentDefaults');
  if (value === AUTOMATIC) return { caption: copy.automatic, tone: 'neutral' };
  const chosen = detected.runtimes.find((runtime) => runtime.id === value);
  const name = chosen?.label ?? value;
  if (!detected.checked || (chosen && readinessOf(chosen) === 'ready')) {
    return { caption: t(copy.chosen, { agent: name }), tone: 'neutral' };
  }
  const fallback = detected.runtimes.find((runtime) => runtime.id !== value && readinessOf(runtime) === 'ready');
  return fallback
    ? { caption: t('notReadyCaption', { fallback: fallback.label }), tone: 'warning' }
    : { caption: t('notReadyNoFallbackCaption'), tone: 'warning' };
}

function ModelRow({ runtimeId, runtimeName, model }: { runtimeId: string; runtimeName: string; model: string }) {
  const t = useTranslations('agentDefaults');
  const models = useMemo(() => (runtimeId === AUTOMATIC ? [] : offeredModels(runtimeId)), [runtimeId]);
  const options: SelectOption[] = [
    { value: AUTOMATIC, label: t('automatic'), description: t('modelAutomaticOption') },
    ...models.map((offered) => ({ value: offered.id, label: offered.name })),
  ];
  if (!options.some((option) => option.value === model)) options.push({ value: model, label: model });
  const chosenName = options.find((option) => option.value === model)?.label ?? model;
  const caption =
    runtimeId === AUTOMATIC
      ? t('modelNeedsAgentCaption')
      : models.length === 0 && model === AUTOMATIC
        ? t('modelUnknownCaption', { agent: runtimeName })
        : model === AUTOMATIC
          ? t('modelAutomaticCaption')
          : t('modelChosenCaption', { agent: runtimeName, model: chosenName });
  return (
    <SettingsRow
      settingId="agent-default-model"
      testId="app-settings-agent-default-model"
      label={t('conversationModelLabel')}
      caption={caption}
      control={
        <Select
          size="md"
          value={model}
          onChange={writeConversationModelDefault}
          options={options}
          ariaLabel={t('conversationModelLabel')}
          disabled={options.length < 2}
          className="w-56 max-w-full"
          data-testid="app-settings-agent-default-model-select"
        />
      }
    />
  );
}

export function AgentDefaultsSettings() {
  const t = useTranslations('agentDefaults');
  const defaults = useAgentDefaults();
  const detected = useDetectedRuntimes();
  const conversation = useRuntimeCaption(defaults.conversation.runtime, detected, {
    automatic: t('conversationAutomaticCaption'),
    chosen: 'conversationChosenCaption',
  });
  const automations = useRuntimeCaption(defaults.automations.runtime, detected, {
    automatic: t('automationsAutomaticCaption'),
    chosen: 'automationsChosenCaption',
  });
  const runtimeName =
    detected.runtimes.find((runtime) => runtime.id === defaults.conversation.runtime)?.label
    ?? defaults.conversation.runtime;
  const changed =
    defaults.conversation.runtime !== AUTOMATIC
    || defaults.conversation.model !== AUTOMATIC
    || defaults.automations.runtime !== AUTOMATIC;
  return (
    <SettingsGroup
      label={t('heading')}
      testId="app-settings-agent-defaults"
      trailing={
        changed ? (
          <button
            type="button"
            data-testid="app-settings-agent-defaults-reset"
            onClick={resetAgentDefaults}
            className={controlClass({ shape: 'link', size: 'md', tone: 'muted', className: RESET_LINK_INK })}
          >
            {t('reset')}
          </button>
        ) : null
      }
    >
      <SettingsRow
        settingId="agent-default-conversation"
        testId="app-settings-agent-default-conversation"
        label={t('conversationRuntimeLabel')}
        caption={conversation.caption}
        captionTone={conversation.tone}
        control={
          <RuntimeSelect
            value={defaults.conversation.runtime}
            runtimes={detected.runtimes}
            label={t('conversationRuntimeLabel')}
            onChange={writeConversationRuntimeDefault}
            testId="app-settings-agent-default-conversation-select"
          />
        }
      />
      <ModelRow runtimeId={defaults.conversation.runtime} runtimeName={runtimeName} model={defaults.conversation.model} />
      <SettingsRow
        settingId="agent-default-automations"
        testId="app-settings-agent-default-automations"
        label={t('automationsRuntimeLabel')}
        caption={automations.caption}
        captionTone={automations.tone}
        control={
          <RuntimeSelect
            value={defaults.automations.runtime}
            runtimes={detected.runtimes}
            label={t('automationsRuntimeLabel')}
            onChange={writeAutomationsRuntimeDefault}
            testId="app-settings-agent-default-automations-select"
          />
        }
      />
    </SettingsGroup>
  );
}
