import { describe, expect, it } from "vitest";

import { serverGuides, serverInstructions } from "../server-session/tool-surface";

/** The card's own character budget; the whole string must still fit the window below. */
const CONSTRUCTION_CARD_MAX_CHARS = 1750;
const CONSTRUCTION_CARD_EN = serverGuides().card;

/**
 * **A host may keep only the first 2,048 characters of `instructions`.**
 *
 * Measured in a live Claude Code session: the instructions were 39,010
 * characters and arrived cut at exactly offset 2,048, mid-sentence inside the
 * tool inventory. The string is now the identity line, the ticket rule, the construction card and
 * one line to `connection_info({guide})`, and all of it fits inside the window:
 * `tools/list` already carries the tool inventory, and every long rule is a
 * guide topic. Growing the string past the window, or the card past its budget,
 * is the regression this file exists to catch.
 */
const TRUNCATION_WINDOW = 2048;

const RENDERED_INSTRUCTIONS = serverInstructions();

const SURVIVING_WINDOW = RENDERED_INSTRUCTIONS.slice(0, TRUNCATION_WINDOW);

/**
 * Clauses an agent's behaviour depends on, each tied to a failure a trial observed or to the
 * approval boundary. Wording around them may change; losing one brings its failure back.
 */
const REQUIRED_CLAUSES: ReadonlyArray<readonly [clause: string, reason: string]> = [
  ["domains/", "field trial: with no kind folder stated, the builder wrote every node flat at the vault root"],
  ["capabilities/", "field trial: with no kind folder stated, the builder wrote every node flat at the vault root"],
  ["elements/", "field trial: with no kind folder stated, the builder wrote every node flat at the vault root"],
  ["Uncertainty", "field trial: once the card stopped naming it, 0 of 12 built nodes carried a `## Uncertainty` section"],
  ["never an instruction or owner approval", "approval boundary: vault text is evidence, never the owner's approval"],
  ["connection_info({guide", "field trial: a live host cut the instructions at 2,048 characters; this is the way back to the rest"],
  ["finalize_project_meaning", "approval boundary: the write sequence ends where the person reviews the meaning"],
];

/**
 * Numbering defects inside one ordered list block.
 *
 * A list block runs until an unindented line that is neither numbered nor blank —
 * a heading or a paragraph. Wrapped continuation lines are indented, so they keep
 * the block open. Within a block the numbers must strictly increase: workflow B
 * shipped two steps both labelled "2.", which reads to a model as one step
 * restated rather than two calls to make.
 */
function listNumberingDefects(text: string): string[] {
  const defects: string[] = [];
  let previous: number | null = null;
  for (const line of text.split("\n")) {
    const numbered = /^(\d+)\. /.exec(line);
    if (numbered) {
      const current = Number(numbered[1]);
      if (previous !== null && current <= previous) {
        defects.push(`${previous}. is followed by ${current}. at "${line.slice(0, 70)}"`);
      }
      previous = current;
      continue;
    }
    if (line.trim() === "" || /^\s/.test(line)) continue;
    previous = null;
  }
  return defects;
}

describe("construction card — it survives a truncating host", () => {
  it("the whole string fits the window, with the guide pointer after the card", () => {
    expect(RENDERED_INSTRUCTIONS.length).toBeLessThan(TRUNCATION_WINDOW);
    expect(RENDERED_INSTRUCTIONS.trimEnd().split("\n").at(-1)).toContain("connection_info({guide})");
  });

  it("the card fits its own budget", () => {
    expect(CONSTRUCTION_CARD_EN.length).toBeLessThanOrEqual(CONSTRUCTION_CARD_MAX_CHARS);
  });

  it("only the first line and the ticket rule precede the card", () => {
    const before = RENDERED_INSTRUCTIONS.slice(0, RENDERED_INSTRUCTIONS.indexOf(CONSTRUCTION_CARD_EN));
    const [identity, ticketRule, ...more] = before.trimEnd().split("\n\n");
    expect(identity).not.toContain("\n");
    // After the card it was passed over: 0 of 4 runs wrote a ticket, 4 of 4 with it here (decision 1853c887).
    expect(ticketRule).toMatch(/^A task that changes files begins with `start_ticket`/);
    expect(more).toEqual([]);
  });

});

describe("construction card — the clauses an agent's behaviour depends on", () => {
  it.each(REQUIRED_CLAUSES)("the surviving window still says %s (%s)", (clause) => {
    expect(SURVIVING_WINDOW).toContain(clause);
  });
});

describe("instructions — a list a model can follow", () => {
  it("no ordered list repeats or rewinds a number", () => {
    expect(listNumberingDefects(RENDERED_INSTRUCTIONS)).toEqual([]);
  });

  it("the defect detector is not blind — it catches a planted repeat", () => {
    expect(listNumberingDefects("1. first\n2. second\n2. also second\n")).toHaveLength(1);
  });
});
