import { WIKI_DIR } from '@/shared/lib/library/wiki-page-schema';
import { ORGANIZATION_TEMPLATE_PATH } from '@/shared/lib/vault-folder/organization-template';
import type { VaultShape } from '@/shared/lib/vault-folder/vault-shape';

import { STARTER_CONCEPT_PATHS, VAULT_AGENT_GUIDE_PATH, VAULT_CLAUDE_BRIDGE_PATH, VAULT_SKILL_NAMES, vaultSkillPath } from './ontology-starter';

/** The agent connection a code folder gets when the app's bundled server is found (`writeAgentConfigFiles`). */
const STARTER_AGENT_CONFIG_PATHS = ['.mcp.json', '.mcp.json.example', '.codex/config.toml'] as const;

/** Every folder a code folder holds from the first minute, written into or not. */
const CODE_FOLDERS = ['domains', 'capabilities', 'elements', 'sources', 'wiki'] as const;

/**
 * What a starter writes for a shape, as vault-relative paths in the order it writes them: the one
 * list `writeVaultStarter` writes from and the creation previews draw. O(1).
 */
export interface StarterScaffold {
  /** Concept documents: they count as "N concept documents". */
  concepts: readonly string[];
  /** Agent guides, skills and the page shapes a writer is handed: not concepts. */
  guides: readonly string[];
  /** Folders made even when nothing is written into them. */
  folders: readonly string[];
  /** The agent connection files, written only when the bundled server is found. */
  agentConfig: readonly string[];
}

/**
 * An organization folder holds no code: no concept starter, agent guide, skills or connection,
 * even when it gains a wiki. Every shape gets `sources/`, so the folder says where files go.
 */
export function starterScaffold(shape: VaultShape): StarterScaffold {
  const codebase = shape.map || (shape.wiki && !shape.organization);
  return {
    concepts: shape.map ? [...STARTER_CONCEPT_PATHS] : [],
    guides: [
      // Claude Code does not read `AGENTS.md` directly; it goes through `CLAUDE.md`'s import.
      ...(codebase ? [VAULT_AGENT_GUIDE_PATH, VAULT_CLAUDE_BRIDGE_PATH] : []),
      ...(shape.map ? VAULT_SKILL_NAMES.map(vaultSkillPath) : []),
      ...(shape.wiki ? [`${WIKI_DIR}/_template.md`] : []),
      ...(shape.organization ? [ORGANIZATION_TEMPLATE_PATH] : []),
    ],
    folders: codebase ? [...CODE_FOLDERS] : ['sources'],
    agentConfig: codebase ? [...STARTER_AGENT_CONFIG_PATHS] : [],
  };
}

/** Every file the scaffold writes, the bundled server found. */
export function starterScaffoldFiles(scaffold: StarterScaffold): string[] {
  return [...scaffold.concepts, ...scaffold.guides, ...scaffold.agentConfig];
}
