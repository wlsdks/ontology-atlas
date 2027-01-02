import { AGENTS_AFTER_QUIT } from '@/shared/lib/preferences/agents-after-quit-preference';
import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import { FEATURES } from '@/features/listed';
import { MAP_SPEEDS } from '@/shared/lib/preferences/map-navigation-speed-preferences';
import { CURSOR_SHAPES, LINE_SPACINGS, SCROLLBACK_LINES, TERMINAL_FONTS, TERMINAL_THEMES } from '@/shared/lib/preferences/terminal-preferences';
import { CHAT_SEND_KEYS } from '@/shared/lib/preferences/agent-default-preferences';
import { RAIL_NAME_CHOICES } from '@/shared/lib/preferences/rail-names';
import { TEXT_SIZES } from '@/shared/lib/preferences/text-size';
import { choiceName, switchName, tableName } from '@/shared/lib/settings/value-names';

import { MORU_ON_SCREEN_CHOICES } from '../moru-on-screen';
import { SETTINGS_CATALOG, settingsEntryOf } from './index';

type Catalog = { [key: string]: string | Catalog };

function hasKey(catalog: Catalog, key: string): boolean {
  let node: string | Catalog | undefined = catalog;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  return typeof node === 'string';
}

/** Each value a named entry can hold, beyond its default. */
const VALUES: Record<string, readonly unknown[]> = {
  'launch-folder': ['several', 'last', 'ask'],
  'view-mode': [true, false],
  'type-size': TEXT_SIZES,
  'rail-names': RAIL_NAME_CHOICES,
  'agents-after-quit': AGENTS_AFTER_QUIT,
  'moru-on-screen': MORU_ON_SCREEN_CHOICES,
  'moru-rest-moves': [true, false],
  'map-view': ['flat', 'hex', 'neural'],
  'hex-relief': [true, false],
  'pan-speed': MAP_SPEEDS,
  'zoom-speed': MAP_SPEEDS,
  'index-default': [true, false],
  'walked-path': [true, false],
  'workshop-read-steps': [true, false],
  'workshop-read-words': [true, false],
  'workshop-read-sessions': [true, false],
  'workshop-read-names': [true, false],
  'workshop-read-pulse': [true, false],
  'workshop-read-load': [true, false],
  'new-task-starting-point': ['develop'],
  'new-task-prefix': ['fix/'],
  'new-task-place': ['/Users/me/trees'],
  'new-task-ticket': [true, false],
  'new-task-report': [true, false],
  'terminal-theme': TERMINAL_THEMES,
  'terminal-font': TERMINAL_FONTS,
  'terminal-text-size': [9, 28],
  'terminal-copy-on-select': [true, false],
  'terminal-line-spacing': LINE_SPACINGS,
  'terminal-cursor': CURSOR_SHAPES,
  'terminal-cursor-blinks': [true, false],
  'terminal-scrollback': SCROLLBACK_LINES,
  'chat-text-size': TEXT_SIZES,
  'chat-send-key': CHAT_SEND_KEYS,
  'ask-before-every-write': [true, false],
  'wiki-write-mode': ['auto', 'ask'],
  'work-in-progress': [true, false],
  notifications: [true, false],
  'vault-index': ['on', 'off'],
  'harness-check': [true, false],
  'harness-retention': ['d30', 'd120', 'd365', 'off'],
  'compile-brain': ['agent', 'local'],
  'frame-meter': [true, false],
  'update-auto': ['on', 'off'],
  'agentAttention.finishedAfter': [0, 1, 5, 15, 30],
  ...Object.fromEntries(FEATURES.flatMap(({ settings }) => settings?.rows.filter((row) => 'onOff' in row) ?? []).map(({ id }) => [id, [true, false]])),
};

describe('settings value names', () => {
  it('name every value of every named entry, its default among them, with a message in en and ko', () => {
    const named = SETTINGS_CATALOG.filter((entry) => entry.valueName);
    expect(named.map((entry) => entry.id).sort()).toEqual(Object.keys(VALUES).sort());
    for (const entry of named) {
      expect(entry.preference?.value, `${entry.id} exposes its value`).toBeDefined();
      for (const value of [entry.preference!.value!.fallback, ...VALUES[entry.id]!]) {
        const name = entry.valueName!(value);
        expect(name, `${entry.id} names ${String(value)}`).not.toBeNull();
        // What a person typed or picked is its own name.
        if ('text' in name!) continue;
        expect(hasKey(en as unknown as Catalog, name!.key), `en ${name!.key}`).toBe(true);
        expect(hasKey(ko as unknown as Catalog, name!.key), `ko ${name!.key}`).toBe(true);
      }
    }
  });

  it('names a speed by its multiple', () => {
    expect(settingsEntryOf('zoom-speed')!.valueName!(1.5)).toEqual({ key: 'nav.settingsMenu.mapSpeedOption', values: { speed: 1.5 } });
  });

  it('gives no name to a value of the wrong shape', () => {
    expect(choiceName('a')(1)).toBeNull();
    expect(switchName('on', 'off')('on')).toBeNull();
    expect(tableName({ on: 'yes' })('maybe')).toBeNull();
  });
});
