---
title: "HTTPS calls agree keys a quantum computer cannot read later"
doc_type: improvement
status: current
area: desktop
date: 2026-12-21
result: "every HTTPS call now offers a hybrid post-quantum key exchange; the app's program grew 1.39 MiB (3.2 %)"
---

# HTTPS calls agree keys a quantum computer cannot read later

## The problem

The app's HTTPS calls (a model the person connected, the update check, a package download) agreed
their keys with the classic exchange only. Traffic recorded today can be decrypted once a large
quantum computer exists, and a question sent to a model can carry the person's notes. The library
behind those calls, `ring`, has no post-quantum exchange, and rustls 0.23.48 marks it deprecated
for that reason.

## What we did

The app links rustls's default provider, aws-lc-rs, and installs it once as it starts. The updater
plugin no longer links `ring` as a second provider: its `rustls-tls` feature is off, and its HTTPS
comes from the feature the app already names on the shared HTTP library. One test listens on a
local port, lets the client begin a handshake and reads the first record: it must name the
X25519MLKEM768 group and be large enough to hold that key.

## What it saved

Nothing in time or memory; it removes a risk. Measured on 2026-12-21, release build, macOS on
Apple silicon: the program is 46,465,904 bytes against 45,006,368 with `ring` (1.39 MiB more);
the new C library builds in 7.7 s from clean. With the old provider the test fails.

## What we compared it with

Keeping both providers (the plugin's feature on, the app installing aws-lc-rs first): 46,896,144
bytes, with `ring` linked and never used. Staying on `ring` behind an `expect(deprecated)`.

## What it can miss, and when to go back

A server that does not offer the hybrid group falls back to the classic one. The updater's HTTPS
now depends on the app's own feature choice; the test above fails if TLS leaves the HTTP library.
On Windows the C library uses prebuilt assembly; go back if a release build there needs NASM.

## Where the idea came from

The rustls documentation, [crate features and providers](https://docs.rs/rustls/latest/rustls/),
and the aws-lc-rs [build requirements](https://aws.github.io/aws-lc-rs/requirements/index.html),
both read on 2026-12-21.

## Commits or pull requests

The commit that adds this file.
