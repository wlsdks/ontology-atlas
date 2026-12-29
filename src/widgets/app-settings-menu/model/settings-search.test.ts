import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { FEATURES } from '@/features/listed';
import { SETTINGS_CATALOG } from './catalog';
import {
  changedSettingIds,
  definedSettingPreference,
  resetChangedSettings,
  settingPreference,
} from '@/shared/lib/settings/setting-preference';
import {
  SETTINGS_SEARCH_LIMIT,
  listSettings,
  searchSettings,
  type SettingsSearchItem,
} from './settings-search';

function item(partial: Partial<SettingsSearchItem> & Pick<SettingsSearchItem, 'id' | 'label'>): SettingsSearchItem {
  return {
    section: 'screen',
    keywords: '',
    sectionLabel: 'Screen · language',
    scopeLabel: 'This computer',
    ...partial,
  };
}

const catalog: SettingsSearchItem[] = [
  item({ id: 'language', label: 'Language', keywords: 'locale, korean' }),
  item({ id: 'text-size', label: 'Text size', keywords: 'zoom, font, bigger' }),
  item({ id: 'motion', label: 'Motion', keywords: 'animation, reduce' }),
  item({ id: 'door-models', label: 'Models · API keys', section: 'agents', sectionLabel: 'Agents', keywords: 'key, provider', opensLabel: 'Agents' }),
  item({ id: 'version', label: 'Running build', section: 'about', sectionLabel: 'About', scopeLabel: 'App', keywords: 'version, release' }),
  item({ id: 'size-guides', label: 'Screen guides', keywords: 'size, hints' }),
];

const ids = (results: SettingsSearchItem[]) => results.map((result) => result.id);

describe('searchSettings', () => {
  it('returns nothing for an empty or blank query', () => {
    expect(searchSettings(catalog, '')).toEqual([]);
    expect(searchSettings(catalog, '   ')).toEqual([]);
  });

  it('ranks a label prefix, then the label anywhere, then keywords, then the pane name', () => {
    const extended = [
      ...catalog,
      item({ id: 'agent-section', label: 'Wiki write mode', section: 'agents', sectionLabel: 'Agents' }),
    ];
    expect(ids(searchSettings(extended, 'size'))).toEqual(['text-size', 'size-guides']);
    expect(ids(searchSettings(extended, 'key'))).toEqual(['door-models']);
    expect(ids(searchSettings(extended, 'agen'))).toEqual(['door-models', 'agent-section']);
    expect(ids(searchSettings(catalog, 'API'))).toEqual(['door-models']);
    expect(ids(searchSettings(catalog, 's'))[0]).toBe('size-guides');
  });

  it('ranks a word start in the label above the label anywhere', () => {
    const korean = [
      item({ id: 'wiki', label: '에이전트가 위키 문서를 쓸 때', section: 'agents' }),
      item({ id: 'door-models', label: '모델 · API 키', section: 'agents' }),
    ];
    expect(ids(searchSettings(korean, '키'))).toEqual(['door-models', 'wiki']);
  });

  it('ranks a whole word in the label or keywords above a label prefix', () => {
    const english = [
      item({ id: 'door-models', label: 'Models · API keys', keywords: 'api key keychain' }),
      item({ id: 'keyboard-shortcuts', label: 'Keyboard shortcuts', keywords: 'hotkeys, shortcuts' }),
    ];
    expect(ids(searchSettings(english, 'key'))).toEqual(['door-models', 'keyboard-shortcuts']);
  });

  it('keeps catalog order inside a tier', () => {
    const tied = [item({ id: 'b', label: 'Map b' }), item({ id: 'a', label: 'Map a' })];
    expect(ids(searchSettings(tied, 'map'))).toEqual(['b', 'a']);
  });

  it('ignores case and Unicode composition', () => {
    expect(ids(searchSettings(catalog, 'MOTION'))).toEqual(['motion']);
    const decomposed = '화면'.normalize('NFD');
    expect(ids(searchSettings([item({ id: 'k', label: '화면 안내' })], decomposed))).toEqual(['k']);
  });

  it('matches Korean initials and a syllable the keyboard has not finished', () => {
    const korean = [
      item({ id: 'models', label: '모델 · API 키', section: 'agents', sectionLabel: '에이전트' }),
      item({ id: 'text-size', label: '글자 크기', keywords: '확대, 글꼴' }),
    ];
    expect(ids(searchSettings(korean, '키'))).toEqual(['models']);
    expect(ids(searchSettings(korean, 'ㄱㅈ'))).toEqual(['text-size']);
    expect(ids(searchSettings(korean, '글ㅈ'))).toEqual(['text-size']);
    expect(ids(searchSettings(korean, '확'))).toEqual(['text-size']);
    expect(ids(searchSettings(korean, '에이'))).toEqual(['models']);
  });

  it('returns at most thirty results', () => {
    const many = Array.from({ length: 40 }, (_, index) => item({ id: `row-${index}`, label: `Row ${index}` }));
    expect(searchSettings(many, 'row')).toHaveLength(SETTINGS_SEARCH_LIMIT);
  });
});

describe('the catalog in the app\'s own words', () => {
  const itemsIn = (messages: object) => {
    const worded = (key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], messages) as string;
    return SETTINGS_CATALOG.map(({ id, section, labelKey, keywordsKey }) =>
      item({ id, section, label: worded(labelKey), keywords: keywordsKey ? worded(keywordsKey) : '', sectionLabel: worded(`nav.settingsMenu.section.${section}`) }),
    );
  };
  const items = itemsIn(en);

  it.each([
    ['모루', 'moru-on-screen'],
    ['마스코트', 'moru-on-screen'],
    ['단축키', 'keyboard-shortcuts'],
    ['소리', 'agentAttention.system'],
    ['pull', 'folder-git'],
    ['이메일', 'folder-git'],
    ['음', 'agentAttention.system'],
    ['계정', 'door-coding-tools'],
    ['위키', 'wiki-write-mode'],
  ])('puts the row a person means by "%s" first in Korean', (query, expected) => {
    expect(ids(searchSettings(itemsIn(ko), query))[0]).toBe(expected);
  });

  it.each(['expand', 'icon style', 'Folder start guide', 'Reduce motion', 'Open Work'])('finds nothing for the retired "%s"', (query) => {
    expect(searchSettings(items, query)).toEqual([]);
  });

  it('finds the walked path', () => {
    expect(ids(searchSettings(items, 'path you walked'))).toEqual(['walked-path']);
  });
});

describe('listSettings', () => {
  it('lists search matches when the changed filter is off', () => {
    expect(ids(listSettings(catalog, 'text', null))).toEqual(['text-size']);
    expect(listSettings(catalog, '', null)).toEqual([]);
  });

  it('lists every changed setting in catalog order when the filter is on and the query is empty', () => {
    const changed = new Set(['version', 'text-size']);
    expect(ids(listSettings(catalog, '', changed))).toEqual(['text-size', 'version']);
    expect(ids(listSettings(catalog, '  ', changed))).toEqual(['text-size', 'version']);
  });

  it('narrows the changed settings by the query, and lists nothing when none is changed', () => {
    const changed = new Set(['version', 'text-size']);
    expect(ids(listSettings(catalog, 'release', changed))).toEqual(['version']);
    expect(ids(listSettings(catalog, 'motion', changed))).toEqual([]);
    expect(listSettings(catalog, '', new Set())).toEqual([]);
  });
});

function storedPreference<V>(fallback: V, initial: V) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    fallback,
    read: () => value,
    write: (next: V) => {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (onChange: () => void) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}

describe('setting preference handles', () => {
  afterEach(() => window.localStorage.clear());

  it('a defined preference is changed only away from its fallback, and reset writes the fallback', () => {
    const stored = storedPreference<'a' | 'b'>('a', 'b');
    const handle = definedSettingPreference(stored);
    expect(handle.isChanged()).toBe(true);
    const onChange = vi.fn();
    const stop = handle.subscribe(onChange);
    handle.reset();
    expect(stored.read()).toBe('a');
    expect(handle.isChanged()).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a separate read, fallback and reset compare by value identity', () => {
    const stored = storedPreference(1, 1);
    const handle = settingPreference({
      read: stored.read,
      fallback: stored.fallback,
      reset: () => stored.write(stored.fallback),
      subscribe: stored.subscribe,
    });
    expect(handle.isChanged()).toBe(false);
    stored.write(1.5);
    expect(handle.isChanged()).toBe(true);
  });

  it('lists and resets only the changed entries, leaving entries without a handle alone', () => {
    const changed = storedPreference(false, true);
    const unchanged = storedPreference('x', 'x');
    const entries = [
      { id: 'changed', preference: definedSettingPreference(changed) },
      { id: 'unchanged', preference: definedSettingPreference(unchanged) },
      { id: 'no-handle' },
    ];
    expect(changedSettingIds(entries)).toEqual(['changed']);
    expect(resetChangedSettings(entries)).toEqual(['changed']);
    expect(changed.read()).toBe(false);
    expect(changedSettingIds(entries)).toEqual([]);
  });

  it('every handle in the catalog starts at its default and returns to it after a stored change', () => {
    const withHandles = SETTINGS_CATALOG.filter((entry) => entry.preference);
    expect(withHandles.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(['type-size', 'view-mode', 'pan-speed', 'walked-path', 'frame-meter']),
    );
    expect(changedSettingIds(SETTINGS_CATALOG)).toEqual([]);
    window.localStorage.setItem('atlas.appearance.text-size', 'larger');
    const switches = FEATURES.flatMap(({ settings }) => settings?.rows.flatMap((row) => ('onOff' in row ? [row] : [])) ?? []);
    for (const { onOff } of switches) onOff.write(!onOff.fallback);
    window.localStorage.setItem('ontology-atlas:walked-path:v1', 'off');
    const changed = changedSettingIds(SETTINGS_CATALOG);
    expect(changed).toEqual(expect.arrayContaining(['type-size', 'walked-path', ...switches.map(({ id }) => id)]));
    expect(changed).toHaveLength(switches.length + 2);
    resetChangedSettings(SETTINGS_CATALOG);
    expect(changedSettingIds(SETTINGS_CATALOG)).toEqual([]);
  });
});
