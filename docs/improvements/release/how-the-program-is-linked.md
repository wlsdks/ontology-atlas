---
title: "The app is linked the fast way again, and only the agents' program the slow way"
doc_type: improvement
status: current
area: release
date: 2026-12-29
result: "the macOS app built in 28 minutes in place of 54, Windows in 19 in place of 43, for downloads 1 to 7 % larger"
---

# The app is linked the fast way again, and only the agents' program the slow way

## The problem

Rust can optimise across all parts of a program at the end of a build. The full form does this on one
processor core, and so did our setting that made each part in one piece. The app grew, and on 29 December
2026 one Windows build took 43 minutes and one macOS build over 50, on machines a release has to wait for.

## What we did

In August we switched on the full form, in November we moved to the "thin" one, which uses every core. In
December the program for agents came to its limit of 20 MiB, and we went back to full for everything.
That limit is the agents' program's alone. So now only that program is linked the full way
(`src-tauri/crates/mcp-server/release-size.toml`), and the app is linked thin with 16 pieces for each part,
which is Rust's own default number (`src-tauri/Cargo.toml`).

## What it saved

Measured on GitHub's machines on 29 December 2026, one run each. The minutes are the whole build step; in
brackets is the compiling of the app alone.

| Setting | macOS | Windows | Linux | macOS update | Windows installer | Linux packages |
|---|---|---|---|---|---|---|
| full, 1 piece (run 52430254818) | 54.2 | 43.4 (36.8) | 22.8 (21.7) | 50.0 MB | 35.3 MB | 212.4 MB |
| thin, 1 piece (run 52450474777) | no machine | 22.1 | 17.8 | | 35.5 MB | 214.9 MB |
| **thin, 16 pieces** (run 52453975985) | **27.9** | **19.2 (14.2)** | **12.2 (11.0)** | 53.7 MB | 35.8 MB | 222.1 MB |
| none, 16 pieces (run 52453814607) | not run | 24.7 | 15.8 | | 34.9 MB | 221.4 MB |

Machines of one kind differ between runs, so a gap of a minute or two says nothing. The macOS app takes
118 MB on disk in place of 99; its program holds 56 MB of machine code in place of 45.

## What we compared it with

No linking across parts: not faster here. `panic = "abort"`, refused earlier: 1.7 MB smaller, but one
fault in one command would then end the whole app. Optimising the app for size, refused earlier: 1.5 MB,
with a loss of speed nobody had measured.

## What it can miss, and when to go back

How fast the app itself runs with 16 pieces is not measured. In November thin and full were equal within
the noise of seven runs, with one piece each. If a map or a search gets slower with this release, measure
this setting first.

## Where the idea came from

Cargo, [profile settings](https://doc.rust-lang.org/cargo/reference/profiles.html#lto).

## Commits or pull requests

Pull request 1231; commits `a72b507c2d`, `8be7963f7d` and `6fa232650d`.
