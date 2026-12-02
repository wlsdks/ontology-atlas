import { useCallback, useEffect } from 'react';
import { useLocale } from 'use-intl';

import { useLocalVault } from '@/entities/vault-session';
import { queueAgentChatIntent, requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';

import { buildFromCodePrompt } from '../model/build-from-code-prompt';
import type { ProjectVaultLocation } from '../model/project-vault-location';
import { useBuildFromCode } from '../model/use-build-from-code';
import { BuildFromCodeConfirmDialog } from './BuildFromCodeConfirmDialog';

/**
 * A code folder picked from any open door gets its map in `<project>/atlas`: the same confirm as
 * Build from code shows the path first, then the agent is asked to build the first map.
 */
export function PickedCodeProjectDialog() {
  const vault = useLocalVault('pickedCodeProject');
  const { pickedCodeProject, dismissPickedCodeProject, openRecent } = vault;
  const locale = useLocale();
  const build = useBuildFromCode({
    openRecord: openRecent,
    handoff: useCallback((location: ProjectVaultLocation) => {
      const prompt = buildFromCodePrompt(location.projectRoot, null, undefined, locale);
      // The map may not be mounted yet; its next mount reads the queued request.
      if (!requestAgentChat(null, prompt)) queueAgentChatIntent(null, prompt);
    }, [locale]),
  });
  const { offerProject } = build;

  useEffect(() => {
    if (!pickedCodeProject) return;
    dismissPickedCodeProject();
    void offerProject(pickedCodeProject);
  }, [pickedCodeProject, dismissPickedCodeProject, offerProject]);

  return <BuildFromCodeConfirmDialog build={build} />;
}
