import { describe, expect, it } from 'vitest';

import { harnessReportOf } from '@/entities/agent-files';

import { buildHarnessSetup } from '../model/harness-setup';
import { connectsThisMap, firstSentence, ownFileGroups, purposeOf } from './own-files';

const ATLAS_JSON = '{"mcpServers":{"ontology-atlas":{}}}';
const ATLAS_TOML = '[mcp_servers.ontology-atlas]\n[mcp_servers.ontology-atlas.env]\n';

function read(files: Record<string, string>, descriptions: Record<string, string> = {}) {
  const report = harnessReportOf({
    files: Object.entries(files).map(([path, text]) => ({ path, text, bytes: text.length, description: descriptions[path] })),
    hookGroups: [],
    checkScripts: [],
    declarations: [],
    gitHooks: [],
    workflows: [],
    checkPrograms: null,
    topLevelFolders: [],
    skipped: [],
  });
  const groups = ownFileGroups(buildHarnessSetup(report).sections[0]!.groups, report.contents);
  const lines = groups.flatMap((group) => group.files.map(({ item, name }) => [group.id, name, purposeOf(item, group.id, report)]));
  return { report, lines };
}

describe('the agent files of a folder with no code folder', () => {
  it('says what each file Atlas makes does, and puts both agents\' connections in one group', () => {
    const { report, lines } = read(
      {
        'AGENTS.md': '# Guide',
        'CLAUDE.md': '@AGENTS.md\n',
        '.claude/skills/atlas-review/SKILL.md': '# Review',
        '.mcp.json': ATLAS_JSON,
        '.codex/config.toml': ATLAS_TOML,
      },
      { '.claude/skills/atlas-review/SKILL.md': '볼트 점검. 지금 어긋난 곳을 찾는다.' },
    );
    expect(lines).toEqual([
      ['instructions', 'AGENTS.md', { says: 'readEverySession' }],
      ['instructions', 'CLAUDE.md', { says: 'sendsToAgentsMd' }],
      ['skills', 'atlas-review', { says: 'words', words: '볼트 점검' }],
      ['mcp', '.mcp.json', { says: 'connectsClaude' }],
      ['mcp', '.codex/config.toml', { says: 'connectsCodex' }],
    ]);
    expect(connectsThisMap(report)).toBe(true);
  });

  it('claims no connection to the map for settings that name other servers or none', () => {
    const { report, lines } = read({
      'CLAUDE.md': '# My own rules',
      '.mcp.json': '{"mcpServers":{"linear":{},"figma":{}}}',
      '.codex/config.toml': 'model = "x"\n',
    });
    expect(lines).toEqual([
      ['instructions', 'CLAUDE.md', { says: 'readEverySession' }],
      ['mcp', '.mcp.json', { says: 'words', words: 'linear, figma' }],
      ['configs', '.codex/config.toml', { says: 'group', group: 'configs' }],
    ]);
    expect(connectsThisMap(report)).toBe(false);
  });

  it('lists the files beside a skill once each, by their path in its folder', () => {
    const { lines } = read({ '.claude/skills/pay/SKILL.md': '# Pay', '.claude/skills/pay/scripts/run.sh': '#!/bin/sh' });
    expect(lines.map(([, name]) => name)).toEqual(['pay', 'scripts/run.sh']);
  });

  it.each([
    ['The next step. Propose one.', 'The next step'],
    ['Reads v2.1 files', 'Reads v2.1 files'],
    ['次の一歩。候補を出す。', '次の一歩'],
    ['One\n  line.', 'One line'],
  ])('takes the first sentence of %j', (text, sentence) => {
    expect(firstSentence(text)).toBe(sentence);
  });
});
