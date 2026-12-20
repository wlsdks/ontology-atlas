import { describe, expect, it } from 'vitest';

import en from '../../../messages/en.json';
import ja from '../../../messages/ja.json';
import ko from '../../../messages/ko.json';
import zh from '../../../messages/zh.json';

/**
 * The map's button opens a conversation, so it takes the word Harness › Setup already pairs with
 * that act; the rail's Agents tile names the list of agents at work. One name for two places sent
 * people to the wrong one, in Korean especially, where both read the same word. The map's segment, its
 * aria name and the panel header all read `vaultAgentPanel.title` (`TopologyCommandChrome`).
 */
const CATALOGS = { en, ko, ja, zh } as const;
const CHAT = { en: 'Chat', ko: '대화', ja: 'チャット', zh: '对话' } as const;

function railLabels(navRail: Record<string, unknown>): string[] {
  return Object.values(navRail).filter((value): value is string => typeof value === 'string');
}

describe('the map conversation is not named like a rail tile', () => {
  it.each(Object.keys(CATALOGS) as (keyof typeof CATALOGS)[])('in %s', (locale) => {
    const catalog = CATALOGS[locale] as unknown as { navRail: Record<string, unknown>; vaultAgentPanel: { title: string } };
    const title = catalog.vaultAgentPanel.title;
    expect(title).toBe(CHAT[locale]);
    expect(railLabels(catalog.navRail).length, `${locale} navRail read nothing`).toBeGreaterThan(5);
    expect(railLabels(catalog.navRail)).not.toContain(title);
  });
});
