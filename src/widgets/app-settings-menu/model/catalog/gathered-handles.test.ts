import { afterEach, describe, expect, it, vi } from 'vitest';

import { updateAutoCheckPreference } from '@/features/app-update';
import {
  writeAgentActivityStatus,
  writeAgentNotificationsEnabled,
  writeMutedAgentNotificationKinds,
} from '@/shared/lib/preferences/agent-activity-preferences';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { writeWikiWriteMode } from '@/shared/lib/preferences/library-preferences';
import { vaultIndexPreference } from '@/shared/lib/preferences/vault-index-preference';
import { resetChangedSettings } from '@/shared/lib/settings/setting-preference';
import {
  writeConversationModelDefault,
  writeConversationRuntimeDefault,
} from '@/shared/lib/preferences/agent-default-preferences';
import { chooseCompileBrain } from '@/shared/lib/preferences/compile-brain-preference';
import { writeHexRelief, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import {
  writeFilePulseRead,
  writeLoadRead,
  writeSessionListRead,
  writeSessionNamesRead,
} from '@/shared/lib/preferences/work-status-preferences';
import { writeStepsRead } from '@/shared/lib/work-status/use-steps-read';
import { writeWordsRead } from '@/shared/lib/work-status/use-words-read';

import { SETTINGS_CATALOG, settingsEntryOf } from './index';

/** Each gathered setting, moved away from its default by the writer its own screen calls. */
const MOVED: ReadonlyArray<{ id: string; move: () => void }> = [
  { id: 'map-view', move: () => writeMapView('neural') },
  {
    id: 'hex-relief',
    move: () => {
      writeMapView('hex');
      writeHexRelief(true);
    },
  },
  { id: 'workshop-read-sessions', move: () => writeSessionListRead(false) },
  { id: 'workshop-read-names', move: () => writeSessionNamesRead(false) },
  { id: 'workshop-read-steps', move: () => writeStepsRead(false) },
  { id: 'workshop-read-words', move: () => writeWordsRead(false) },
  { id: 'workshop-read-pulse', move: () => writeFilePulseRead(false) },
  { id: 'workshop-read-load', move: () => writeLoadRead(false) },
  { id: 'ask-before-every-write', move: () => writeAskBeforeEveryWrite(true) },
  { id: 'wiki-write-mode', move: () => writeWikiWriteMode('ask') },
  { id: 'work-in-progress', move: () => writeAgentActivityStatus(false) },
  { id: 'notifications', move: () => writeAgentNotificationsEnabled(false) },
  { id: 'notification-kinds', move: () => writeMutedAgentNotificationKinds(new Set(['task-start'])) },
  { id: 'vault-index', move: () => vaultIndexPreference.write('off') },
  { id: 'compile-brain', move: () => chooseCompileBrain('local') },
  { id: 'update-auto', move: () => updateAutoCheckPreference.write('off') },
  { id: 'agent-default-conversation', move: () => writeConversationRuntimeDefault('codex') },
  {
    id: 'agent-default-model',
    move: () => {
      writeConversationRuntimeDefault('codex');
      writeConversationModelDefault('gpt-probe');
    },
  },
];

function handleOf(id: string) {
  const preference = settingsEntryOf(id)?.preference;
  if (!preference) throw new Error(`${id} has no preference handle`);
  return preference;
}

describe('handles on the gathered settings', () => {
  afterEach(() => window.localStorage.clear());

  it.each(MOVED)('$id is marked changed after its screen writes, told live, and reset puts the default back', ({ id, move }) => {
    const handle = handleOf(id);
    const heard = vi.fn();
    const stop = handle.subscribe(heard);
    try {
      move();
      expect(handle.isChanged()).toBe(true);
      expect(heard).toHaveBeenCalled();
      handle.reset();
      expect(handle.isChanged()).toBe(false);
    } finally {
      stop();
    }
  });

  it('reads Hex relief as unchanged while another view is current, so the changed list never opens onto a hidden row', () => {
    writeHexRelief(true);
    expect(handleOf('hex-relief').isChanged()).toBe(false);
    writeMapView('hex');
    expect(handleOf('hex-relief').isChanged()).toBe(true);
  });

  it('puts every change back at once but what would make an agent ask less', () => {
    writeAskBeforeEveryWrite(true);
    writeWikiWriteMode('ask');
    writeFilePulseRead(false);
    expect(resetChangedSettings(SETTINGS_CATALOG)).toEqual(['workshop-read-pulse']);
    expect(handleOf('ask-before-every-write').isChanged()).toBe(true);
    expect(handleOf('wiki-write-mode').isChanged()).toBe(true);
  });

  it('resets the conversation model alone, leaving the chosen tool', () => {
    writeConversationRuntimeDefault('codex');
    writeConversationModelDefault('gpt-probe');
    handleOf('agent-default-model').reset();
    expect(handleOf('agent-default-model').isChanged()).toBe(false);
    expect(handleOf('agent-default-conversation').isChanged()).toBe(true);
  });
});
