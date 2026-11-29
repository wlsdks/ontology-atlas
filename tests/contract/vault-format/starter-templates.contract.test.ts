import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { describe, expect, it } from "vitest";

import {
  VAULT_SKILL_NAMES,
  materializeStarterFiles,
  starterFilesForLocale,
  vaultAgentGuideForLocale,
  vaultClaudeBridgeForLocale,
  vaultSkillFilesForLocale,
  vaultSkillPath,
} from "@/entities/vault-session/lib/ontology-starter";
import { runHealthCheck } from "../../helpers/run-health-check";

const TEMPLATE_ROOT = join(process.cwd(), "templates", "starter-vault");

function shippedPaths(locale: "en" | "ko"): string[] {
  return [
    ...starterFilesForLocale(locale),
    vaultAgentGuideForLocale(locale),
    vaultClaudeBridgeForLocale(locale),
    ...vaultSkillFilesForLocale(locale),
  ]
    .map((file) => file.relPath)
    .sort();
}

/**
 * The app writes the starter from `templates/starter-vault/<locale>/`. A file added there and not
 * wired into `ontology-starter.ts` would never reach a vault, so the two sets must stay equal.
 */
describe("starter templates: every template file reaches a new vault", () => {
  for (const locale of ["en", "ko"] as const) {
    it(`${locale}: the starter writes exactly the files in the template folder`, () => {
      const onDisk = readdirSync(join(TEMPLATE_ROOT, locale), { recursive: true, encoding: "utf8" })
        .filter((entry) => statSync(join(TEMPLATE_ROOT, locale, entry)).isFile())
        .map((entry) => entry.split(sep).join("/"))
        .sort();
      expect(shippedPaths(locale)).toEqual(onDisk);
    });
  }

  it("both locales ship the same file set", () => {
    expect(shippedPaths("ko")).toEqual(shippedPaths("en"));
  });

  it("frontmatter is the same across locales, since the same graph must come out", () => {
    const en = starterFilesForLocale("en");
    const ko = starterFilesForLocale("ko");
    const frontmatterOf = (content: string) => content.split("---")[1] ?? "";

    for (const enFile of en) {
      const koFile = ko.find((f) => f.relPath === enFile.relPath);
      expect(koFile, `missing ko file for ${enFile.relPath}`).toBeDefined();
      // The canonical `title` is the single source of truth for search and matching
      // (AGENTS.md), so it must not vary by locale. `display_ko`/`display_en` carry the
      // on-screen names.
      expect(frontmatterOf(koFile!.content)).toBe(frontmatterOf(enFile.content));
    }
  });

  it("the body (prose) differs per locale, since a translation is really in it", () => {
    const en = starterFilesForLocale("en");
    const ko = starterFilesForLocale("ko");
    for (const enFile of en) {
      const koFile = ko.find((f) => f.relPath === enFile.relPath)!;
      expect(koFile.content).not.toBe(enFile.content);
    }
  });

  it("an unknown locale falls back to English", () => {
    expect(starterFilesForLocale("fr")).toBe(starterFilesForLocale("en"));
    expect(starterFilesForLocale("")).toBe(starterFilesForLocale("en"));
  });
});

/**
 * A freshly created vault must pass the product own maintenance planner, which is called instead of
 * reimplementing its rules.
 */
describe("starter templates: the product's own quality bar", () => {
  for (const locale of ["en", "ko"] as const) {
    it(`${locale}: a freshly created vault has no missing relation`, () => {
      const dir = mkdtempSync(join(tmpdir(), `starter-health-${locale}-`));
      try {
        for (const file of materializeStarterFiles(locale)) {
          const target = join(dir, file.relPath);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, file.content, "utf8");
        }
        const byId = new Map(runHealthCheck(dir).map((c) => [c.id, c]));

        // Not idling — did it actually read the vault?
        expect(byId.get("vault_present")?.count).toBe(5);
        expect(byId.get("compile_issues")?.status).toBe("pass");
        // This line is the point of the check.
        expect(byId.get("relation_recommendations")?.status, "the files we wrote leave something to fix").toBe(
          "pass",
        );
        expect(byId.get("components")?.status).toBe("pass");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

/**
 * Skill frontmatter rules.
 *
 * `name` must equal the folder name for Claude Code to invoke the skill.
 * `description` **is drawn on screen** — the composer's `/` menu truncates it to one
 * line (`AcpChatPanel`), so the opening must carry the meaning and it must not use an
 * em dash. The em-dash ban is the same discipline this repository already applies to
 * on-screen documents, but `em-dash-ratchet`'s reach is `docs/**` and it skips
 * dot-prefixed folders, leaving these files outside its field of view.
 */
describe("starter templates: vault skill frontmatter", () => {
  for (const locale of ["en", "ko"] as const) {
    const skills = vaultSkillFilesForLocale(locale);

    it(`${locale}: really read all three`, () => {
      expect(skills.length, "could not read the skills, so this test spins idle").toBe(VAULT_SKILL_NAMES.length);
    });

    for (const skill of skills) {
      const folder = skill.relPath.split("/").at(-2) ?? "";
      const frontmatter = skill.content.split("---")[1] ?? "";
      const name = /^name:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim() ?? "";
      const description = /^description:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim() ?? "";

      it(`${locale}: the name of ${folder} equals the folder name`, () => {
        expect(name).toBe(folder);
      });

      it(`${locale}: the description of ${folder} has a shape that can be shown on screen`, () => {
        expect(description.length, "if the description is empty, only the name shows in the `/` menu").toBeGreaterThan(20);
        expect(description, "this wording is drawn on screen; use a period or parentheses instead of a dash").not.toContain(
          "—",
        );
      });
    }
  }

  it("the skill location is the one Claude Code reads", () => {
    expect(vaultSkillPath("atlas-review")).toBe(".claude/skills/atlas-review/SKILL.md");
  });
});
