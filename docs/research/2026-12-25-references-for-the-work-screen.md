---
title: References for the Work screen
doc_type: research
status: current
area: design-system
date: 2026-12-25
---

# References for the Work screen

| Decision on our screen | What the references do, with figures | Sources | How sure |
|---|---|---|---|
| **Three regions:** tasks left, the chosen task's terminals in the middle, its changes right | VS Code's agent window: list left, session centre, files and changes in a side pane. Zed's agent layout: threads and agent left, git and files right; list 300 px, git panel 360, files 240 | S1, S2, S11, S12, S13 | High: two products agree |
| **Only the middle stretches** | VS Code lets the session part absorb every window resize; list and side pane keep the width a person set | S1 | Medium: one source |
| **Three grounds and one line** | VS Code 2026 dark: work #121314, surroundings #191A1B, menus #202122, line #2A2B2C. Primer dark: page #0D1117, side #151B23, sunken #010409. Neighbouring steps are tiny (about 1.07:1 in VS Code, our sum), so a 1 px line carries the edge | S3, S6 | High on the count; which is lightest is disputed below |
| **Shadow only on what floats** | VS Code separates neighbouring panes by space, fill and line; shadows belong mainly to what floats: menus, hovers, dialogs | S4 | High for a tool window |
| **Text is brighter than any surface** | VS Code: #BFBFBF main, #8C8C8C second, about 9.5:1 and 5.2:1 on #191A1B (our sum). Radix: step 11 for quiet and 12 for main text, stated as APCA Lc 60 and 90 on step 2 | S3, S7 | High |
| **Colour is rationed by job** | VS Code: neutrals make the hierarchy, accent marks the next action or focus, state colours appear only with a meaning and never alone. Carbon: gray dominates, blue acts, the rest is sparing | S4, S5 | High |
| **The waiting task comes first** | VS Code's Inbox order: ready for you, working, on hold, acknowledged. Opening a task does not clear it | S1, S2, S13 | Medium: an optional mode; the default groups by workspace |
| **A waiting row: tint, glyph, stronger title** | VS Code: 8% tint of the warning colour, a question glyph, the title in the strongest text colour. That colour is kept for unread, waiting and selected rows. The tint goes when the row is selected or hovered. tmux: `!` after the name and reversed colours | S2, S14 | High |
| **At most a short signal on arrival** | VS Code's title pill pulses twice, 450 ms each, then stays still at a 7% fill. Primer: 300 ms at most for ordinary motion, no endless loop without user control | S2, S6 | High |
| **Row of two lines, 44 to 54 px; one-line row 28 px** | VS Code: 54 normal, 44 in Inbox, 28 compact, section header 26. Title 13 px, second line 11 px on 15 px. Carbon tables: 24, 32, 40, 48; 64 only for two lines | S2, S5 | High on values |
| **What a row carries** | VS Code: state glyph, title, then folder or branch, `+N -N`, age. While working or waiting, the status message replaces folder and change count. Zed: title, state, which agent | S2, S12 | High |
| **What a row leaves out** | VS Code shows no age while a task works. Carbon: no indicator where nothing must be done, plain text instead; more than five or six overwhelm. tmux: watching for a bell is on by default, watching for any output is off | S2, S5, S14 | High |
| **Answer from the list** | VS Code opens a small box in the row with the command (12 px) and a button | S2 | Medium: one source |
| **Terminal tabs: name, state, thin mark** | VS Code: 22 px entries, active one marked by a 1 px line, state glyph inside. Zed: no file icons, no git colours, close button only on hover | S2, S11 | High |
| **Focused split** | Ghostty fades the others to 0.7. lazygit colours and emboldens the focused border. Zed does neither by default | S9, S10, S11 | Split, see below |
| **Terminal size 12 to 13** | macOS: VS Code 12 px, Ghostty 13 pt. Alacritty 11.25 pt, Windows Terminal 12 pt. Letter spacing 0 in VS Code and Alacritty | S2, S8, S9, S15 | High; Ghostty calls its own choice subjective |
| **Terminal line 1.2 to 1.3** | VS Code 1.0 on macOS, Zed 1.3, chosen because box characters in terminal programs need it; its reading text is 1.618. D2Coding's own metrics add up to 1.16 | S2, S11, S16 | Range is our inference |
| **Terminal inset 8 px or more** | Alacritty 0, Ghostty 2 pt, Windows Terminal 8, VS Code 20 px on the left for its gutter | S2, S8, S9, S15 | High on values |
| **Terminal contrast floor 4.5:1** | VS Code lifts text to 4.5:1. Ghostty is off by default and advises 3 or more. Zed uses APCA Lc 45 to keep themes colourful | S2, S9, S11, S17 | Medium: defaults differ |
| **One Hangul letter is exactly two cells** | D2Coding, measured: Latin 500, Hangul 1000 of 1000 units. At 13 px a Latin cell is 6.5 px, so whole pixels on a 2x display only; 12 and 14 are whole everywhere | S16 | High (measured) |
| **Pick one font holding both scripts** | D2Coding: all 11,172 syllables, hinting tuned for 8 to 18 pt. Sarasa joins Iosevka with Source Han Sans and has a Korean set. Otherwise scale the fallback: Ghostty 1.2 does, to remove gaps between CJK letters | S16, S18, S19 | High |
| **Korean interface text in a square-frame face** | Readers were faster with square-frame Hangul fonts than with others; serif or not made no difference | S20 | Medium: one study, prose, abstract only |
| **Interface type: few sizes, two weights** | VS Code: 13 body, 12 label, 11 detail, weights 400 and 600. Impeccable's floor for working text is 11 px. Numbers use equal-width figures | S2, S3, S21 | High |
| **Change amount: digits first, a bar second** | VS Code writes `+N -N` in two colours. `git --stat` gives the file name its room and the bar the rest. Adults of 65 and older needed a glance of 312 ms with donuts, 485 ms with bars and 2211 ms with radial bars to compare two values on a watch | S2, S22, S23 | Digits high; the bar is our inference |
| **Bars on one shared baseline** | Position is read most accurately on average, volume least; some people differ | S24 | Medium: abstract only |
| **Time in words** | VS Code: "now" under a minute, then a relative age. lazygit: clock time within a day, then a date | S2, S10 | High; no evidence found for time as a picture |

Figures are stated by the source unless marked measured (by us), our sum, our
inference or our step.

## Marks of a generated look, and our answer

These are asserted lists by makers of design tools (S21, S25), not
measurements. Both allow that a mark can be deliberate and right.

| Avoid | Source | On this screen |
|---|---|---|
| Accent bar down one side of a rounded box | S21 | Tint the whole row |
| Cards inside cards; identical rounded cards | S21, S25 | Rows and lines, no boxes |
| Purple gradient, cyan on dark, coloured glow | S21 | Neutral ground, one accent |
| Near-black with one bright green or vermilion accent | S25 | Accent only for focus and the next action |
| Pulsing dot that is not tied to live data | S21 | A still glyph; motion only on arrival |
| Spaced capitals above headings | S21, S25 | Plain sentence-case names |
| Details joined with middle dots; monospace for small labels | S25 | Separate by space; monospace only for terminal, paths and code |
| The same status text in several places of one box | S21 | Say it once, in the row |
| The same gap everywhere | S4, S21 | Less space inside a group than between groups |

## Where the sources disagree

1. **Which ground is lightest.** VS Code's 2026 theme makes the work area
   darker than its surroundings; its previous theme did the opposite (#1F1F1F
   inside #181818) (S3). Carbon always goes lighter with each layer (S5). VS
   Code's guidance says higher is not always lighter (S4). Our step: terminal
   darkest, since it covers most of the window and holds the brightest text.
2. **Tinted near-black.** One list calls it a mark of generated work (S25), yet
   VS Code and Primer both ship it (S3, S6). The ground is not the fault; a
   lone neon accent on it is.
3. **Dimming the unfocused terminal.** Ghostty dims, Zed does not (S9, S11).
   Our step: do not dim, because people read several agents at once.
4. **Moving while working.** VS Code animates a working glyph for as long as the
   task runs, still when reduced motion is on (S2). Primer forbids loops nobody
   can stop (S6). With many agents, a still glyph is the calmer choice (ours).
5. **Change counts.** VS Code shows them in the list; lazygit keeps line counts
   per file off by default (S2, S10).
6. **Order.** Zed groups by project; VS Code offers both project and attention
   (S2, S12, S13).
7. **Symbols such as circled numbers.** D2Coding draws them two cells wide
   (S16); Unicode says to treat unclear cases as narrow, and that its table
   needs adapting for terminals (S26). Expect overlap; test it.
8. **Dark itself.** A study with 134 people found no consistent winner between
   dark and light and asks makers to offer both (S27). Dark is the owner's
   choice, not a measured gain.

## Not proven

- No source tests a screen of several terminal agents. Values from VS Code and
  Zed show what ships, not what works best.
- Chart timings come from watches and from comparing two values. A test with
  our own rows would settle whether a bar helps.
- No measured minimum size for Hangul in a terminal was found.
- No picture was looked at: the one download was only a pointer file. Every
  figure comes from source files or text.
- S20, S23, S24, S26 and S27 were read through a summarising tool.

## Sources

All read on 2026-12-25. We took facts and ideas only; no image, icon, brand,
text or code. GitHub files came through its API.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Agents window layout and list specification](https://github.com/microsoft/vscode/tree/main/src/vs/sessions) | Microsoft, main branch, 2026-12-25 | 2026-12-25, full, api | MIT | Regions, resize rule, Inbox | ours | rule |
| S2 | [Sessions list, status icon, terminal settings](https://github.com/microsoft/vscode/tree/main/src/vs/workbench/contrib) | Microsoft, main branch, 2026-12-25 | 2026-12-25, part, api | MIT | Row heights, waiting row, tabs, terminal defaults | ours | rule |
| S3 | [Default dark themes](https://github.com/microsoft/vscode/tree/main/extensions/theme-defaults/themes) and [sizes](https://github.com/microsoft/vscode/blob/main/src/vs/platform/theme/common/sizes/baseSizes.ts) | Microsoft, main branch, 2026-12-25 | 2026-12-25, part, api | MIT | Ground, line, text and type values | ours | rule |
| S4 | [Design foundations](https://github.com/microsoft/vscode/tree/main/.github/skills/design-system/foundations) | Microsoft, 2026-12-23 | 2026-12-25, part, api | MIT | Rules for depth, colour, space; most pages are marked draft | ours | asserted |
| S5 | [Carbon website: colour, status indicators, data table](https://github.com/carbon-design-system/carbon-website/tree/main/src/pages) | IBM, 2025-11-19 | 2026-12-25, part, api | Apache-2.0 | Layers, indicator limits, row sizes; the date is the status page's | ours | asserted |
| S6 | [Primer primitives](https://github.com/primer/primitives) | GitHub, main branch, 2026-12-23 | 2026-12-25, part, api | MIT | Dark neutrals, motion limits | ours | rule |
| S7 | [Radix Colors: understanding the scale](https://github.com/radix-ui/website/blob/main/data/colors/docs/palette-composition/understanding-the-scale.mdx) | Radix, 2024-10-03 | 2026-12-25, full, api | MIT | Job of each step, text contrast | ours | asserted |
| S8 | [Windows Terminal defaults](https://github.com/microsoft/terminal/blob/main/src/inc/DefaultSettings.h) | Microsoft, main branch, 2026-12-24 | 2026-12-25, part, api | MIT | Size 12, padding 8 | ours | rule |
| S9 | [Ghostty configuration](https://github.com/ghostty-org/ghostty/blob/main/src/config/Config.zig) | Ghostty, main branch, 2026-12-24 | 2026-12-25, part, api | MIT | Size, padding, contrast, dimming | ours | rule |
| S10 | [lazygit configuration](https://github.com/jesseduffield/lazygit/blob/master/docs/Config.md) | lazygit, master, 2026-12-24 | 2026-12-25, part, api | MIT | Focus border, counts off, time | ours | rule |
| S11 | [Zed default settings](https://github.com/zed-industries/zed/blob/main/assets/settings/default.json) | Zed Industries, main branch, 2026-12-24 | 2026-12-25, part, api | GPL-3.0-or-later; observation only, no code | Line height, contrast, tabs, widths | ours | rule |
| S12 | [Zed: parallel agents](https://github.com/zed-industries/zed/blob/main/docs/src/ai/parallel-agents.md) | Zed Industries, main branch, 2026-12-24 | 2026-12-25, full, api | GPL-3.0-or-later project; observation only | Row content, layout, grouping | ours | rule |
| S13 | [VS Code guide: Agents window](https://github.com/microsoft/vscode-docs/blob/main/docs/agents/run/agents-window.md) | Microsoft, 2026-12-15 | 2026-12-25, part, api | CC BY 3.0 US | Three regions, default grouping | ours | rule |
| S14 | [tmux manual, with its option table](https://github.com/tmux/tmux/blob/master/tmux.1) | tmux, 2026-12-24 | 2026-12-25, part, api | ISC | Alert symbols and defaults | ours | rule |
| S15 | [Alacritty manual](https://github.com/alacritty/alacritty/blob/master/extra/man/alacritty.5.scd) | Alacritty, master, 2026-12-20 | 2026-12-25, part, api | Apache-2.0 | Size, padding, offset | ours | rule |
| S16 | [D2Coding: README, changelog, font sources](https://github.com/naver/d2-coding-font) | NAVER, 1.4.0, 2026-10-03 | 2026-12-25, part, api | OFL-1.1 | Widths and line metrics, read from the font sources by us | ours | measured |
| S17 | [Understanding contrast (minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) | W3C, 2026 | 2026-12-25, part | W3C permissive licence; robots allows | 4.5:1 for normal text | ours | rule |
| S18 | [Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic) | Renzhi Li, 2026-11-26 | 2026-12-25, part, api | OFL-1.1 | Composition of the font | ours | rule |
| S19 | [Ghostty 1.2.0 release notes](https://github.com/ghostty-org/website/blob/main/docs/install/release-notes/1-2-0.mdx) | Ghostty, 2025-09-16 | 2026-12-25, part, api | MIT | Fallback fonts scaled for CJK | ours | asserted |
| S20 | [Hangul font and reading speed](https://koreascience.kr/article/JAKO201332479509997.page?lang=en) | Kim, Lee and Lee, 2013 | 2026-12-25, part | Copyright KISTI, quoting for research allowed; robots allows the page | Square frames read faster | ours | measured |
| S21 | [Impeccable: detected marks](https://github.com/pbakaus/impeccable/blob/main/crates/live/assets/antipatterns.json) | Impeccable, 2026-12-25 | 2026-12-25, full, api | Apache-2.0 | Marks to avoid, 11 px floor | ours | asserted |
| S22 | [git diff options](https://github.com/git/git/blob/master/Documentation/diff-options.adoc) | Git, 2026-11-11 | 2026-12-25, part, api | GPL-2.0 project; observation only | How a diffstat shares its width | ours | rule |
| S23 | [Glanceable visualizations for older adults](https://arxiv.org/html/2403.12343v1) | While and others, 2024-03-19 | 2026-12-25, part | CC BY 4.0 | Comparison times per chart | ours | measured |
| S24 | [The Risks of Ranking](https://arxiv.org/abs/2212.10533) | Davis and others, 2022-12-20 | 2026-12-25, part | arXiv licence; ideas only | Ranking and its limits | ours | measured |
| S25 | [Frontend design guidance](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) | Anthropic, 2026-09-03 | 2026-12-25, full, api | Apache-2.0 | Marks to avoid | ours | asserted |
| S26 | [East Asian Width, revision 46](https://www.unicode.org/reports/tr11/) | Unicode, 2026-07-31 | 2026-12-25, part | Unicode terms, no reproduction; robots allows | Unclear width is narrow | ours | rule |
| S27 | [Dark mode or light mode?](https://arxiv.org/abs/2409.10841) | While and Sarvghad, 2024-09-17 | 2026-12-25, part | CC BY 4.0 | No consistent winner | ours | measured |

## Left out

- **Apple Human Interface Guidelines:** Apple's terms bar automated reading; a
  person can read them.
- **Refactoring UI:** its robots file shuts out Claude's crawler; only that file
  was opened.
- **Edward Tufte's site:** one page was read before we saw that AI use of his
  work needs a licence. Nothing from it is used.
- **APCA's own repository:** its licence allows beta testers or personal use
  only. A few lines were seen together with the licence; none is used. Levels
  are given only as Zed and Radix state them.
- **PeerJ and HAL:** refused our reader.
- **Two chart papers on personal pages** (Heer and Bostock 2010, Blascheck 2023):
  the files opened but could not be read; nothing taken.
- **conductor.build, Reddit, X, YouTube, Discord, Dribbble, Behance, Pinterest,
  Mobbin:** excluded by the brief; not opened.
- **WezTerm, Helix, Zellij:** only a licence or one setting was looked up;
  nothing taken.

Robots files of the W3C, Unicode and KoreaScience were checked after the page
was read; all three allow it.
