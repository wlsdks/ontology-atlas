import { describe, expect, it } from 'vitest';
import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';

/**
 * Enforces the reduced-motion contract of `docs/DESIGN-SYSTEM.md`: a less-shaking equivalent, not
 * switched off. The global kill rule is the safety net, crossfade classes regain non-zero time through
 * tokens only, and no literal ms rewrites.
 */

const CSS = readGlobalCss();

/** Every part of the ontology reading mark shares one reduced equivalent: its composed still frame. */
const READING_MARK_STILL =
  "Part of the ontology reading mark in a WaitStage, declared only inside no-preference. Under reduced motion the constellation stands drawn and settled with one relation lit and the hub's halo at rest; the stage's title carries the wait. ontology-reading-mark.test.tsx checks the still frame.";

/** Every part of the door's map stage shares one reduced equivalent: the finished still frame. */
const DOOR_STAGE_STILL =
  "Part of the door stage's light and swap, declared only inside no-preference. Under reduced motion the picture stands drawn with one relation lit and the hub's halo at rest, and a swapped picture and its words crossfade in one --motion-fast; the light's walks and breaths are finite and stand still; the caption and legend carry the facts. door-map-stage.spec.ts checks the still frame.";

/**
 * Animated classes are extracted from the CSS; any not mentioned in the reduced block must be recorded
 * here with its reason, so a new surface defaults to red.
 */
const INTENTIONALLY_STILL: Readonly<Record<string, string>> = {
  "atlas-moru-greeting": "The finite welcome becomes the neutral seal pose; the folder title, picker and keyboard actions remain unchanged.",
  "automation-dial-hand":
    "The automations stage's cadence hand sweeping its dial. Under reduced motion the artwork never applies the class: the hand rests on the run mark beside one proposal waiting in the tray, and the stage's text carries the schedule. AutomationScheduleArtwork.test.tsx checks the class is absent.",
  "motion-reading-node": READING_MARK_STILL,
  "motion-reading-edge": READING_MARK_STILL,
  "motion-reading-halo-in": READING_MARK_STILL,
  "motion-reading-halo": READING_MARK_STILL,
  "motion-reading-pulse": READING_MARK_STILL,
  "motion-reading-trace": READING_MARK_STILL,
  "motion-reading-ring": READING_MARK_STILL,
  "motion-reading-star": READING_MARK_STILL,
  "motion-door-stage-layer-out": DOOR_STAGE_STILL,
  "motion-door-stage-pulse": DOOR_STAGE_STILL,
  "motion-door-stage-trace": DOOR_STAGE_STILL,
  "motion-door-stage-ring": DOOR_STAGE_STILL,
  "motion-door-stage-halo": DOOR_STAGE_STILL,
  "door-scene-walk-travel":
    "An example map's light crossing one relation of the order its data defines, declared only inside no-preference. Under reduced motion it is never drawn: the finished picture stands still, and the relations it would walk are already there.",
  "door-scene-walk-spark":
    "An example map's light fading in at the walk's start and out at its end, declared only inside no-preference. Under reduced motion it is never drawn, so there is no light to fade; the picture rests from its first frame.",
  "door-scene-walk-trace":
    "The trace an example map's light draws behind it and fades, declared only inside no-preference. Under reduced motion it stays at its base opacity of 0, so no relation is lit; the relation itself is drawn and carries the order.",
  "map-wait-orbit": "The loading scene's decorative orbit travel stops under reduced motion. The stationary planes, core, live status, and return action remain; map-navigation-wait.spec.ts checks every orbit's animation and transform.",
  "atlas-waiting-mark":
    "The native character remains visible beside the parent's unchanged status and Stop action; reduced motion removes the decorative frame steps and hops.",
  "atlas-mascot-sprite":
    "The stepped character frames stop. The final static READ or SUCCESS pose plus the same accessible status preserves the information.",
  "acp-working-shimmer":
    "Infinite band sweep shown only while an agent tool call, work group or turn is in flight, or while the analysis brief's sums are still being counted. Reduced motion stops the travel and removes the painted gradient, leaving the words in a still, brighter ink; the running ring, the present-tense outcome word and the ticking clock beside them carry the same fact, and on the brief the counting line says it in words while the list names the core still reading.",
  "agent-pending-dot":"an endless pulse, and stopping exactly that is what reduced motion means; the state is told by the adjacent text.",
  "motion-work-spin":
    "Infinite arc rotation shown only while a WorkStatus step of unknown length runs. Reduced motion stops the arc in place; the step's label and the consumer's live region carry the same fact.",
  "motion-sheet-scan":
    "Infinite line of page ink passing down the sheet of the Next to write file a page is being written from, drawn only while that work runs. Reduced motion draws no scan; the row's page-ink tint, its soft accent name and the screen-reader words say the file is being written.",
  "motion-work-sweep":
    "Infinite travel shown only while a WorkProgress of unknown length runs. Reduced motion parks the bar left-anchored at a third of the track, claiming no scale; the consumer's label and count carry the fact.",
  "motion-progress-reveal":
    "The source progress chart drawing left to right on a folder's first visit or first page. Under reduced motion the chart never applies the class and is whole from the first frame; the percent and the sentence beside it carry the same numbers. library-source-progress.spec.ts checks the class is absent.",
  "motion-progress-light":
    "One light passing along the source progress bar when it reaches 100%. Under reduced motion it is never drawn; the bar turns green and the band says every source has a wiki page. library-source-progress.spec.ts checks the class is absent.",
  "motion-progress-ripple":
    "A ring leaving the chart's today dot as a page lands. Under reduced motion it is never drawn; the `+N today` count beside the chart says the same thing. library-source-progress.spec.ts checks the class is absent.",
  "motion-run-pulse":
    "The halo breathing around the search-by-meaning step that runs. Reduced motion hides the halo; the lit step mark, its label and the bar beside it carry which step works.",
  "motion-git-packet":
    "The commit mark crossing a Git track lane while a Pull or Push runs. Reduced motion rests it mid-lane at full strength; the busy button label and the remote plate's state carry the same fact.",
  "motion-run-orbit":
    "A light circling the rail ring of a counted run. Reduced motion stops it in place; the ring's arc and head still show how far the run is.",
  "motion-work-hop":
    "Infinite node-to-node signal shown only while a WorkTrail of unknown length runs, or on the one step in progress of a known plan. Reduced motion holds every such part evenly half lit, claiming no position; the consumer's label and count carry the fact.",
  "overlay-spring-surface":
    "When reduced, the consumer swaps the class to `.overlay-fade-only` (measured in GlobalSearch), so it is already covered by another path rather than a CSS carve-out.",
  // Driven by scroll position via `animation-timeline: view()`, with no duration to shorten. They live
  // only inside `no-preference`, so reduced-motion users see everything from the start. The exemption
  // holds only inside that media query, which the test below measures.
  "build-carry-at":
    "The changed file's flight from the commit card into its concept on the download page, declared only inside no-preference. Under reduced motion the concept turns the change colour at once and the card beside it names the changed file.",
  "build-moru-emote":
    "Moru's wordless heart, note or spark over a reaction on the download page, declared only inside no-preference. It repeats what the line and the step bar already say, so reduced motion simply omits it.",
  "build-letter":
    "Moru's line typed out letter by letter on the download page, declared only inside no-preference. Under reduced motion the whole line is there at once with the line's own fade, and a screen reader always gets it whole.",
  "build-pulse":
    "The light that runs along the changed concept's relations once on the download page, declared only inside no-preference. Under reduced motion those relations simply turn the change colour and the inspect card names the linked concepts.",
  "build-spark":
    "Sparks thrown once from a concept's dot when it is named or linked, or when the map is done, declared only inside no-preference (the burst is not even displayed otherwise). They repeat what the dot, the line and Moru's words already say.",
  "build-node-dot":
    "A one-shot punch of the changed concept's dot when the commit's file lands on the download page, declared only inside no-preference. Under reduced motion the dot simply takes the change colour.",
  "build-pickup":
    "The small label rising from a concept when a move lands on the download page (+1 concept, renamed, changed), declared only inside no-preference and not even displayed otherwise. Moru's line and the mission list carry the same facts.",
  "build-quest-mark":
    "A one-shot pop of a mission's tick on the download page, declared only inside no-preference. Under reduced motion the tick is simply there.",
  "build-hint-at":
    "The tutorial hand that shows where to press after a still moment on the download page; declared only inside no-preference, not displayed otherwise, and resumed only by useInViewMotion. Under reduced motion the concept to press keeps its still ring and Moru's line names it.",
  "build-scan":
    "One band of light crossing the download page's build stage while the sample agent reads the repository, declared only inside no-preference. Under reduced motion the concepts simply appear and Moru's line says the files are being read.",
  "build-log-row":
    "The newest row of the sample agent's tool calls rising into place on the download page, declared only inside no-preference. Under reduced motion the row is simply there.",
  "build-hint-ripple":
    "The ring under the tutorial hand's press on the download page, part of the same hint and as absent under reduced motion.",
  "build-node-ring":
    "The pulse on the concept to tap in the download page's build section, declared only inside no-preference and resumed only by useInViewMotion. Under reduced motion the target keeps its still ring and brighter dot, and Moru's line names the concept.",
  "gateway-step-spark":
    "Part of the download page's step path, declared only inside no-preference and started only by useInViewMotion, which never starts under reduced motion. The buttons then stand unlit and the rail's nodes carry the order.",
  "gateway-step-lit":
    "Part of the download page's step path, declared only inside no-preference and started only by useInViewMotion, which never starts under reduced motion. The buttons then stand unlit and the rail's nodes carry the order.",
  "gateway-step-press":
    "Part of the download page's step path, declared only inside no-preference and started only by useInViewMotion, which never starts under reduced motion. The buttons then stand unlit and the rail's nodes carry the order.",
  "gateway-step-rule":
    "One-shot draw of the step rail on the download page, declared only inside no-preference; under reduced motion the rail is simply there and its nodes carry the order.",
  "gateway-entrance-line":
    "One-shot arrival of a small drawing's lines on the download page. The declaration lives only inside no-preference, so under reduced motion the lines are there from the first paint; the card's text beside the drawing says the same thing, and download-still.spec.ts requires that page to hold no animation at all.",
  "gateway-scroll-stage":
    "Driven by scroll (view() timeline); with no duration there is nothing to give a reduced time to. Under reduced motion the declaration does not exist at all and the stage (video, map, ACP scenes) is fully visible from the start.",
  // Each typed character firms up over `--motion-settle`, inside `no-preference` only; under reduced
  // motion the base-layer carve-out (`.gateway-type-ch { visibility: visible }`) shows it complete, so
  // no time axis is left to shorten. The condition is measured below with the scroll-timeline classes.
  "gateway-type-land":
    "Typing settle: under reduced motion there is no declaration and the sentence looks complete from the first frame (base-layer carve-out). There is no time axis to shorten.",
};

/**
 * The reason for the two registrations above rests entirely on "they live only
 * inside `no-preference`". A reason recorded only in prose gives no signal when the
 * next person moves the declaration out, so the condition is **measured** here.
 */
const SCROLL_TIMELINE_CLASSES = ["gateway-scroll-stage", "gateway-type-land"] as const;

/**
 * The surfaces that must actually carry an equivalent — **extracted from the
 * CSS** by `animatedClasses` below. There is no hand-written list any more.
 */

/** The bodies of `@media (prefers-reduced-motion: reduce) { … }` blocks (brace-matched). */
function reducedMotionBlocks(css: string): string[] {
  const blocks: string[] = [];
  const marker = '@media (prefers-reduced-motion: reduce)';
  let from = 0;
  for (;;) {
    const at = css.indexOf(marker, from);
    if (at === -1) break;
    const open = css.indexOf('{', at);
    if (open === -1) break;
    let depth = 0;
    let i = open;
    for (; i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    blocks.push(css.slice(open + 1, i));
    from = i + 1;
  }
  return blocks;
}

/** Splits a block body into `{ selector, body }` rules (one level of depth suffices). */
function rules(block: string): Array<{ selector: string; body: string }> {
  const out: Array<{ selector: string; body: string }> = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    out.push({ selector: m[1].trim(), body: m[2] });
  }
  return out;
}

/** CSS with comments stripped, so a class name inside a comment is not mistaken for a declaration. */
const CSS_CODE = CSS.replace(/\/\*[\s\S]*?\*\//g, '');

/** Every class that has an animation — this contract's **candidate list**, never hand-written. */
const animatedClasses = [
  ...new Set(
    [...CSS_CODE.matchAll(/\.([a-z0-9-]+)(?:\[[^\]]*\])?\s*\{[^}]*animation:/g)].map(([, cls]) => cls),
  ),
].sort();

describe('reduced-motion equivalent contract', () => {
  const blocks = reducedMotionBlocks(CSS);
  const allRules = blocks.flatMap(rules);

  it('the global kill rule (safety net) remains', () => {
    const global = allRules.find((r) => /\*,?\s*\*::before/.test(r.selector.replace(/\s+/g, ' ')));
    expect(global, 'the global prefers-reduced-motion rule is gone').toBeTruthy();
    expect(global!.body).toMatch(/animation-duration:\s*0\.01ms/);
  });

  const requiresEquivalent = animatedClasses.filter((cls) => !(cls in INTENTIONALLY_STILL));

  it('actually extracted the candidates from CSS, so it does not pass empty-handed', () => {
    // Floor so a drop means the scanner has gone blind.
    expect(
      animatedClasses.length,
      `found only ${animatedClasses.length} animation classes, so the scanner is spinning idle`,
    ).toBeGreaterThanOrEqual(27);
    for (const cls of Object.keys(INTENTIONALLY_STILL)) {
      expect(
        animatedClasses,
        `.${cls} is on the exemption list but not in CSS; a dead exemption is wrong information`,
      ).toContain(cls);
    }
  });

  it('a surface not mentioned in the reduced block has its reason written down', () => {
    const naked = animatedClasses.filter(
      (cls) =>
        !(cls in INTENTIONALLY_STILL) &&
        !blocks.some((block) => new RegExp(`\\.${cls}(?![\\w-])`).test(block)),
    );
    expect(
      naked,
      `No reduced-motion equivalent and no reason: for a reduced-motion user this is one whole hard cut:\n${naked.join('\n')}\n` +
        `Cover it, or give the reason in INTENTIONALLY_STILL.`,
    ).toEqual([]);
  });

  /**
   * The two scroll timelines' exemption **stands on one condition**: the
   * declarations live only inside
   * `@media (prefers-reduced-motion: no-preference)`. Only then is the rule never
   * parsed for a reduced-motion user, leaving "everything visible from the start".
   * A condition recorded only in prose gives no signal when the next person moves it
   * out, so it is measured here.
   */
  it('scroll-timeline choreography lives only inside no-preference', () => {
    const marker = '@media (prefers-reduced-motion: no-preference)';
    const noPreferenceBlocks: string[] = [];
    for (let from = 0; ; ) {
      const at = CSS.indexOf(marker, from);
      if (at === -1) break;
      const open = CSS.indexOf('{', at);
      let depth = 0;
      let i = open;
      for (; i < CSS.length; i += 1) {
        if (CSS[i] === '{') depth += 1;
        else if (CSS[i] === '}') {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      noPreferenceBlocks.push(CSS.slice(open + 1, i));
      from = i + 1;
    }
    expect(
      noPreferenceBlocks.length,
      'there is no no-preference block at all, so this test is passing empty-handed',
    ).toBeGreaterThan(0);

    for (const cls of SCROLL_TIMELINE_CLASSES) {
      const selector = new RegExp(`\\.${cls}(?![\\w-])`);
      // Every occurrence of the declaration must be inside no-preference: the count
      // across the whole file must equal the count inside no-preference blocks.
      const total = [...CSS_CODE.matchAll(new RegExp(`\\.${cls}(?![\\w-])`, 'g'))].length;
      const inside = noPreferenceBlocks
        .map((block) => [...block.matchAll(new RegExp(`\\.${cls}(?![\\w-])`, 'g'))].length)
        .reduce((a, b) => a + b, 0);
      expect(total, `.${cls} is not in CSS, so it is a dead exemption`).toBeGreaterThan(0);
      expect(
        inside,
        `Only ${inside} of the ${total} declarations of .${cls} are inside no-preference; ` +
          `a declaration that leaked outside applies unchanged for reduced-motion users. ` +
          `The INTENTIONALLY_STILL reason is now false, so revert it or rewrite the reason.`,
      ).toBe(total);
      expect(selector.test(CSS_CODE), 'the selector regex is spinning idle').toBe(true);
    }
  });

  for (const cls of requiresEquivalent) {
    it(`.${cls} still takes time under reduced-motion (not a hard cut)`, () => {
      const matching = allRules.filter((r) =>
        r.selector.split(',').some((s) => new RegExp(`\\.${cls}(?![\\w-])`).test(s)),
      );
      expect(matching.length, `.${cls} has no reduced-motion equivalent`).toBeGreaterThan(0);

      const timed = matching.filter((r) =>
        /(?:animation|transition)-duration:\s*(?:var\(|calc\()/.test(r.body),
      );
      expect(
        timed.length,
        `the equivalent of .${cls} does not get the duration token back (left as a hard cut)`,
      ).toBeGreaterThan(0);

      for (const rule of timed) {
        expect(
          /(?:animation|transition)-duration:\s*\d/.test(rule.body),
          `the equivalent of .${cls} rewrote a literal ms; use the token only`,
        ).toBe(false);
      }
    });
  }

  it('the global kill rule also covers transition, so transitions stop too', () => {
    const global = allRules.find((r) =>
      /\*,?\s*\*::before/.test(r.selector.replace(/\s+/g, ' ')),
    );
    expect(global!.body).toMatch(/transition-duration:\s*0\.01ms/);
  });

  /*
   * Not 0s, which starts no transition and sends no `transitionend`; on any curve but step-start
   * the transition's first frame paints the old value (`reduced-motion-first-frame.spec.ts`).
   */
  it('the global kill rule lands a transition on its new value in its first frame', () => {
    const global = allRules.find((r) =>
      /\*,?\s*\*::before/.test(r.selector.replace(/\s+/g, ' ')),
    );
    expect(
      global!.body,
      'without step-start every style change under reduced motion paints one frame of its old value',
    ).toMatch(/transition-timing-function:\s*step-start\s*!important/);
  });

  it('an equivalent that gives a transition its time back gives its curve back too', () => {
    const restored = allRules.filter((r) => /transition-duration:\s*(?:var\(|calc\()/.test(r.body));
    expect(restored.length, 'no equivalent restores a transition, so this test is passing empty-handed').toBeGreaterThan(0);
    const stepped = restored
      .filter((r) => !/transition-timing-function:\s*[^;]*!important/.test(r.body))
      .map((r) => r.selector.replace(/\s+/g, ' '));
    expect(
      stepped,
      `These restore a transition's time but keep the kill rule's step-start curve, so the change lands at once ` +
        `and the time only delays transitionend:\n${stepped.join('\n')}`,
    ).toEqual([]);
  });
});
