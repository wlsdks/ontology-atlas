---
id: fd86b59d-1070-4a3e-ae68-a3f6a1e32cfa
date: 2026-12-16
---
## 2026-12-16 — Windows-only Rust lint runs locally with a stand-in C toolchain

**Why**: CI's Windows clippy failed three times on 2026-12-15 on code macOS never compiles (b0a6e49f09, 09fdccdb17, 199260d40b, 2b2398e2f7). A local `--target x86_64-pc-windows-msvc` check stops first in build scripts that compile C (`ring`, `libsqlite3-sys`, tree-sitter) or need `llvm-rc` (Tauri).
**Prior**: none.
**Decision**: `pnpm rust:lint:windows` runs CI's clippy line for that target with `scripts/ci/windows-c-stand-in.mjs` as C compiler, archiver and resource compiler; it writes empty outputs a check never links, so only the rustup target is installed. On 2026-12-16 it failed all four planted reds, passed clean main, took 52 s cold and 2.5 s warm; with Zig compiling the C for real, the 185 build-script lines rustc reads, the generated Rust and the diagnostics were identical. `checks:changed` names it on every Rust change, as CI's planner does. Rejected: `cargo-xwin` (proprietary Microsoft CRT and SDK accepted by use, plus LLVM), `windows-gnu` with `mingw-w64` (GPL toolchain, another target, a different `build.rs` path), Zig (433 MB, same wrappers, no gain for a check), a cfg source scan (sees no lint).
**Dissent**: the stand-in follows how `cc` 1.12 and `embed-resource` 3.0 call their tools; a release that probes differently fails the gate until it learns. A C error only MSVC headers raise stays CI's.
**Falsifier**: CI's Windows lint fails on a tree where `pnpm rust:lint:windows` passed, or a build script's Rust-visible output differs from a real C compiler's.
**Owner**: Ontology Atlas maintainers.
