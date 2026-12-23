# Preview stage

The stage a screen shows while it has nothing to read yet: a plate labelled
Sample drawing what the screen shows once connected, on sample data, then the
words and the one way in. Harness and Workshop use it. A stage with no example is
`ConnectStage` (`../connect-stage.tsx`), which Review's Merged uses; both draw the
same words.

## Use

One call from the host, inside a parent that wears `PAGE_STAGE_FILL`:

```tsx
const preview = useTranslations('previewStage');

<PreviewStage
  specimen="workshop"
  copy={preview}
  folder={{ name: 'storefront', path: '/source/storefront' }}
  title={t('startTitle')}
  body={t('startUngrantedBody', { name: 'storefront' })}
  action={<Button size="lg" onClick={choose}>{t('chooseNamed', { name: 'storefront' })}</Button>}
  link={<button type="button" className={CONNECT_STAGE_LINK_CLASS} onClick={chooseOther}>{connect('chooseOther')}</button>}
/>
```

`copy` carries the plate's words: the host reads the `previewStage` namespace
and hands it in, so this part never reads the app's translations itself
(`design-system-extraction-boundary`). `folder` names a code folder the screen knows but cannot read yet; leave it
out when there is none. Markers: `data-testid="preview-stage"`,
`data-specimen`, `data-resting`, `data-reduced-motion`.

## Parts

| File | Job |
|---|---|
| `PreviewStage.tsx` | The stage: plate, words, action; runs once, then rests |
| `preview-copy.ts` | The injected words, shared with the specimens by context |
| `preview-clock.ts` | The motion ramp in ms, the two house springs, run timing (pure) |
| `use-run-clock.ts` | A count that ticks at landing times by timer, never per frame |
| `specimens/*-specimen.ts` | Each plate's sample data and choreography (pure, tested) |
| `specimens/*Specimen.tsx` | Each plate drawn from its scene |
| `specimens/registry.ts` | Specimen name to component and timeline |
| `app/styles/motion-preview-stage.css` | Layout, keyframes, reduced-motion equivalents |

## Timing

Three beats inside 2.5 s (`preview-clock.test.ts` holds the budget): arrive, assemble, rest. Every
delay is a sum of `--motion-*` steps and `STAGGER`; every curve is
`--motion-ease`, `--motion-ease-exit` for a leave, or a `SPRING` through
`springEasing()`. The arrival waits out the pane's `--motion-base` crossfade.
It plays once per mount: hovering or focusing the action moves nothing, so the
plate is still at the moment of deciding. Reduced motion
shows the rest frame from its first frame, with no animation at all. Nothing loops.

## Rules for a specimen

- It draws only what its real screen draws, in the screen's own words, and
  moves in its data's order (time of day, directory order, run order).
- One protagonist per beat; words and the action never move.
- Text is at least 11.5 px and 7:1 on the plate; nothing sits within 2 px of
  a line; at 1040 x 720 the stage fits without scrolling.

## Removing it

Delete this folder and `app/styles/motion-preview-stage.css`, drop its import
from `app/globals.css`, its export from `src/shared/ui/index.ts`, the
`previewStage` message namespace and its route entries in
`src/i18n/workbench-namespaces.ts`, then give each host back a plain stage.
