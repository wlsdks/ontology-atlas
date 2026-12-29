import { useTranslations } from 'use-intl';

import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';
import { useClaudeVersions } from '@/shared/lib/agent-chat/claude-versions';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import { directAnswererValue, type DirectAnswerer } from '@/shared/ui/agent-dock/answerer-picker';
import { AnswererPicker, type AnswererEffort, type AnswererGroup } from '@/shared/ui/agent-dock/answerer-sheet';

import { answersOfRuntime, answersOfTalk, useModelsTold, type OfferedAnswer } from '../model/session-choices/answerer-groups';
import { useAnsweringAccount } from '../model/session-choices/use-answering-account';
import { markOfRuntime } from '../model/session-choices/agent-mark';
import type { TalkSessionChoices } from '../model/session-choices/talk-session-choices';
import { talkProgramOf } from '../model/talk/program-of-talk';
import { NO_MODEL_NAMED } from '../model/talk/models-of-talk';

type Pick =
  | { kind: 'model'; id: string }
  | { kind: 'agent'; runtimeId: string; model: string | null }
  | { kind: 'direct'; provider: ConnectionProvider };

/** The steps Atlas has words for; another one is shown as its program writes it. */
const WORDED = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
const NO_EFFORT = 'the-persons';

interface AnswererChoiceProps {
  testId: string;
  folder: string | null;
  runtimes: readonly { id: string; label: string }[];
  /** The agent talked with now; `null` where a model answers directly. */
  talk: {
    runtimeId: string;
    label: string;
    /** The conversation on the screen, by its id. */
    opened: string | null;
    choices: TalkSessionChoices;
    chooseModel: (id: string) => void;
    chooseEffort: (effort: string | null) => void;
  } | null;
  /** A turn runs. An agent takes another model at rest only. */
  isBusy: boolean;
  /** What becomes of a turn that runs when another agent is picked: it goes on out of sight, it ends, or the pick has to wait. */
  leaving: 'goes-on' | 'ends' | 'waits';
  direct: readonly DirectAnswerer[];
  /** The provider that answers now. */
  provider: ConnectionProvider | null;
  onPickAgent: (runtimeId: string, model: string | null) => void;
  onPickDirect: (provider: ConnectionProvider) => void;
  note: string;
}

const keyOf = (runtimeId: string, id: string | null) => `${runtimeId}:${id ?? ''}`;

/** Who answers: each agent with its models, the direct connections, and how long the chosen model thinks. */
export function AnswererChoice({ testId, folder, runtimes, talk, isBusy, leaving, direct, provider, onPickAgent, onPickDirect, note }: AnswererChoiceProps) {
  const t = useTranslations('agentTalk');
  const agents = runtimes.length > 0 || talk === null ? runtimes : [{ id: talk.runtimeId, label: talk.label }];
  const { ask, isKnown } = useModelsTold(folder, agents.map(({ id }) => id));
  const { name: account, ask: askAccount } = useAnsweringAccount();
  const versions = useClaudeVersions();
  const isClaude = (runtimeId: string) => talkProgramOf(runtimeId) === 'claude-code';
  /** Claude Code names its models without a version; the one last seen to answer says it. */
  const withVersion = (runtimeId: string, id: string | null, name: string) => (isClaude(runtimeId) && id !== null && versions[id] !== undefined ? `${name} ${versions[id]}` : name);
  const nameOf = (id: string, label: string) => {
    const program = talkProgramOf(id);
    return program === null ? label : nameOfProgram(program);
  };
  const stepName = (step: string) => {
    const known = WORDED.find((one) => one === step);
    return known ? t(`answerer.effort.${known}`) : step;
  };
  const rowsOf = (runtimeId: string, rows: readonly OfferedAnswer[], pick: (id: string | null) => Pick) =>
    rows.map(({ id, name, isDefault }) => ({
      key: keyOf(runtimeId, id),
      name: name === null ? t('answerer.unnamed') : withVersion(runtimeId, id, name),
      note: isDefault && name !== null ? t('answerer.default') : undefined,
      pick: pick(id),
    }));
  const answers = talk && answersOfTalk(talk.choices);

  const groups: AnswererGroup<Pick>[] = agents.map(({ id: runtimeId, label }) => {
    const isCurrent = runtimeId === talk?.runtimeId;
    const isHeld = isBusy && (isCurrent || leaving === 'waits');
    const note = isHeld ? t('answerer.afterTurn') : isCurrent ? null : t(isBusy && leaving === 'ends' ? 'answerer.anotherEnds' : 'answerer.another');
    return {
      key: runtimeId,
      name: nameOf(runtimeId, label),
      icon: markOfRuntime(runtimeId),
      note: [isClaude(runtimeId) ? account : null, note ?? (isClaude(runtimeId) ? t('answerer.newestOfEach') : null)].filter(Boolean).join(' · ') || undefined,
      isHeld,
      rows: isCurrent
        ? rowsOf(runtimeId, answers!.rows, (id) => ({ kind: 'model', id: id ?? NO_MODEL_NAMED }))
        : rowsOf(runtimeId, answersOfRuntime(runtimeId, folder), (model) => ({ kind: 'agent', runtimeId, model })),
    };
  });
  if (direct.length > 0) {
    groups.push({
      key: 'direct',
      name: t('answerer.direct'),
      icon: null,
      note: isBusy ? t('answerer.afterTurn') : t('answerer.directHint'),
      isHeld: isBusy,
      rows: direct.map((one) => ({ key: directAnswererValue(one.provider), name: one.label, note: one.kind, pick: { kind: 'direct', provider: one.provider } })),
    });
  }

  const connection = direct.find((one) => one.provider === provider);
  const agentName = talk ? nameOf(talk.runtimeId, talk.label) : connection?.label ?? t('answerer.direct');
  // A model picked before its program was asked has no name here yet.
  const model = answers && (answers.current ? answers.current.name && withVersion(talk.runtimeId, answers.current.id, answers.current.name) : talk.choices.currentModelId);
  const isUntold = talk !== null && !isKnown(talk.runtimeId);
  const { efforts, currentEffort } = talk?.choices ?? { efforts: [], currentEffort: null };
  const effort: AnswererEffort | null = talk && {
    label: t('answerer.effortOf', { model: model ?? agentName }),
    hint: efforts.length === 0 ? null : t('answerer.effortHint'),
    none: isUntold ? t('answerer.effortUntold', { agent: agentName }) : t('answerer.effortNone'),
    steps: efforts.length === 0 ? [] : [{ value: NO_EFFORT, label: t('answerer.default') }, ...efforts.map((step) => ({ value: step, label: stepName(step) }))],
    value: currentEffort ?? NO_EFFORT,
    isHeld: isBusy,
    onChoose: (step) => talk.chooseEffort(step === NO_EFFORT ? null : step),
  };

  return (
    <AnswererPicker<Pick>
      testId={testId}
      label={t('runtimePicker')}
      shown={{ agent: agentName, model: model ?? null, effort: currentEffort === null ? null : stepName(currentEffort) }}
      groups={groups}
      value={talk ? (answers?.current ? keyOf(talk.runtimeId, answers.current.id) : null) : provider && directAnswererValue(provider)}
      effort={effort}
      note={note}
      onOpen={() => {
        ask();
        if (folder !== null) askAccount({ folder, fix: null }, talk?.opened ?? null);
      }}
      onPick={(pick) => {
        if (pick.kind === 'model') {
          talk?.chooseModel(pick.id);
          return true;
        }
        if (pick.kind === 'agent') onPickAgent(pick.runtimeId, pick.model);
        else onPickDirect(pick.provider);
        return false;
      }}
    />
  );
}
