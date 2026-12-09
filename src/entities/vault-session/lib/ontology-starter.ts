/** The ontology starter: 5 .md files, the agent guide and the agent skills scaffolded into an empty folder, read from `templates/starter-vault/`. */

import readmeEn from "../../../../templates/starter-vault/en/README.md?raw";
import projectEn from "../../../../templates/starter-vault/en/project.md?raw";
import exampleDomainEn from "../../../../templates/starter-vault/en/domains/example-domain.md?raw";
import exampleCapabilityEn from "../../../../templates/starter-vault/en/capabilities/example-capability.md?raw";
import exampleElementEn from "../../../../templates/starter-vault/en/elements/example-element.md?raw";
import agentGuideEn from "../../../../templates/starter-vault/en/AGENTS.md?raw";
import claudeBridgeEn from "../../../../templates/starter-vault/en/CLAUDE.md?raw";
import reviewSkillEn from "../../../../templates/starter-vault/en/.claude/skills/atlas-review/SKILL.md?raw";
import growSkillEn from "../../../../templates/starter-vault/en/.claude/skills/atlas-grow/SKILL.md?raw";
import absorbSkillEn from "../../../../templates/starter-vault/en/.claude/skills/atlas-absorb/SKILL.md?raw";
import readmeKo from "../../../../templates/starter-vault/ko/README.md?raw";
import projectKo from "../../../../templates/starter-vault/ko/project.md?raw";
import exampleDomainKo from "../../../../templates/starter-vault/ko/domains/example-domain.md?raw";
import exampleCapabilityKo from "../../../../templates/starter-vault/ko/capabilities/example-capability.md?raw";
import exampleElementKo from "../../../../templates/starter-vault/ko/elements/example-element.md?raw";
import agentGuideKo from "../../../../templates/starter-vault/ko/AGENTS.md?raw";
import claudeBridgeKo from "../../../../templates/starter-vault/ko/CLAUDE.md?raw";
import reviewSkillKo from "../../../../templates/starter-vault/ko/.claude/skills/atlas-review/SKILL.md?raw";
import growSkillKo from "../../../../templates/starter-vault/ko/.claude/skills/atlas-grow/SKILL.md?raw";
import absorbSkillKo from "../../../../templates/starter-vault/ko/.claude/skills/atlas-absorb/SKILL.md?raw";

interface StarterFile {
  relPath: string;
  content: string;
}

export type StarterUidFactory = () => string;

type StarterLocale = "en" | "ko";

/*
 * One static import per file: Vite's glob skips dot folders in a production build, so the
 * `.claude/skills/` files would be silently missing from the app.
 */
const TEMPLATE_SOURCES: Record<StarterLocale, Readonly<Record<string, string>>> = {
  en: {
    "README.md": readmeEn,
    "project.md": projectEn,
    "domains/example-domain.md": exampleDomainEn,
    "capabilities/example-capability.md": exampleCapabilityEn,
    "elements/example-element.md": exampleElementEn,
    "AGENTS.md": agentGuideEn,
    "CLAUDE.md": claudeBridgeEn,
    ".claude/skills/atlas-review/SKILL.md": reviewSkillEn,
    ".claude/skills/atlas-grow/SKILL.md": growSkillEn,
    ".claude/skills/atlas-absorb/SKILL.md": absorbSkillEn,
  },
  ko: {
    "README.md": readmeKo,
    "project.md": projectKo,
    "domains/example-domain.md": exampleDomainKo,
    "capabilities/example-capability.md": exampleCapabilityKo,
    "elements/example-element.md": exampleElementKo,
    "AGENTS.md": agentGuideKo,
    "CLAUDE.md": claudeBridgeKo,
    ".claude/skills/atlas-review/SKILL.md": reviewSkillKo,
    ".claude/skills/atlas-grow/SKILL.md": growSkillKo,
    ".claude/skills/atlas-absorb/SKILL.md": absorbSkillKo,
  },
};

function starterLocale(locale: string): StarterLocale {
  return locale === "ko" ? "ko" : "en";
}

function templateFile(locale: StarterLocale, relPath: string): StarterFile {
  const content = TEMPLATE_SOURCES[locale][relPath];
  if (content === undefined) throw new Error(`missing starter template: ${locale}/${relPath}`);
  return { relPath, content };
}

const NODE_UID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function freshStarterUid(uidFactory: StarterUidFactory): string {
  const uid = uidFactory();
  if (!NODE_UID_PATTERN.test(uid)) {
    throw new Error(`starter uid must be a lowercase UUIDv4: ${uid}`);
  }
  return uid;
}

/** The starter's concept documents, each written with a fresh uid. */
export const STARTER_CONCEPT_PATHS = [
  "README.md",
  "project.md",
  "domains/example-domain.md",
  "capabilities/example-capability.md",
  "elements/example-element.md",
] as const;

const STARTER_FILES: Record<StarterLocale, ReadonlyArray<StarterFile>> = {
  en: STARTER_CONCEPT_PATHS.map((relPath) => templateFile("en", relPath)),
  ko: STARTER_CONCEPT_PATHS.map((relPath) => templateFile("ko", relPath)),
};

export function starterFilesForLocale(locale: string): ReadonlyArray<StarterFile> {
  return STARTER_FILES[starterLocale(locale)];
}

/** Static starters carry no identity: every actual scaffold mints a distinct UUIDv4 per `kind` document; tests inject a factory. */
export function materializeStarterFiles(
  locale: string,
  uidFactory: StarterUidFactory = () => globalThis.crypto.randomUUID(),
): ReadonlyArray<StarterFile> {
  return starterFilesForLocale(locale).map((file) => {
    if (!/^kind:\s*\S+/m.test(file.content)) return file;
    if (/^uid:\s*/m.test(file.content)) {
      throw new Error(`starter template must not contain a fixed uid: ${file.relPath}`);
    }
    const uid = freshStarterUid(uidFactory);
    return {
      ...file,
      content: file.content.replace(/^---\n/, `---\nuid: ${uid}\n`),
    };
  });
}

/**
 * Agent guide placed in the vault; codex and Claude Code read `AGENTS.md` from the working folder.
 * Not a concept node: it stays out of `starterFilesForLocale`, beside the config files.
 */
export const VAULT_AGENT_GUIDE_PATH = "AGENTS.md";

export function vaultAgentGuideForLocale(locale: string): StarterFile {
  return templateFile(starterLocale(locale), VAULT_AGENT_GUIDE_PATH);
}

/**
 * A one-line bridge file: Codex reads `AGENTS.md` directly, but Claude Code reaches it through `CLAUDE.md`'s `@AGENTS.md` import.
 * Without it the `claude-agents-bridge` check (`src/entities/agent-files/model/agent-files.ts`) silently reports "not applicable".
 */
export const VAULT_CLAUDE_BRIDGE_PATH = "CLAUDE.md";

export function vaultClaudeBridgeForLocale(locale: string): StarterFile {
  return templateFile(starterLocale(locale), VAULT_CLAUDE_BRIDGE_PATH);
}

/**
 * Procedural skills the vault carries; the agent launches from the vault, so `.claude/skills/` shows.
 * Not concept nodes: adding them to `starterFilesForLocale` would break the count contract.
 * `description` is cut to one line in `/`; gate: `tests/contract/vault-format/starter-templates.contract.test.ts`.
 */
export const VAULT_SKILL_NAMES = ["atlas-review", "atlas-grow", "atlas-absorb"] as const;

export function vaultSkillPath(name: string): string {
  return `.claude/skills/${name}/SKILL.md`;
}

export function vaultSkillFilesForLocale(locale: string): ReadonlyArray<StarterFile> {
  return VAULT_SKILL_NAMES.map((name) => templateFile(starterLocale(locale), vaultSkillPath(name)));
}
