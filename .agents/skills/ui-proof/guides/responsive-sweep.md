# Responsive sweep

Run when the `/ui-proof` row names it: the affected bands for a local change,
the whole table for a new surface.

| Viewport | Band |
|---|---|
| 600×900 | below `md` |
| 768×1024 | `md`: side panels begin, the tab bar remains |
| 1024×768 | `lg`: vertical navigation begins, the tab bar leaves |
| 1440×900 | laptop; labels compact |
| 1920×1080, 2560×1440 | wide |

The app's smallest window is 1040×720; only the website is swept below it.

```bash
pnpm ui:audit -- --url=http://localhost:<your port> --route=<route?guides=off> --widths=<bands> --shots=<scratchpad dir>
```

- Reproduce the exact state in the URL (`?index=expanded`, `?recent=auto`).
- Reading classes does not prove a layout. Tailwind may emit `max-*` before
  `min-*`, so `max-lg:pb-X` can lose to `md:py-Y`: write an unconditional base
  plus an `lg:` override and measure the computed value.
- Top utility chips compact below `2xl`; after adding one, measure its overlap
  with search at 1440px.
- Targets on touch: `docs/DESIGN-SYSTEM.md`, "Touch & responsive contract
  (website)".

Report the verdict and its bands in one line, then the summary as printed, the
fix and the remeasured summary.
