import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useTaskAgentName } from '@/widgets/work-monitor';

import { textWithoutAgent } from '../../../model/work/start-press';
import type { AgentInstalls } from './agent/use-agent-install';
import { useStandWords } from './StandWords';
import type { WorktreeForm } from './use-worktree-form';

export interface StartNoteParts {
  isMaking: boolean;
  isOverTerminal: boolean;
  installs: AgentInstalls;
  uncommittedOf?: (folder: string) => number | null;
}

/** One line at most under the box: what blocks first, then what becomes of the text, then what stands on the branch that was chosen. */
export function useStartNote(form: WorktreeForm, { isMaking, isOverTerminal, installs, uncommittedOf }: StartNoteParts): ReactNode {
  const t = useTranslations('workStatus.startWork');
  const ofRules = useTranslations('ruleVersions');
  const ofAgents = useTranslations('workStatus.otherAgents');
  const standWords = useStandWords();
  const nameOfAgent = useTaskAgentName();
  const { box, press, chosen, isEmpty, place, projects, hasNoCommit, lacksAgent } = form;
  const program = nameOfAgent(box.agent);
  if (isMaking) return t('keepsMaking');
  if (projects && place === null) return null;
  if (hasNoCommit) return isOverTerminal ? t('noCommitAskAgent', { program }) : t('noCommitYet');
  const asked = form.taskAgents.agents.flatMap(({ id, name, isHere }) => {
    const install = isHere ? null : installs.of(id);
    return install ? [{ name, install }] : [];
  })[0];
  if (asked) return ofAgents(asked.install.is === 'cameToNothing' ? 'installCameToNothing' : 'installRuns', { agent: asked.name });
  if (lacksAgent) return t('agentMissing', { program });
  if (form.lacksAccount) return t('start.chooseAccountFirst');
  if (press.does === 'openTask') return isEmpty ? null : t('openItNote');
  if (press.does === 'showOutside') return isEmpty ? null : t('showItNote');
  if (form.lostRules && box.rules?.kind !== 'folder') return ofRules('pickFolder');
  if (chosen?.stand.is === 'worktree' && form.uncommitted) return standWords(chosen, form.uncommitted);
  if (!box.opensTerminalOnly && box.agent === 'opencode') return ofAgents('openCodeAsksNothing');
  const unread = isEmpty ? null : textWithoutAgent(chosen === null && box.branch === null, box.opensTerminalOnly);
  if (unread !== null) return t(unread === 'names' ? 'terminalNames' : 'terminalTitles');
  if ((chosen?.apart?.behind ?? 0) > 0) return t('behindNote');
  const leftHere = chosen === null && press.does === 'create' && place !== null ? (uncommittedOf?.(place) ?? 0) : 0;
  if (leftHere > 0) return t('leavesUncommitted', { count: leftHere });
  return form.isWordless && form.canPress ? t('opensEmpty', { program }) : null;
}
