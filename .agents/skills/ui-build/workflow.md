# Build from the design system

For inspectors with long evidence, read the [reading-panel reference](guides/reading-panels.md)
when choosing clearance, scrolling and the proof surface.

- A **primitive** is a shared UI part such as a button or chip.
- A **ramp** is the finite set of allowed type, radius, shadow, and motion values.
- A **hard cut** is a surface appearing or disappearing in one frame.

## 0-P. One maker, led one question at a time

One `product-designer` makes a screen or page whole: what is true and needed on
it, the words and the picture. The lead leads it: one question, one message, to
the same agent, again and again. It applies to any change a person will see; code
with no visible result skips it, and a words-only change needs only the
`content-designer`.

Until 2026-12-22 a designer, a planner and a content-designer drew together. Over
eight page sections at the same money, judges who did not know which was which
preferred one led maker 14 to 8, and both app screens the three approved were
refused in use. App screens were not part of that comparison.

The base persona is every developer. A screen spends one hero, draws a
quantity, comparison or time as a small figure rather than a sentence when
that is faster to read, and carries no more than its first five seconds need
(`.claude/agents/product-designer.md` › Before you draw).
Every draft and build answers `docs/design/screen-judgement.md` first.

1. **Capture today with real data.** Give the maker the owner's words, a
   capture of the screen today with the data the person really has (the
   installed app or a vault that reproduces the state), what you intend and
   what you are unsure of. A state no fixture reproduces is named, never
   imagined.
2. **Choose the problem first** when the screen is new or regrouped, or a
   complaint has no plain cause: lead the `product-planner` through three places
   (`docs/engineering/agent-team.md`) and hand its last plan to the maker. A
   revision inside a chosen shape skips this.
3. **Draft.** The maker sketches directions that differ in structure (three for a
   new or regrouped surface, one inside a chosen shape), says what each source
   really holds, finishes one and tries to refuse it.
4. **Lead the rounds**, one message each: [the four messages](guides/rounds.md).
   A new name or nav label goes to the `content-designer`, who tests it with
   readers. The maker runs `pnpm persona:ask` (`docs/design/persona-panel.md`)
   before the last round.
5. **Hand off the build sheet.** The mockups for every touched state
   at 1512, 1728 and 2400, the scale sheet, the motion per state, the copy table,
   and which parts are buildable now. The implementer builds from it without
   choosing a value.
6. **After building**, the maker compares the captures with its mockups
   at the same widths and walks the screen in the
   app with real data at the person's window size. Then a fresh
   `product-designer` that did not draw it, given only
   the running screen, `docs/design/screen-judgement.md` and the owner's earlier
   words about this screen, tries to refuse it. Fix what they find before the owner looks.
7. Put the agreed intent, the mockup paths (attached, never committed) and any
   open disagreement in the pull request.

Where no agent can be started, say so in the pull request and write the intent
there yourself. The fresh refusal is the owner's named exception to "never
delegate a check of your own work" in `AGENTS.md`, for design only.

## 0-Z. Search before adding a value

Before proposing a new primitive or ramp value (dimension, colour, or spacing),
follow this sequence. Reusing an existing value does not require repeating the
history review; verify its current role and use it:

1. search the parts in `app/styles/` for the role (`rg -- '--<role>' app/styles`);
2. read “System growth rules” in `docs/DESIGN-SYSTEM.md`;
3. inspect `git log --oneline -S'<token>' -- app/globals.css app/styles | head -20`
   for history (the entry path covers the time before the split);
4. only then propose a value, with the measured number of blocked consumers.

The existing height family begins at `--control-h-`. A value invented without
searching does not extend the system; it creates another one.

## 0-A. Specification changes

A specification change is any change to:

- `src/shared/ui/control-class.ts` axes, options, or defaults;
- `src/shared/ui/controls/controls.tsx` or `surface.tsx` primitive guarantees;
- type, leading, radius, shadow, or colour ramps in `app/styles/` (imported by `app/globals.css`);
- the “Fixed scale contract” in `.claude/rules/design.md`.

It is proved by the rendered inventory, not by a second opinion: `pnpm ui:look`
over every route in `tests/e2e/audited-routes.ts` and the design-system audit
(`/ui-proof`, row "token, ramp, primitive interface"). A changed gate also runs
`/gate-probe`.

## 0. Choose the shape before building

Read the [directions guide](guides/directions.md) only for a new or removed
primary surface, or a change to navigation or grouping; value changes inside a
selected shape do not pay for divergence.

A page that introduces Atlas (the gateway, `/download`, the guide's landing) is
built only after the `marketer`'s brief and the spec written from it; its words
come from that spec's Copy section, and the finished capture goes back to the
marketer to check against the brief.

When a product spec governs the change, the §0-B loop captures every
States row the change touches, and new text uses only the message keys its Copy
section lists; a missing state or string goes back to the lead, never into the
build.

## 0-B. Render while building

A words-only change takes one fresh `pnpm ui:look` capture of the affected state
after the change. Anything else is not finished as a whole screen from code or
imagination before looking at it.

1. Capture the baseline: `pnpm ui:look -- --route=<route> --widths=<widths>`
   prints one PNG path per route and width, with a vault open.
2. Implement one coherent visual slice: one hierarchy, state, or interaction.
3. Capture the same route and widths again and open the PNG. Write down what is
   wrong with the picture before you read any audit output: a defect count read
   first is what gets judged.
4. When the slice changes what stands out, as a new or regrouped screen does,
   hold the capture against the designer's mockup with the same two counts
   the designer made: `pnpm ui:values -- <capture.png>`, whose light value
   holds the hero alone, and `pnpm ui:count -- <URL>`, which must not exceed
   the mockup's count without a reason.
5. If the pixels raise a geometry question, add `--audit` or measure the DOM's
   computed styles and rects in the browser.
6. Fix the observed defect before starting the next slice, then repeat.

Keep baseline, material checkpoint, and final capture paths. A material
checkpoint is the smallest visual result that can be judged on its own, not
every CSS line. A window, menu, Tauri bridge or WKWebView state is captured in
the installed app through Computer Use instead.

## 1. Controls

### Interactive parts

| Need | Use |
|---|---|
| compact labelled action | `<Chip>` |
| square icon action | `<IconButton label="…">`; label is required |
| whole list row | `<RowButton>` |
| primary/standard action | `<Button>` |
| borderless inset, tab, or segment | `controlClass({ shape: 'segment' })` |
| pill, card, link, or tile | `controlClass({ shape })` |
| no existing shape | stop and inventory the whole population before adding one |

### Value inputs

| Need | Use |
|---|---|
| one-line input | `<Input label="…">`; label, aria-label, or labelledBy is type-required |
| multi-line input | `<Textarea label="…">` |
| error or guidance | `error`/`hint` props; aria wiring and alert role are automatic |
| one independent boolean | `<Checkbox label="…">`; the label is the target |
| 2–4 exclusive short values | `<SegmentedControl>`; even On/Off uses this when values label an existing row |
| detached or data-sized options | `variant="chips"`, optionally `fill` |
| a genuinely different radiogroup container | `useRovingRadioGroup`; do not hand-write role without keyboard behaviour |
| 5+ or long exclusive options | `<Select>` |
| parent already owns the frame | `frame="bare"` |

Hover values come from `controlClass` axes: `hoverInk`, `hoverSurface`, and
`hoverBorder`. They are opt-in and do not apply to active controls. A value absent
from an axis needs a written role reason, not another arbitrary option.

Checkbox versus segmented control depends on the label: if it names the item,
use Checkbox; if the item name already exists and labels name possible values,
use SegmentedControl.

`className` on Input/Textarea targets the label+field+message wrapper. Give that
wrapper `w-full`; do not style the inner field separately.

### Static badges

Use `badgeClass({ shape: 'micro' | 'tag' | 'pill' })`. Geometry is canonical;
colour and tracking remain contextual because the inventory found sixty colour
combinations with no majority. Passing geometry through `className` defeats the
primitive.

`className` may carry only placement, width, and order. Shape, size, and colour
belong to the primitive/ramp interface. A dialog title is `text-title` and
connected by `labelledBy`; its footer is right-aligned, cancel before the
primary action.

## 2. Appearing surfaces

```tsx
<Surface open={open} origin="top right" onExited={returnFocus}>…</Surface>
```

`Surface` supplies exit presence, the exit animation, inert/pointer blocking, and
one completion callback. A blocking surface uses `<Dialog>`, which supplies scrim,
dialog semantics, Escape, focus trap/restoration, scroll lock, and canonical
widths. Lint (`handAssembledRoleSelectors` in `eslint.config.mjs`) refuses a
hand-built dialog, tab or radiogroup role.

Popover origin follows the invoking control; a centre-origin popover is grounds
for rejection.

## 3. After building

Values and motion follow `.claude/rules/design.md`; Codex reads it before a UI
edit. Prove the result with `/ui-proof` for the classes its table lists, citing
the §0-B baseline, material checkpoints and final capture. The gates that most
often stop a UI change are `contrast-ratchet`, `a11y-ratchet`,
`disabled-affordance` and `control-class`; follow their diagnosis, never route
around them. A new rule or gate goes through `/gate-probe`.
