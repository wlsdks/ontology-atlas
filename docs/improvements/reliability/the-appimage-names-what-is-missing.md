---
title: The Linux AppImage says which library is missing
doc_type: improvement
status: current
area: release
date: 2026-12-25
result: "a computer without libEGL shows the missing file and the command that installs it, where nothing appeared"
---

# The Linux AppImage says which library is missing

## The problem

On a Linux without libEGL the AppImage ended at once. The system's loader stops a program that lacks a
library before its first line, so no code of ours could say why, and somebody who had pressed the icon
saw nothing. We hid the file on Ubuntu 24.04 and saw it: exit 127, no window. Without libGLESv2 the
app started and then ended with exit 134. The `.deb` was never affected, because its packages install
both files.

## What we did

The AppImage begins with a small script. It now asks the loader which files it cannot find, before the
app starts, and shows their names with the command for Ubuntu, Debian, Fedora or openSUSE
(`scripts/release/appimage/name-missing-libraries.sh`). The build of the release files hides both
libraries in turn and requires the message.

## What it saved

Not a figure: a sentence in place of silence. The check took 39 ms, once, in a virtual machine that
translates x64 code.

## What we compared it with

- Carrying libEGL in the AppImage. Such a file must match the computer's graphics driver; a carried
  libwayland already stopped the app on Fedora 45.
- A check inside the app. It would never run.

## What it can miss, and when to go back

A graphics driver that is present but broken. libGLESv2 is not asked for where the app runs without it
(NVIDIA's driver, or the DMABUF renderer switched off). The message is English only. On other systems it names
the files without a command. If it ever stops an app that would have run, remove its line from the
build.

## Where the idea came from

A review of 2.17.13 on Linux. The loader's own list is described in `man ld.so`.

## Commits or pull requests

The commit that adds this file.
