# Audit the design system's gates

Run for a token, ramp or primitive change. It asks whether an off-ramp value
can still enter, because fixing values without closing the hole brings them
back. Scope: `tests/e2e/audited-routes.ts`, or what the person named. An audit
reports; it repairs only when the task says so.

1. Read the ramps with `pnpm design:tokens`, never from memory or prose.
2. For each rule, ask what its detector cannot see: a named utility beside a
   bracket value, an inline style, a ternary, a prefixed variant; a folder the
   linter skips; a warning with no `--max-warnings`; an exemption for a whole
   directory; a surface with its own ladder 1 to 4px off the global one.
3. Compare source with computed style over the routes: font, radius, shadow. A
   token can hold an off-ramp value while the source looks clean.
4. Repair in this order: changes of zero pixels, then up to 1px with before and
   after pictures, then visible ones after a design decision, and the gate last.
   Enabling a gate first only makes warning noise.
5. Prove the gate with `/gate-probe`. Its baseline is written by the census
   function, never by hand, and it fails when debt rises or falls.

A new token needs a name, a value, a second real consumer and the reason no
existing step works.

Report the holes first (blind spot, escaped count, fix), then the off-ramp
inventory, the repair order and any new token.
