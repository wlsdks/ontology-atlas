---
title: Which terminal technology a Tauri app should embed for coding agents
doc_type: research
status: current
area: architecture
date: 2026-12-24
---

# Which terminal technology a Tauri app should embed for coding agents

**Question.** As of December 2026, what should a Tauri 2 app (Rust, a React page
in the system WebView) embed to run 1 to 40 interactive sessions of programs such
as Claude Code and Codex? Does the choice of 2026-12-01 still hold: xterm.js 6 in
the page, `portable-pty` and `alacritty_terminal` in Rust, agents that end when
the app quits?

**Answer.** It holds with three amendments. Keep xterm.js as the drawing layer and
`portable-pty` as the holder. Before the screen slice is written, measure
libghostty-vt 1.1 against `alacritty_terminal` for the model in Rust: it became
stable on 2026-11-06 and already contains most of the snapshot writer we planned
to write ourselves (S5, S6). And stop promising that every agent ends at Quit,
because Codex now works through a shared background server (S19).

**The one fact that would change the drawing layer:** Korean typed fast in the real
widget still loses or doubles a syllable after the two extra rules below. Then
xterm.js goes, and the replacement is libghostty in Rust sending finished cells to
our own drawing code in the page. One Tauri app ships exactly that since today
(S10).

"Own figure" means the maker measured its own product. Nothing here was run by us
except where it says "ours", which points to the typing probe of 2026-12-02 and
the architecture spec of 2026-12-01.

## What changed since 2026-12-01, or was not known then

1. **libghostty-vt is stable.** Version 1.0 came on 2026-11-06 with a promise to
   keep its C interface compatible; 1.1.0 followed in December (S5, S6). It is a
   screen model, not a renderer. The promise does not cover the snapshot's byte
   format (S6).
2. **The closest comparable app draws with libghostty.** Terax (Tauri 2,
   `portable-pty`) used it in WebAssembly in 0.9.0, and since 1.0.1 runs it in Rust
   and sends cells to the page (S10). That it drew with xterm.js until 0.8.6 we take
   from its users' reports (S11); the design documents we read do not say so.
3. **Codex starts a shared server by default** since 0.157.0. Hooks run inside it
   with the environment of whichever terminal started it, so they can name the
   wrong terminal (S19). Status that rests on a variable we set per session breaks
   the same way.
4. **Both agents report their state through the terminal itself** with OSC 7501:
   Claude Code since 2.1.295, Codex since a change merged on 2026-10-09 (S19, S20).
   Codex reports working and waiting, but never "done".
5. **Our Korean fault is confirmed outside our app** in Safari 26.2, and is still
   unfixed in xterm.js's main branch (S2).

## Layer 1: what draws it

| Option | Licence, latest | Platforms | Korean, Japanese, Chinese input | Agent protocols | Accessibility | Main cost |
|---|---|---|---|---|---|---|
| **xterm.js** | MIT; 6.0.0, 2025-12-22; betas of 6.1 (S1) | all three | Korean in WKWebView broken without our rule; several other reports open (S2, S3) | Synchronized output and OSC 8 in 6.0; kitty keys only in the 6.1 betas, with known gaps (S1, S3); OSC 133 and 633 need a handler of ours | screen-reader mode (S1) | slow stable releases; a large slowdown is open on the main branch (S3) |
| **libghostty in Rust, own drawing in the page** | MIT; 1.1.0, December 2026 (S6) | library tested on all three (S5); Terax's drawing proven on macOS only (S10) | Terax wrote its own input code (S10) | in the engine: kitty keys, OSC 8, OSC 133, synchronized output (S6, S10) | opt-in text; VoiceOver test still open (S10) | we would own a renderer, selection, search and input |
| **ghostty-web** | MIT; 0.4.0, 2025-12-09, main branch active (S12) | any browser | Korean report still open (S12) | from the engine | no screen-reader output (S12) | no release for a year; redraws every frame, by a user's report (S12) |
| **wterm** | Apache-2.0; 0.6.1, 2026-11-28 (S13) | any browser | desktop code has no rule for WebKit's replacement events, so Korean probably fails: our reading, not tested (S13) | kitty keys, OSC 8, synchronized output; OSC 133 with the Ghostty core (S13) | rows are real text in the page (S13) | the makers call it an experiment |
| **Native view over the WebView** (libghostty, SwiftTerm) | MIT; SwiftTerm 1.99.6, 2026-12-08 (S23) | SwiftTerm is Apple first; each system needs its own surface | uses the system's own input; SwiftTerm has two open faults in composing text (S23) | good | per system | menus and dialogs cannot cover it (S14) |

**WebGL.** WebKit's source allows 16 live contexts on a page and drops the oldest
(S23). xterm.js's WebGL add-on takes one for each terminal; a request to share one
is open (S3). Its old canvas add-on is no longer in the repository, so the choice
is DOM or WebGL (S1). With one terminal on screen, the DOM renderer remains right.

**WebAssembly for many sessions.** Terax found that WebKit gives fast memory to at
most eight WebAssembly instances (own figure, S10). That speaks against one engine
instance per session in the page, and for our rule that hidden sessions cost the
page nothing.

**The native view.** Ferryx, a Tauri app with a native terminal, wrote down the
trouble our spec predicted: opening a menu or dialog made the whole terminal
disappear, because the native surface lies above the page. Placing it below works
on macOS and, by its account, not with WebView2 (S14). This option stays rejected.

### The case against xterm.js, and why it does not win yet

- Terax reports idle CPU falling from 3.1% to 0.24%. That compares its first
  Ghostty renderer with its second, not with xterm.js (own figure, S10).
- The Ghostty author posted a benchmark in his engine's favour. The numbers are in
  pictures we did not read, and an xterm.js maintainer asked which version was
  compared (S4). Speed is not our limit: one agent process here takes
  about 900 MB, a page terminal 32 MB (ours).
- Terax's change cost its users something first. Version 0.9.0 brought blurry text
  on Windows and on a Mac, lost arrow keys and broken Shift keys, and people went
  back to 0.8.6 (S11). In its xterm.js years they reported garbled agent screens
  and leftover Korean, Japanese and Chinese text with WebGL (S11).
- WebKit keeps about 30 MiB for every WebGPU canvas that was shown and destroyed
  (own figure, S10), so that road has memory traps of its own.
- VS Code and Orca still ship xterm.js, both on 6.1 betas (S17).

### Two rules our Korean fix may lack

Terax found both while typing Korean at speed in WKWebView (S10). Check them
against the rule from the typing probe:

1. One replacement event can carry a finished syllable **and** the start of the
   next. Treating it all as unfinished erases the finished one.
2. xterm.js ignores inserted text while the previous key is still down. The
   syllable straight after a space is the usual victim.

It also saw WKWebView behave in two ways, with and without composition events, so
the rule should decide while running, not by platform.

## The screen model in Rust

| | `alacritty_terminal` 0.26.0 | libghostty-vt 1.1.0 | `rio-vt` 0.5.32 |
|---|---|---|---|
| Licence, date | Apache-2.0, 2026-04-06 (S15) | MIT, December 2026 (S6) | MIT, 2026-11-15 (S23) |
| Language | Rust | Zig behind a C interface | Rust |
| Stable interface | no, 0.x | yes, since 1.0; its Rust wrapper says it is not yet (S5, S9) | no, 0.x |
| Writes its screen back as terminal bytes | no; we write it, about 220 lines (ours) | yes, with modes, scroll region, tab stops, palette, character sets and kitty key state (S6) | not checked |
| Memory | 5.0 MiB a session at 120 columns (ours) | an empty terminal holds about 16 KiB of page memory (own figure, S8); reports its own use (S6) | not checked |
| Cost to build | none | Zig (0.17 is stated for 1.0.0; for 1.1.0 we did not find it), or files we build and check ourselves (S6, S9) | none |

Four things our spec listed as not restored (tab stops, palette, shift-out, the
keyboard-flag stack) are among those the Ghostty writer can add (S6).

**Against it.** Our spec rejected Zig here because this code parses outside input.
That reason stands and has fresh support: on 2026-10-27 Ghostty published several
advisories, among them a use after free and a memory corruption that terminal
output alone could trigger, both fixed before 1.0 (S7). Its types also must stay on
one thread (S9). So this is a measurement to make, not a change to adopt.

JetBrains is reported to have moved its terminal to libghostty while keeping its
own drawing. Its page refused us, so this is unconfirmed (S22).

## Layer 2: what holds the program

`portable-pty` 0.9.0 (MIT) is still the latest release, from 2025-02-11 (S15).
Terax, Herdr and WezTerm use it (S10, S15, S18). For macOS it is fine. Known faults:

- **Windows:** ending a program reports failure when it succeeded. Fixed on the
  main branch on 2026-06-07 and never released (S15).
- **Windows:** the console asks for the cursor position at start and waits, so a
  host that does not answer hangs (S15). Our model answers queries; the test must
  prove it does so before the first output.
- **macOS and Linux:** when a program cannot be started, the child aborts and the
  real reason is lost (S15). An agent script with a missing interpreter would show
  this.

Herdr carries its own copy of the crate (S18); we should pin a commit or do the
same before Windows. `tauri-plugin-pty` shows no licence and has 22 stars, so it is
out (S23). The Tauri channel is a second cost: Terax measured several main-thread
steps for each chunk and replaced it by one held request per window (S10). Our
rule of few, large frames already softens this.

**ConPTY.** Windows keeps its own copy of the screen. It can go out of step after a
resize, a report from the time of Windows Terminal 1.17 that is still open, and now
and then one stays silent for good when many consoles start under heavy
load (S16). VS Code offers its own bundled ConPTY as a setting (S16). None of this
matters while the first version is macOS only.

## Layer 3: what survives a quit, crash or update

| Option | Licence, latest | What the person installs | Survives quit | Survives reboot | Known trouble |
|---|---|---|---|---|---|
| Nothing (first version) | | nothing | no | no | Codex's shared server may stay (S19) |
| **The agent's own means** | the tool's | nothing | Claude Code sessions sent to the background do; plain ones end with their terminal (S20) | by resuming the saved conversation (S19, S20) | Claude calls it a preview (S20) |
| Own background process | ours | nothing | yes | no | below |
| tmux | ISC; 3.8a, 2026-12-09 (S21) | tmux, on macOS and Linux | yes | no | a second terminal between agent and page; OSC 7501 only in the unreleased 3.9 (S21) |
| zellij | MIT; 0.46.2, 2026-12-23 (S21) | zellij | yes | restores its saved layout | the same |
| Herdr | Apache-2.0; 0.9.5, 2026-10-14 (S18) | herdr | yes | restores layout, resumes agents it knows | young; its state would compete with ours |

**The planned keeper meets two real hazards**, both already guessed in our spec:

- *Permissions on macOS.* Herdr's server, once its parent is gone, loses access to
  the local network and to remembered consents. Reports run to December 2026, on
  macOS 27.2 too. One tester got access back with a signed helper that stays
  responsible (S18).
- *Leftovers after updates.* An Orca user found four generations of its background
  process alive, with 370 processes under the three old ones. That report was
  closed today; a similar one is open (S17).

**The cheaper next step** is to restore, not to survive: remember the conversation
and offer to continue it at the next start. Codex can tell the terminal its own
resume command through OSC 7577 (S19); Claude Code does not yet, by an open
request, but resumes by session id (S20). It needs no background process.

## What to do

1. Keep the drawing decision. Add the two Korean rules, with tests, to the widget
   slice.
2. Choose between 6.0.0 and one exact 6.1 beta by measurement. The beta has kitty
   keys, which would replace our own Shift+Enter handling; against it stand the
   open slowdown and a report of lost input with kitty keys on (S3).
3. Before the screen slice, run its fixtures through libghostty-vt 1.1. Adopt it
   only if it restores every cut point, stays under the ceiling and removes our
   writer. Otherwise nothing changes.
4. Change the Quit sentence so it is true for Codex: start it with `--no-daemon`,
   which its remote control cannot work with, or say that its work may go on (S19).
5. Read OSC 7501 in the model as a second source of status. A program can print
   any text there, so it may colour a row and never approve anything.

## Top risks, each with a cheap test

| Risk | Test | Needs |
|---|---|---|
| Korean drops at speed | Replay Terax's two event orders against our rule as a unit test; then type ten sentences in the widget | a person for the typing |
| Japanese or Chinese Enter submits early | Type a conversion and Enter in the widget with the system's own input methods | a person |
| "Agents will end" is untrue | Start Codex in a terminal, give it a two-minute task, close the terminal, list its processes and look for new work | one paid turn |
| 6.1 beta is slower | Time 4 MiB of agent-like output in both versions in the app's WebView | nothing new |
| Two engines disagree | Run the P3 strings and cut points through libghostty-vt | Zig on one machine |
| The keeper loses permissions | From an orphaned signed helper, open a local-network address with a program that is not Apple's | a signed build and a second machine |
| VoiceOver cannot read the terminal | Turn on screen-reader mode in the widget and listen to one agent reply | a person |

## What we tried the same day

- **Korean holds.** xterm.js 6.0.0 with our input rules, in a hidden build of the
  app with real key events, sent each syllable once. The fact that would have changed
  the drawing layer did not occur.
- **The graphics add-on is worth it for the shown terminal.** It leaves no gaps in
  drawn boxes. It needed two repairs: the desktop window freezes built-in prototypes,
  which stopped it from loading, and it drew plain letters heavier than later ones.
- **The screen model stayed out.** The first version keeps the newest bytes and draws
  them again, so neither `alacritty_terminal` nor libghostty-vt is needed yet, and the
  pseudo-terminal is opened through `rustix`, which the app already links.
- **Not tried:** Japanese and Chinese typing from real input methods, VoiceOver and
  tmux with a person at the keys.

## Not proven

- Whether a Codex turn goes on after its terminal closes. The sources show the
  shared server, not this.
- Any fair figure for xterm.js against libghostty in WKWebView. None was found.
- Everything about WebKitGTK and WebView2 with these pieces beyond users' reports.
  Terax itself has not verified them on real machines (S10).
- Whether wterm fails at Korean in WKWebView; we only read its code.
- Memory of libghostty with 1,000 lines of agent output.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [xterm.js repository](https://github.com/xtermjs/xterm.js) and [6.0.0](https://github.com/xtermjs/xterm.js/releases/tag/6.0.0) | xterm.js project, 2025-12-22 | 2026-12-24, part, api | MIT | Versions, options, add-ons | ours | rule |
| S2 | [Korean input in Safari and WKWebView](https://github.com/xtermjs/xterm.js/issues/6284) and [the open fix](https://github.com/xtermjs/xterm.js/pull/5704) | xterm.js users, 2026-11-02 | 2026-12-24, part, api | MIT project; ideas only | The same fault with an event trace; not fixed. An older like report was withdrawn | ours | measured |
| S3 | [Kitty key gaps](https://github.com/xtermjs/xterm.js/issues/5882), [slowdown](https://github.com/xtermjs/xterm.js/issues/6106), [lost input](https://github.com/xtermjs/xterm.js/issues/6112), [many terminals](https://github.com/xtermjs/xterm.js/issues/4379) | xterm.js project and users, undated | 2026-12-24, part, api | MIT project; ideas only | Four open problems | ours | asserted |
| S4 | [Explore adopting libghostty](https://github.com/xtermjs/xterm.js/issues/5686) | xterm.js maintainers and Mitchell Hashimoto, 2026-08-14 | 2026-12-24, part, api | MIT project; ideas only | No decision; arguments on both sides; own benchmark | ours | asserted |
| S5 | [Libghostty 1.0](https://mitchellh.com/writing/libghostty-1-0) | Mitchell Hashimoto, 2026-11-06 | 2026-12-24, part | no licence seen; ideas only | Stable interface, tested systems, no renderer named | ours | asserted |
| S6 | [libghostty-vt 1.1.0 headers](https://github.com/ghostty-org/ghostty/tree/vt-1.1.0/include/ghostty/vt) and [packaging notes](https://github.com/ghostty-org/ghostty/blob/vt-1.1.0/PACKAGING-LIBGHOSTTY.md) | Ghostty project, 2026-12-10 | 2026-12-24, part, api | MIT | The writer's extras, snapshots, memory counters; Zig 0.17, stated for 1.0.0 | ours | rule |
| S7 | [Use after free](https://github.com/ghostty-org/ghostty/security/advisories/GHSA-qjfx-r533-6vx3) and [memory corruption](https://github.com/ghostty-org/ghostty/security/advisories/GHSA-w9q4-5jvv-mcv4) | Ghostty project, 2026-10-27 | 2026-12-24, part, api | MIT project; ideas only | Terminal output alone could trigger both | ours | asserted |
| S8 | [Ghostty 1.4.0 notes](https://ghostty.org/docs/install/release-notes/1-4-0) | Ghostty project, 2026-10-27 | 2026-12-24, part | no licence seen; ideas only | Memory of an empty terminal | ours | measured |
| S9 | [libghostty-rs](https://github.com/Uzaaft/libghostty-rs) and [its documentation](https://docs.rs/libghostty-vt/latest/libghostty_vt/) | libghostty-rs project, 2026-12-19 | 2026-12-24, part | MIT | Follows 1.1.0; calls itself unstable; single thread; needs Zig | ours | rule |
| S10 | [Terax](https://github.com/crynta/terax-ai): [renderer](https://github.com/crynta/terax-ai/blob/main/docs/architecture/terminal-renderer-v2.md), [resources](https://github.com/crynta/terax-ai/blob/main/docs/architecture/ghostty-resource-efficiency.md), [open gates](https://github.com/crynta/terax-ai/blob/main/docs/architecture/ghostty-release-readiness.md), [transport](https://github.com/crynta/terax-ai/blob/main/docs/architecture/pty-transport-v2.md), [Korean fix](https://github.com/crynta/terax-ai/pull/1112), [two event modes](https://github.com/crynta/terax-ai/pull/1053) | Terax project, 2026-12-24 | 2026-12-24, part, api | Apache-2.0 | The move away from xterm.js, own figures, input rules | ours | measured |
| S11 | [Blur on Windows](https://github.com/crynta/terax-ai/issues/1357), [back to 0.8.6](https://github.com/crynta/terax-ai/issues/1372), [arrow keys](https://github.com/crynta/terax-ai/issues/1378), [Shift keys](https://github.com/crynta/terax-ai/issues/1381), [garbled screens](https://github.com/crynta/terax-ai/issues/660), [leftover text](https://github.com/crynta/terax-ai/issues/750) | Terax users, 2026-10-21 | 2026-12-24, part, api | Apache-2.0 project; ideas only | What went wrong before and after the move | ours | asserted |
| S12 | [ghostty-web](https://github.com/coder/ghostty-web), [Korean](https://github.com/coder/ghostty-web/issues/119), [screen reader](https://github.com/coder/ghostty-web/issues/187), [redraws](https://github.com/coder/ghostty-web/issues/208) | Coder and users, 2025-12-09 | 2026-12-24, part, api | MIT | Last release and open faults | ours | asserted |
| S13 | [wterm](https://github.com/vercel-labs/wterm) and [its input code](https://github.com/vercel-labs/wterm/blob/main/packages/%40wterm/dom/src/input.ts) | Vercel Labs, 2026-11-28 | 2026-12-24, part, api | Apache-2.0 | DOM rows, one shared context, input rules | ours | asserted |
| S14 | [Ferryx on overlays](https://github.com/Indosaram/ferryx/blob/main/docs/native-terminal-overlay-occlusion-solutions.md) | Ferryx project, 2026-09-03 | 2026-12-24, full, api | own licence, not a permissive one; ideas only | A native surface hides the page's menus | ours | asserted |
| S15 | [portable-pty](https://crates.io/crates/portable-pty), [alacritty_terminal](https://crates.io/crates/alacritty_terminal), faults in [ending](https://github.com/wezterm/wezterm/issues/8338), [starting](https://github.com/wezterm/wezterm/issues/7025) and [failing to start](https://github.com/wezterm/wezterm/issues/7742) | WezTerm and Alacritty projects and users, 2025-02-11 | 2026-12-24, part, api | MIT; Apache-2.0 | Versions, dates and three faults | ours | asserted |
| S16 | [ConPTY after a resize](https://github.com/microsoft/terminal/issues/15976), [ConPTY silent](https://github.com/microsoft/terminal/issues/20970), [VS Code terminal guide](https://github.com/microsoft/vscode-docs/blob/main/docs/terminal/advanced.md) | Microsoft and users, undated | 2026-12-24, part, api | MIT for the terminal; the guide's licence not checked, ideas only | ConPTY faults, bundled ConPTY | ours | asserted |
| S17 | [VS Code](https://github.com/microsoft/vscode/blob/main/package.json) and [Orca](https://github.com/stablyai/orca/blob/main/package.json) dependencies; Orca on [old daemons](https://github.com/stablyai/orca/issues/9138) and [a stale one](https://github.com/stablyai/orca/issues/75199) | Microsoft; Orca project and users, 2026-12-24 | 2026-12-24, part, api | MIT | xterm.js betas in use; leftover processes | ours | asserted |
| S18 | [Herdr](https://github.com/herdrdev/herdr) and [its permission issue](https://github.com/herdrdev/herdr/issues/808) | Herdr project and users, 2026-10-14 | 2026-12-24, part, api | Apache-2.0 | Survival, own copy of the crate, lost permissions | ours | measured |
| S19 | [Codex 0.157.0](https://github.com/openai/codex/releases/tag/rust-v0.157.0), [server notes](https://github.com/openai/codex/blob/main/codex-rs/app-server-daemon/README.md), [hooks issue](https://github.com/openai/codex/issues/48500), [status](https://github.com/openai/codex/pull/52725), [resume](https://github.com/openai/codex/pull/66383), [opt-out, in Herdr's issue](https://github.com/herdrdev/herdr/issues/4649) | OpenAI and users, 2026-09-25 | 2026-12-24, part, api | Apache-2.0 | Shared server, wrong environment, OSC 7501 and 7577 | ours | rule |
| S20 | [Claude Code background sessions](https://code.claude.com/docs/en/agent-view), [changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md), [resume request](https://github.com/anthropics/claude-code/issues/112408) | Anthropic and users, undated | 2026-12-24, part | no open licence seen; ideas only | What ends with a terminal; OSC 7501 since 2.1.295 | ours | rule |
| S21 | [tmux changes](https://github.com/tmux/tmux/blob/master/CHANGES) and [zellij options](https://zellij.dev/documentation/options.html) | tmux and zellij projects, undated | 2026-12-24, part | ISC; MIT | Versions and protocols | ours | rule |
| S22 | [JetBrains terminal on Ghostty](https://blog.jetbrains.com/platform/2026/10/jetbrains-terminal-now-uses-ghostty/) | JetBrains, undated | 2026-12-24, refused | terms not read | nothing | none | none |
| S23 | [WebKit's context limit](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/canvas/WebGLRenderingContextBase.cpp), [SwiftTerm](https://github.com/migueldeicaza/SwiftTerm), [rio-vt](https://github.com/raphamorim/rio/tree/main/rio-vt), [tauri-plugin-pty](https://github.com/Tnze/tauri-plugin-pty) | their projects, undated | 2026-12-24, part, api | WebKit's own open licences, ideas only; MIT; MIT; no licence seen | Limits, versions, licences | ours | rule |
