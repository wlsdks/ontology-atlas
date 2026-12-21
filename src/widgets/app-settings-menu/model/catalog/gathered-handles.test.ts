import { afterEach, describe, expect, it, vi } from 'vitest';

import { updateAutoCheckPreference } from '@/features/app-update';
import {
  writeConversationModelDefault,
  writeConversationRuntimeDefault,
  writeAutomationsRuntimeDefault,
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

import { settingsEntryOf } from './index';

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
  { id: 'workshop-read-pulse', move: () => writeFilePulseRead(false) },
  { id: 'workshop-read-load', move: () => writeLoadRead(false) },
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
  { id: 'agent-default-automations', move: () => writeAutomationsRuntimeDefault('claude') },
];

function handleOf(id: string) {
  const preference = settingsEntryOf(id)?.preference;
  if (!preference) throw new Error(`${id} has no preference handle`);
  return preference;
}

describe('handles on the gathered settings', () => {
  afterEach(() => window.localStorage.clear());

  it.each(MOVED)('$id reads unchanged with nothing stored', ({ id }) => {
    expect(handleOf(id).isChanged()).toBe(false);
  });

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

  it('resets the conversation model alone, leaving the chosen tool', () => {
    writeConversationRuntimeDefault('codex');
    writeConversationModelDefault('gpt-probe');
    handleOf('agent-default-model').reset();
    expect(handleOf('agent-default-model').isChanged()).toBe(false);
    expect(handleOf('agent-default-conversation').isChanged()).toBe(true);
  });
});
