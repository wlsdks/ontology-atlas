---
id: f15d36a5-c5a4-4a8a-806f-2a94877fb06d
date: 2026-12-02
---
## 2026-12-02 — P2 typing probe: xterm stays, with three input rules and a load-time rewrite

**Why**: P2 asks whether xterm 6.0.0 carries an agent terminal in the app's WebView with the real content policy. The owner delegated typing to the lead: real key events through the macOS Korean 2-Set input method, checked against a plain text field in the same window.
**Prior**: the P2 row of the core slices spec asked for the checklist typed by the owner.
**Decision**: xterm stays; branch `chore/typing-probe` (3972c79d2), `freezePrototype` on. xterm did not load (it assigns `toString` over a frozen prototype); a Vite transform defines it, failing the build unless found once. Korean failed: WebKit rewrites each jamo in place, xterm drops it; a replacement rule sends each syllable once (median 6 ms, worst 16 ms to screen). Enter mid-syllable then passes. Shift+Enter sent `\r`; now `CSI 13;2u` under kitty flags 1, 2 or 8, else ESC CR. The focusing click sent a mouse report; now it only focuses. Paste, wheel, copy and widths pass. VoiceOver and the memory probe were not run. W2 takes the rules and the rewrite with their tests.
**Dissent**: verified for Korean 2-Set only; composing input methods (Japanese, Chinese) may still get a `\r` after WebKit's commit Enter. xterm has no kitty keyboard support, so T2 must answer `CSI ? u` consistently; mouse mode `any` still reports motion while unfocused.
**Falsifier**: hand typing in W2's widget drops or doubles a syllable, Shift+Enter submits in Claude Code or Codex, or VoiceOver or the memory probe fails; then the renderer is reopened.
**Owner**: Stark
