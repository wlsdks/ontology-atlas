import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { projectSlugsOfDocs } from '@/features/project-source-binding';
import { agentOf } from '@/shared/lib/started-work/task-agents';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { useHarnessScopes } from '@/widgets/harness-scopes';

import { StageStrip } from '../StageStrip';

/** Why a conversation shows only in its terminal. The settings are named only where they were read and say so. */
export function HooksOffStrip({ task }: { task: StartedTask }) {
  const t = useTranslations('workStatus.conversation');
  const ofChat = useTranslations('agentTalk');
  const { handle } = useLocalVaultState('handle');
  const { docs } = useOpenFolderManifest();
  const slugs = useMemo(() => projectSlugsOfDocs(docs), [docs]);
  const { state } = useHarnessScopes(handle, slugs, 0);
  const read = state.status === 'ready' && state.scopes.repository === task.repository ? state.scopes.skipAsking : undefined;
  const settings = read?.folders.find(({ id, path }) => (task.account ? path === task.account.folder : id === 'claude-user'));
  const isOff = settings !== undefined && read!.hooksOff.some(({ folderId }) => folderId === settings.id);
  return <StageStrip testId="talk-off" text={agentOf(task.program)?.asksToTrustHooks ? ofChat('talk.away.untoldCodex') : t(isOff ? 'offByHooks' : 'off')} />;
}
