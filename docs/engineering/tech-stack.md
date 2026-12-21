---
title: Technology stack
doc_type: runbook
status: current
area: architecture
---

# Technology stack

> Decisions recorded 2026-07-17. Package and runtime facts refreshed from the repository
> 2026-09-27. Next full review January 2027, or sooner if one of the branch conditions below
> actually fires.

The default is to keep a stack that has been verified working. It is the same reasoning that
rejected a full rewrite: a replacement has to show a measured benefit larger than its migration
cost, and "newer" is not a measurement.

A `⚠` marks a claim that came from a model's training data and a documentation fetch rather than
from something run here. Re-verify those before acting on them; they are the ones most likely to
have gone stale.

## What would have to happen to change each decision

The interesting column of a decision record is not the decision. Every row here says keep, so
saying it fourteen times carries nothing — what the next reader needs is the observation that
would overturn it.

### Web front end

| Layer | Version | What would overturn "keep" |
|---|---|---|
| Vite and TanStack Router | Vite 8, file routes, prerendered public pages | The prerender stops covering a public page this product needs, or the route plugin stops generating a committed route tree. Next.js was replaced because a static site needed none of its server features and its build was the slowest step of every check |
| React | 19.3.1 | A performance measurement on the map renderer that the React Compiler would fix; that measurement is the gate for turning it on |
| TypeScript | `typescript` aliased to `@typescript/typescript6` 6.0.2, plus `@typescript/native` 7.1.2 | ESLint and typescript-eslint supporting the native 7.0 API directly. The pair is on purpose and the names mislead: `typescript` (6.0) is the compiler API typescript-eslint loads and is never the one that checks types, while `@typescript/native` (7.0) provides the `tsc` that `pnpm typecheck` runs over the three projects (`tsconfig.app.json`, `tsconfig.node.json`, `tsconfig.test.json`) |
| Tailwind | 4.3.5 | Losing `@theme` token stability, which the whole design system is built on |
| ESLint | 10, flat config; React rules from `@eslint-react/eslint-plugin` and accessibility rules from `eslint-plugin-jsx-a11y-x`, since `eslint-plugin-react` and `eslint-plugin-jsx-a11y` declare no ESLint 10 support | An alternative that supports `eslint-plugin-boundaries`. Biome 2.5 does not, and that plugin is the gate enforcing FSD import direction — so today there is no alternative, not merely a preferred one |
| pnpm | 10.x | Bun publishing a roadmap after the Anthropic acquisition, and its Vite support maturing. Watching only |
| use-intl | the version in `package.json` | A message format the catalogs outgrow. It is the formatter layer next-intl was built on, with no framework attached |

### Desktop

| Layer | Version | What would overturn "keep" |
|---|---|---|
| Tauri | 2.11.x | Evidence that the WebView causes the stutter. It does not: the cause was traced to React orchestration. Electron was rejected at four to six weeks of work and three times the bundle |
| Renderer branch point | reopens Q4 2026 | The old branch point was written against Sigma and no longer applies. `ontology-map` — a custom canvas-2D engine whose Flat map the Rust `map-layout` crate lays out — is what any Tauri, Electron or PWA comparison now has to be measured against |

One desktop item is not a keep. **The low-alpha compositing bug** reproduces on the owner's
machine and has no public report on the Wry or Tauri trackers, so the work is to isolate an `rgba`
dim case and file it upstream. Until then the product defends itself rather than waiting: dim
means hidden or an opaque token, low alpha is prohibited, and unit tests enforce it.

### MCP and testing

| Layer | Version | What would overturn "keep" |
|---|---|---|
| Module format | plain `.mjs` ESM, documented with JSDoc | A TypeScript conversion paying for the build pipeline it adds. If types are ever needed downstream, the cheaper path is `tsc --emit-declaration-only` |
| Node | `>=24 <25` | Nothing pending. Root and MCP manifests share this one contract |
| MCP server | The Rust `mcp-server` crate (`src-tauri/crates/mcp-server`): its own stdio JSON-RPC loop over `serde_json`, no MCP SDK; `mcp/src/index.js` only starts the built program | Stdio transport is settled. Re-check the registry and tool schemas whenever a published contract changes; an official Rust SDK that matches the answers byte for byte would be worth comparing |
| Vitest, Playwright | 5.1.2, 1.66.1 | Nothing pending. Take major upgrades opportunistically, after reading the release notes |

**npm publish preparation was retired on 2026-07-27.** npm is not a delivery channel for this
product: the source checkout and the installed macOS app carry the MCP server, and nothing else
needs to.

## Layer 2 and LLM connections, decided but not built

None of this is implemented. Each row is a decision waiting on the gate beside it, recorded so the
choice is not made hastily on the day the gate opens.

| Use case | Decision | Waits on |
|---|---|---|
| In-app question answering | Vercel AI SDK 5, provider-agnostic, bring your own key | The Q&A slice's gate. It works in a static build and lets a person switch providers freely, which is what the no-bundled-credits promise requires |
| Local models | Ollama and LM Studio over plain localhost | The same gate. Both speak the OpenAI-compatible shape and neither raises a CORS problem |
| Cloud provider CORS | A Tauri sidecar proxy | The same gate. Calling Anthropic or OpenAI directly from the WebView is assumed impossible `⚠`, and keys belong in the OS keychain (the Tauri v2 API name still needs checking `⚠`) |
| Coordination server | Cloudflare Workers with Durable Objects, as the leading candidate | Real demand for team sync. Chosen for minimal solo operation and auditability; a self-built Rust or Go binary is the later migration if it ever earns one |
| End-to-end encryption | `age`, through rage or Typage | The second step of sync. Git-native, multi-recipient, and post-quantum hybrid. Trust promise six — a public, auditable implementation — is a precondition, not a nice-to-have |
| Payments | None. Owner decision, 2026-07-17 | Nothing. This is not for sale: open source, running on the person's own machine. Donations only, through GitHub Sponsors, optionally. Team sync, if it is ever built, stays self-hostable open source |

## Rejected, and why

- **Biome or oxlint** instead of ESLint — would lose the FSD boundary gate.
- **Electron** instead of Tauri — the cost exceeded the benefit, and the diagnosis it rested on
  was wrong.
- **Astro** instead of Vite and TanStack Router — a replatform with no measured return after the move to Vite.
- **TypeScript** for `mcp/`.
- **Bun** instead of pnpm — roadmap unpublished.
- **D3, Cosmograph, or G6** for the graph.

That last one has since been settled by events rather than by argument. `refactor/retire-sigma-topology`
(#344) replaced the Sigma renderer on `/topology` with the custom canvas-2D engine on 2026-07-18,
and removing the `/docs` folder minimap on 2026-07-24 took Sigma.js and every `@sigma/*` package
out of the codebase entirely. Rendering belongs to `ontology-map`; the Flat map's layout belongs
to the Rust `map-layout` crate (ForceAtlas2 and separation, ported in 2026-12), and
a small module of Atlas's own relaxes the concepts around a dragged one (graphology left in 2026-12). Any Sigma reasoning preserved above is a record of what was
true then, not a description of the code today.

## The 2026-07-17 action list, kept as history

These four items are here because a decision record should show what it expected to happen next,
not because any of them is an instruction. Two are already contradicted by the tables above.

1. Move the `engines` field to `>=22` across root and MCP. **Superseded** — the contract is
   `>=24 <25`.
2. Write a Wry low-alpha reproduction case and report it upstream. Still open, and still the one
   real desktop task.
3. Draft an npm publish checklist as a GitHub Actions workflow. **Superseded** — npm publishing
   was retired.
4. Open a TypeScript 6.0 upgrade ticket. Done; the manifest carries the 6.0 alias today.
