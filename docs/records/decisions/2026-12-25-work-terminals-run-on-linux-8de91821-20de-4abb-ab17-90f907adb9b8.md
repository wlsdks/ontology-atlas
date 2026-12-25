---
id: 8de91821-20de-4abb-ab17-90f907adb9b8
date: 2026-12-25
---
## 2026-12-25 — Work's terminals run on Linux, in the app's own code for macOS

**Why**: Atlas ships on Linux, and there Work said that starting a task needs macOS. The terminals were macOS only because nothing else was built, not because of a rule: no record gives a reason. The code is Unix code; what a Linux kernel does otherwise is small and was found by running every terminal test there.
**Prior**: `1468b60b` (the terminals), `d3de3e43` (the end rule), `8f45d319` (an account past the shell) stand. This widens the platforms of the thirteenth and fourteenth exceptions, one list of variables and one clause of the end rule.
**Decision**: a task, its terminals, its accounts and what it changed work on Linux as on macOS, from the same crates. There, the shell of an account whose own is neither zsh nor bash is `/bin/bash`. The terminal also gets the variables a program needs to open the browser and reach the desktop (`DISPLAY`, `XAUTHORITY`, `WAYLAND_DISPLAY`, `XDG_RUNTIME_DIR`, `XDG_SESSION_TYPE`, `XDG_CURRENT_DESKTOP`, `KDE_SESSION_VERSION`, `DBUS_SESSION_BUS_ADDRESS`), or a sign-in could open no page. A program whose parent ended with the terminal is still signalled when a session manager Atlas runs under, or a sandbox of the terminal's own, took it in, not only pid 1. A first message is refused past 128 KiB, which is the longest argument Linux takes. Claude Code's session list is not read, as its call has no network-free form there: a conversation has begun once a file of its name stands in a config home, and a row says only that the agent runs. In the terminal Control with a letter is the program's; Atlas's keys have Shift beside it.
**Dissent**: wait until the session list can be read on Linux, so that a row tells who waits. A task in a folder of its own is worth having without it, and the question stands on the terminal.
**Falsifier**: a Linux desktop where End leaves a program of the terminal running or signals one that is not of it, or people who start tasks on Linux and miss the questions because the row does not say who waits.
**Owner**: Stark
