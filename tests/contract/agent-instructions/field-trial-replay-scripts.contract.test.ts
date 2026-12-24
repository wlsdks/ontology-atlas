import { execFileSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { vaultHandoffPrompt } from '@/features/acp-session/model/runtime-wiring/vault-handoff-prompt';
import { readSkillProcedure } from '../../helpers/read-skill-procedure';

/**
 * Replay scripts are shell and Node that nothing type-checks, so a broken quote surfaces late.
 * `acp-replay.sh` must read the app's handoff from the app source at run time; a pasted copy would
 * measure a prompt that no longer exists.
 */

const ROOT = process.cwd();
const SCRIPTS = join(ROOT, '.claude', 'skills', 'ontology-field-trial', 'scripts');
const SKILL = join(ROOT, '.claude', 'skills', 'ontology-field-trial', 'SKILL.md');

const SHELL_SCRIPTS = ['acp-replay.sh'];

const read = (name: string) => readFileSync(join(SCRIPTS, name), 'utf8');

describe('field trial replay scripts', () => {
  it.each([...SHELL_SCRIPTS, 'scan-findings.mjs'])('%s is executable', (name) => {
    expect(() => accessSync(join(SCRIPTS, name), constants.X_OK)).not.toThrow();
  });

  it.each(SHELL_SCRIPTS)('%s parses', (name) => {
    expect(() => execFileSync('bash', ['-n', join(SCRIPTS, name)], { stdio: 'pipe' })).not.toThrow();
  });

  /*
   * A planted vault, not this repository's: validating the dogfood vault against the whole checkout took ten
   * seconds alone and the script reads both the same way at any size. Each planted fact names the part of the
   * report it reaches: the notes read (a file without a kind is not one), the program's findings, the doubt sections.
   */
  it('scan-findings.mjs reports the notes, the program\'s findings and the doubt sections of a vault', () => {
    const repo = mkdtempSync(join(tmpdir(), 'field-trial-scan-'));
    try {
      const vault = join(repo, 'vault');
      mkdirSync(vault);
      writeFileSync(join(vault, 'orders.md'), '---\nkind: domain\ntitle: Orders\n---\n# Orders\n');
      writeFileSync(
        join(vault, 'refunds.md'),
        '---\nkind: capability\ntitle: Refunds\ndomain: orders\ndepends_on: [nowhere]\n---\n# Refunds\n\n## Uncertainty\n\nUnsure.\n',
      );
      writeFileSync(join(vault, 'readme.md'), '# A note without a kind\n');
      const stdout = execFileSync(process.execPath, [join(SCRIPTS, 'scan-findings.mjs'), vault, repo], {
        encoding: 'utf8',
        maxBuffer: 8 * 1024 * 1024,
      });
      const report = JSON.parse(stdout);
      expect(report.nodes).toBe(2);
      expect(report.tally['dangling-graph-reference']).toBe(1);
      expect(report.examples['dangling-graph-reference']).toEqual(['refunds']);
      expect(report.uncertaintyByKind).toEqual({
        domain: { nodes: 1, withDoubtSection: 0 },
        capability: { nodes: 1, withDoubtSection: 1 },
      });
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('the skill section names every asset', () => {
    const skill = readSkillProcedure(SKILL);
    const section = skill.slice(skill.indexOf('## Headless ACP replay'));
    const assets = readdirSync(SCRIPTS).filter((name) => !name.startsWith('.'));
    expect(assets.length, 'scripts/ folder read empty').toBeGreaterThanOrEqual(1);
    const unnamed = assets.filter((name) => !section.includes(name));
    expect(unnamed, 'assets in scripts/ that the skill section never names').toEqual([]);
  });

  it('acp-replay.sh holds no copy of the handoff it is supposed to read', () => {
    // The handoff carries backticks, which a paste into the script would drop or escape, so both sides lose them.
    const plain = (text: string) => text.replace(/[`\\]/g, '');
    const sentences = plain(vaultHandoffPrompt(true, 'en')).split(/(?<=[.;:]) /).filter((sentence) => sentence.length > 40);
    expect(sentences.length, 'the handoff was read empty').toBeGreaterThan(5);
    const script = plain(read('acp-replay.sh'));
    expect(sentences.filter((sentence) => script.includes(sentence))).toEqual([]);
  });
});
