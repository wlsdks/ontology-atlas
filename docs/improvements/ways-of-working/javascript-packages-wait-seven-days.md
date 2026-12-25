---
title: "A new version of a JavaScript package waited seven days before we took it"
doc_type: improvement
status: historical
area: process
date: 2026-11-19
result: "not measured; in use for a month, dropped because an official release is to be used at once"
---

# A new version of a JavaScript package waited seven days before we took it

## The problem

A release made from a stolen publishing account is usually found and pulled within days. Any
install that resolved a new version could take such a release on the day it appeared.

## What we did

From 2026-11-19, `minimumReleaseAge: 10080` in `pnpm-workspace.yaml` made pnpm, the JavaScript
package tool, refuse a version published less than seven days ago. Versions already locked when the
setting arrived needed exact excludes, and an urgent security fix needed one too. On 2026-12-21 the
owner decided that an official release may be used at once: a version published less than seven
days ago is no reason to hold an update back. The setting and its excludes were removed the same
day. Official still means stable: no pre-release, no release candidate.

## What it saved

Not measured: no record names a bad release it stopped. It did hold updates back: `vite` stayed on
8.3.8 because 8.4.0 was younger than a week, and on 2026-12-21 a refresh without the wait took 243
newer versions, 92 of them published in the seven days before, among them TypeScript 7.1.2,
Playwright 1.66.1 and the Radix dialog and tooltip releases.

## What we compared it with

The commit names no alternative.

## What it can miss, and when to go back

Without the wait, a bad release that is found and pulled within a week can reach the lockfile if an
update runs in that week. What remains: the committed lockfile with `--frozen-lockfile` in CI, the
trust policy that refuses a release with less publishing evidence than the one before, the refusal
of dependencies from Git or a URL, and `pnpm audit` with the hourly checks of `main` and before every release
(`SECURITY.md`, Dependency installs).

## Where the idea came from

The pnpm settings reference, [minimumReleaseAge](https://pnpm.io/settings#minimumreleaseage).

## Commits or pull requests

Commit `7dcbb49911` added the setting and `eb8e04e312` its excludes; the commit that removes it
carries the owner's reason. The counts above come from the registry's publish dates of the versions
the 2026-12-21 refresh locked.
