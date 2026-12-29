# Third-party notices

Ontology Atlas is licensed under the MIT License; see [`LICENSE`](./LICENSE).

This file lists the third-party components behind the released application and the
notices they require. Listing a component here does not place Ontology
Atlas under that component's license — the licenses below bind the component, not
the program that links it.

The license text of every package listed here, together with each NOTICE file a
package publishes, is in
[`public/third-party-licenses.txt`](./public/third-party-licenses.txt). The web
export serves it at `/third-party-licenses.txt`, and the desktop app carries it
beside this file. `pnpm licenses:check` holds every dependency to a permissive or
boundary license, and
[`docs/engineering/third-party-code.md`](./docs/engineering/third-party-code.md)
holds the rules for adding a dependency or adapting third-party code.

Scope: the static web export deployed to GitHub Pages; the macOS `.app` and
Windows installer published on the releases page, which contain the static web
export, the `ontology-atlas` application binary, and
the `ontology-atlas-mcp` sidecar binary; plus the two artifacts that carry the MCP
server on its own — the `.mcpb` bundle attached to each release and the
`ghcr.io/wlsdks/ontology-atlas-mcp` image. Both carry the same Rust program as the
sidecar, built from the `mcp-server` crate, so its crates are the Rust crates below.
A new distributed artifact belongs in this sentence: a notice that under-lists is a
compliance failure.

## Trademarks

Product names that appear in Atlas — Claude Code, Codex, Cursor, Antigravity,
Copilot, GitHub and others — are trademarks of their respective owners. Atlas is
not affiliated with, sponsored by, or endorsed by any of them. It names them only
to say what it interoperates with, which is the accurate way to describe an
integration and the only reason they appear.

Git and the Git logo are either registered trademarks or trademarks of Software
Freedom Conservancy, Inc., corporate home of the Git Project, in the United States
and/or other countries. Atlas runs the `git` a person has installed; it carries
none of Git's code, changes nothing in it, and does not use its logo.

Names are one thing and marks are another. A service's own glyph appears only
where that service's published brand guideline was read and permits monochrome
use to show an integration; every other row falls back to a generic connector
glyph. `docs/features/agents.md` owns that rule and names which services have been
checked. The ACP runtime icons under `public/acp-icons/` are the 16x16 monochrome
SVGs the ACP registry itself publishes for this purpose, committed as received, so no brand
colour enters the application.

CC0 on an icon set waives copyright, not trademark. Do not read a permissive
icon licence as permission to wear a mark.

The inventories at the end are read from the **build graphs** that produce those
artifacts, so they are supersets of what is actually shipped: a proc-macro crate such
as `syn`, or a build-only tool such as `typescript`, is listed without being
distributed. That is deliberate. A notice that under-lists is a compliance failure; one
that over-lists is only noise, and no obligation is created by appearing here.

---

## SQLite (public domain)

The application binary links SQLite for the search index the app keeps in the OS
cache folder, compiled from the amalgamation bundled by the `libsqlite3-sys` crate
(MIT) and reached through `rusqlite` (MIT); both are listed with the Rust crates
below. SQLite itself is dedicated to the public domain by its authors:
<https://sqlite.org/copyright.html>.

## Pretendard (SIL Open Font License 1.1)

The static export ships the subsets of `PretendardVariable` as woff2 font files. Pretendard is
copyright (c) 2021 Kil Hyung-jin, released under the SIL Open Font License 1.1.
Source: <https://github.com/orioncactus/pretendard>.
`src/app/fonts/atlas-rare-letters.woff2` is a modified version under the same license: the letters
the package's subsets leave out, taken from its whole file by
`scripts/design/build-rare-letters-font.py`. It is named Atlas Rare Letters, not Pretendard.

OFL-1.1 requires the license to accompany the font, and the npm package does not
carry the text, so it is reproduced in full below.

<details>
<summary>SIL Open Font License, Version 1.1</summary>

```
Copyright (c) 2021, Kil Hyung-jin (https://github.com/orioncactus/pretendard),
with Reserved Font Name Pretendard.

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://scripts.sil.org/OFL

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

</details>

## JetBrains Mono (SIL Open Font License 1.1)

The app and the website ship the Latin file of `JetBrains Mono` as a woff2 font, from the
`@fontsource-variable/jetbrains-mono` package. JetBrains Mono is copyright 2020 The
JetBrains Mono Project Authors, released under the SIL Open Font License 1.1.
Source: <https://github.com/JetBrains/JetBrainsMono>.

<details>
<summary>SIL Open Font License, Version 1.1</summary>

```
Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono) JetBrainsMono-Italic[wght].ttf: Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

</details>

## D2Coding (SIL Open Font License 1.1)

The app ships `D2Coding-Regular.woff2` and `D2Coding-Bold.woff2` under
`src/features/terminal/ui/fonts/` and draws Korean in its terminals with them. They are the
unchanged web fonts of NAVER's D2Coding and keep that name; the page only scales the letters.
Source: <https://github.com/naver/d2codingfont>.

<details>
<summary>SIL Open Font License, Version 1.1</summary>

```
Copyright (c) 2015, NAVER Corporation (https://www.navercorp.com),
with Reserved Font Name D2Coding.

Copyright (c) 2015, NAVER Corporation (https://www.navercorp.com),
with Reserved Font Name D2Coding-Bold.

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://openfontlicense.org


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

</details>

## Mozilla Public License 2.0 components

The application binary links these Rust crates, which are licensed under MPL-2.0:
`colored`, `cssparser`, `cssparser-macros`, `dtoa-short`, `option-ext`, `selectors`.

None of them were modified. MPL-2.0 is a file-level license: it requires that the
source of the covered files stays available, which it does at the crates' published
repositories reachable from <https://crates.io>. It places no condition on the rest
of this application.

## Apache License 2.0 components

Several dependencies are licensed under the Apache License 2.0, which requires that
any NOTICE file distributed by those projects be passed along. Every NOTICE file a
listed package publishes is reproduced, after its license text, in
`public/third-party-licenses.txt`. The Apache License 2.0 text is available at
<https://www.apache.org/licenses/LICENSE-2.0>.

## Dual-licensed components

Where a dependency offers a choice of licenses, Ontology Atlas takes the permissive
option. For `r-efi`, offered as `MIT OR Apache-2.0 OR LGPL-2.1-or-later`, the MIT
option is elected, so no LGPL obligation arises from that crate. Every other choice
is made the same way, and `public/third-party-licenses.txt` reproduces the license
each package is used under.

---

# Dependency inventory

Generated by `pnpm notice:build`. Do not edit below this line by hand.

## Rust crates (688)

In the Cargo dependency graph of the `ontology-atlas` application binary and the
`ontology-atlas-mcp` sidecar, including build and proc-macro crates that are not
linked into a shipped binary.

### (Apache-2.0 OR MIT) AND BSD-3-Clause (1)

`encoding_rs`

### (MIT OR Apache-2.0) AND Unicode-3.0 (1)

`unicode-ident`

### 0BSD OR Apache-2.0 OR MIT (1)

`adler2`

### Apache-2.0 (17)

`bitcannon`, `borsh-derive`, `ciborium`, `ciborium-io`, `ciborium-ll`, `esaxx-rs`, `gethostname`, `insta`, `safetensors`, `similar`, `spm_precompiled`, `sync_wrapper`, `tao`, `tk-convert`, `tk-encode`, `tk-serialize`, `tokenizers`

### Apache-2.0 AND ISC (1)

`ring`

### Apache-2.0 AND MIT (1)

`dpi`

### Apache-2.0 OR Apache-2.0 WITH LLVM-exception OR MIT (5)

`linux-raw-sys`, `rustix`, `wasi`, `wasip2`, `wit-bindgen`

### Apache-2.0 OR BSD-2-Clause OR MIT (2)

`zerocopy`, `zerocopy-derive`

### Apache-2.0 OR BSD-3-Clause OR MIT (2)

`num_enum`, `num_enum_derive`

### Apache-2.0 OR BSL-1.0 (2)

`ryu`, `ryu-js`

### Apache-2.0 OR CC0-1.0 OR MIT-0 (2)

`constant_time_eq`, `dunce`

### Apache-2.0 OR ISC OR MIT (3)

`hyper-rustls`, `rustls`, `rustls-native-certs`

### Apache-2.0 OR LGPL-2.1-or-later OR MIT (1)

`r-efi`

### Apache-2.0 OR MIT (381)

`accelerate-src`, `aes`, `ahash`, `allocator-api2`, `android_log-sys`, `android_logger`, `android_system_properties`, `anes`, `anstyle`, `anyhow`, `apple-native-keyring-store`, `arbitrary-chunks`, `arraydeque`, `arrayvec`, `async-broadcast`, `async-channel`, `async-executor`, `async-io`, `async-lock`, `async-process`, `async-recursion`, `async-signal`, `async-task`, `async-trait`, `atomic-waker`, `autocfg`, `base64`, `bit-set`, `bit-vec`, `bitflags`, `block-buffer`, `block-padding`, `block-pseudorand`, `blocking`, `borsh`, `bumpalo`, `camino`, `candle-core`, `candle-metal-kernels`, `candle-nn`, `candle-transformers`, `cargo-platform`, `cargo_toml`, `cast`, `cbc`, `cc`, `cesu8`, `cfg-expr`, `cfg-if`, `chacha20`, `chiapos-chacha8`, `cipher`, `clap`, `clap_builder`, `clap_lex`, `cmake`, `cmov`, `concurrent-queue`, `const-oid`, `const-random`, `const-random-macro`, `cookie`, `core-foundation`, `core-foundation-sys`, `core-graphics`, `core-graphics-types`, `core_detect`, `cpubits`, `cpufeatures`, `crc32fast`, `criterion`, `criterion-plot`, `crossbeam-channel`, `crossbeam-deque`, `crossbeam-epoch`, `crossbeam-utils`, `crypto-common`, `ctor`, `ctutils`, `daachorse`, `dary_heap`, `dbus`, `deranged`, `derive_builder`, `derive_builder_core`, `derive_builder_macro`, `digest`, `dirs`, `dirs-sys`, `displaydoc`, `dlv-list`, `downcast-rs`, `dtoa`, `dyn-clone`, `either`, `embed_plist`, `encode_unicode`, `enum-as-inner`, `enumflags2`, `enumflags2_derive`, `env_filter`, `equivalent`, `erased-serde`, `errno`, `event-listener`, `event-listener-strategy`, `fallible-iterator`, `fallible-streaming-iterator`, `fastrand`, `fdeflate`, `field-offset`, `file-id`, `filetime`, `find-msvc-tools`, `flate2`, `fnv`, `foreign-types`, `foreign-types-macros`, `foreign-types-shared`, `form_urlencoded`, `futures-channel`, `futures-core`, `futures-executor`, `futures-io`, `futures-lite`, `futures-macro`, `futures-sink`, `futures-task`, `futures-util`, `fxhash`, `getrandom`, `glob`, `global-hotkey`, `half`, `hashbrown`, `hashlink`, `heck`, `hermit-abi`, `hex`, `hkdf`, `hmac`, `html5ever`, `http`, `httparse`, `hybrid-array`, `ident_case`, `idna`, `idna_adapter`, `indexmap`, `inout`, `ipnet`, `itertools`, `itoa`, `jni`, `jni-macros`, `jni-sys`, `jni-sys-macros`, `jobserver`, `js-sys`, `json-patch`, `jsonptr`, `keyboard-types`, `keyring-core`, `libappindicator`, `libappindicator-sys`, `libc`, `libdbus-sys`, `link-section`, `lock_api`, `log`, `mac-notification-sys`, `markup5ever`, `mem_dbg`, `mem_dbg-derive`, `memmap2`, `mime`, `minimal-lexical`, `monostate`, `monostate-impl`, `muda`, `multiversion_no_op`, `ndk`, `ndk-context`, `ndk-sys`, `notify-debouncer-full`, `notify-rust`, `notify-types`, `num`, `num-bigint`, `num-complex`, `num-conv`, `num-integer`, `num-iter`, `num-rational`, `num-traits`, `num_cpus`, `num_threads`, `once_cell`, `openssl-probe`, `ordered-stream`, `osakit`, `parking`, `parking_lot`, `parking_lot_core`, `partition`, `paste`, `pastey`, `percent-encoding`, `pin-project-lite`, `piper`, `pkg-config`, `png`, `polling`, `pollster`, `powerfmt`, `ppv-lite86`, `proc-macro-crate`, `proc-macro2`, `proptest`, `quick-error`, `quote`, `rand`, `rand_chacha`, `rand_core`, `rand_distr`, `rand_xorshift`, `rayon`, `rayon-cond`, `rayon-core`, `rdst`, `regex`, `regex-automata`, `regex-syntax`, `reqwest`, `rustc-hash`, `rustc_version`, `rustls-pki-types`, `rustls-platform-verifier`, `rustls-platform-verifier-android`, `rustversion`, `rusty-fork`, `saphyr`, `saphyr-parser`, `scoped-tls`, `scopeguard`, `secret-service`, `security-framework`, `security-framework-sys`, `semver`, `seq-macro`, `serde`, `serde-untagged`, `serde_core`, `serde_derive`, `serde_derive_internals`, `serde_json`, `serde_plain`, `serde_repr`, `serde_spanned`, `serde_with`, `serde_with_macros`, `serialize-to-javascript`, `serialize-to-javascript-impl`, `servo_arc`, `sha2`, `shlex`, `signal-hook-registry`, `simd_cesu8`, `simdutf8`, `siphasher`, `smallvec`, `socket2`, `stable_deref_trait`, `static_assertions`, `streaming-iterator`, `string_cache`, `string_cache_codegen`, `swift-rs`, `syn`, `system-deps`, `tao-macros`, `tar`, `tauri`, `tauri-build`, `tauri-codegen`, `tauri-macros`, `tauri-plugin`, `tauri-plugin-deep-link`, `tauri-plugin-global-shortcut`, `tauri-plugin-log`, `tauri-plugin-notification`, `tauri-plugin-opener`, `tauri-plugin-process`, `tauri-plugin-single-instance`, `tauri-plugin-updater`, `tauri-plugin-window-state`, `tauri-runtime`, `tauri-runtime-wry`, `tauri-utils`, `tauri-winrt-notification`, `tempfile`, `tendril`, `thiserror`, `thiserror-impl`, `tikv-jemalloc-sys`, `tikv-jemallocator`, `time`, `time-core`, `time-macros`, `tinytemplate`, `tokio-rustls`, `toml`, `toml_datetime`, `toml_edit`, `toml_parser`, `toml_writer`, `tray-icon`, `typed-path`, `typeid`, `typenum`, `unarray`, `unicase`, `unicode-normalization`, `unicode-normalization-alignments`, `unicode-segmentation`, `unicode-width`, `unicode_categories`, `url`, `utf16_iter`, `utf8_iter`, `utf_types`, `uuid`, `vcpkg`, `version_check`, `vte`, `wait-timeout`, `wasm-bindgen`, `wasm-bindgen-futures`, `wasm-bindgen-macro`, `wasm-bindgen-macro-support`, `wasm-bindgen-shared`, `wasm-streams`, `web-sys`, `web-time`, `web_atoms`, `winapi`, `winapi-i686-pc-windows-gnu`, `winapi-x86_64-pc-windows-gnu`, `window-vibrancy`, `windows`, `windows-collections`, `windows-core`, `windows-future`, `windows-implement`, `windows-interface`, `windows-link`, `windows-native-keyring-store`, `windows-numerics`, `windows-registry`, `windows-result`, `windows-strings`, `windows-sys`, `windows-targets`, `windows-threading`, `windows-version`, `windows_aarch64_gnullvm`, `windows_aarch64_msvc`, `windows_i686_gnu`, `windows_i686_gnullvm`, `windows_i686_msvc`, `windows_x86_64_gnu`, `windows_x86_64_gnullvm`, `windows_x86_64_msvc`, `write16`, `wry`, `x11rb`, `x11rb-protocol`, `xattr`, `zbus-secret-service-keyring-store`, `zeroize`, `zeroize_derive`

### Apache-2.0 OR MIT OR Zlib (33)

`bytemuck`, `bytemuck_derive`, `dispatch2`, `macro_rules_attribute`, `macro_rules_attribute-proc_macro`, `miniz_oxide`, `objc2-app-kit`, `objc2-application-services`, `objc2-cloud-kit`, `objc2-core-data`, `objc2-core-foundation`, `objc2-core-graphics`, `objc2-core-image`, `objc2-core-location`, `objc2-core-services`, `objc2-core-text`, `objc2-exception-helper`, `objc2-io-surface`, `objc2-metal`, `objc2-osa-kit`, `objc2-quartz-core`, `objc2-security`, `objc2-service-management`, `objc2-ui-kit`, `objc2-uniform-type-identifiers`, `objc2-user-notifications`, `objc2-vision`, `objc2-web-kit`, `raw-window-handle`, `static_vcruntime`, `tinyvec`, `wide`, `xkeysym`

### Apache-2.0 WITH LLVM-exception (1)

`target-lexicon`

### BSD-3-Clause (3)

`alloc-no-stdlib`, `alloc-stdlib`, `subtle`

### BSD-3-Clause AND MIT (1)

`brotli`

### BSD-3-Clause OR MIT (1)

`brotli-decompressor`

### BSL-1.0 (1)

`xxhash-rust`

### CC0-1.0 (2)

`notify`, `tiny-keccak`

### CDLA-Permissive-2.0 (1)

`webpki-root-certs`

### ISC (5)

`inotify`, `inotify-sys`, `libloading`, `rustls-webpki`, `untrusted`

### ISC AND (Apache-2.0 OR ISC) (1)

`aws-lc-rs`

### ISC OR ISC OR ISC AND (Apache-2.0 OR ISC) AND Apache-2.0 AND MIT AND BSD-3-Clause AND (Apache-2.0 OR MIT) AND (Apache-2.0 OR MIT-0) (1)

`aws-lc-sys`

### MIT (180)

`atk`, `atk-sys`, `bitvec`, `block2`, `bytes`, `cairo-rs`, `cairo-sys-rs`, `cargo_metadata`, `castaway`, `cfb`, `cfg_aliases`, `combine`, `compact_str`, `console`, `crunchy`, `darling`, `darling_core`, `darling_macro`, `derive_more`, `derive_more-impl`, `dlib`, `dlopen2`, `dlopen2_derive`, `dom_query`, `dyn-stack`, `dyn-stack-macros`, `embed-resource`, `endi`, `fancy-regex`, `fern`, `float8`, `funty`, `gdk`, `gdk-pixbuf`, `gdk-pixbuf-sys`, `gdk-sys`, `gdkwayland-sys`, `gdkx11`, `gdkx11-sys`, `gemm`, `gemm-c32`, `gemm-c64`, `gemm-common`, `gemm-f16`, `gemm-f32`, `gemm-f64`, `gio`, `gio-sys`, `glib`, `glib-macros`, `glib-sys`, `gobject-sys`, `gtk`, `gtk-sys`, `gtk3-macros`, `hifijson`, `http-body`, `http-body-util`, `hyper`, `hyper-util`, `ico`, `infer`, `is-docker`, `is-terminal`, `is-wsl`, `javascriptcore-rs`, `javascriptcore-rs-sys`, `kqueue`, `kqueue-sys`, `libm`, `libredox`, `libsqlite3-sys`, `memoffset`, `minisign-verify`, `mio`, `new_debug_unreachable`, `nix`, `nom`, `objc2`, `objc2-encode`, `objc2-foundation`, `oorandom`, `open`, `ordered-float`, `ordered-multimap`, `pango`, `pango-sys`, `phf`, `phf_codegen`, `phf_generator`, `phf_macros`, `phf_shared`, `plist`, `plotters`, `plotters-backend`, `plotters-svg`, `precomputed-hash`, `prefetch-index`, `ptr_hash`, `pulldown-cmark`, `pulp`, `pulp-wasm-simd-flag`, `quick-xml`, `quiet-hand`, `radium`, `raw-cpuid`, `reborrow`, `redox_syscall`, `redox_users`, `rfd`, `rusqlite`, `rust-ini`, `schannel`, `schemars`, `schemars_derive`, `simd-adler32`, `slab`, `soup3`, `soup3-sys`, `strsim`, `synstructure`, `sysctl`, `tap`, `tauri-winres`, `tokio`, `tokio-util`, `tower`, `tower-http`, `tower-layer`, `tower-service`, `tracing`, `tracing-attributes`, `tracing-core`, `tree-sitter`, `tree-sitter-go`, `tree-sitter-java`, `tree-sitter-javascript`, `tree-sitter-kotlin-ng`, `tree-sitter-language`, `tree-sitter-python`, `tree-sitter-rust`, `tree-sitter-typescript`, `try-lock`, `ts-rs`, `ts-rs-macros`, `uds_windows`, `urlpattern`, `version-compare`, `voracious_radix_sort`, `vswhom`, `vswhom-sys`, `vt100`, `want`, `wayland-backend`, `wayland-client`, `wayland-protocols`, `wayland-scanner`, `wayland-sys`, `webkit2gtk`, `webkit2gtk-sys`, `webview2-com`, `webview2-com-macros`, `webview2-com-sys`, `winnow`, `winreg`, `wyz`, `x11`, `x11-dl`, `zbus`, `zbus_macros`, `zbus_names`, `zbus_utils`, `zcheapstr`, `zip`, `zmij`, `zocket`, `zruntime`, `zvariant`, `zvariant_derive`, `zvariant_utils`

### MIT OR Unlicense (7)

`aho-corasick`, `byteorder`, `memchr`, `same-file`, `termcolor`, `walkdir`, `winapi-util`

### MPL-2.0 (6)

`colored`, `cssparser`, `cssparser-macros`, `dtoa-short`, `option-ext`, `selectors`

### Unicode-3.0 (22)

`icu_collator`, `icu_collator_data`, `icu_collections`, `icu_locale_core`, `icu_locale_fallback`, `icu_locale_fallback_data`, `icu_normalizer`, `icu_normalizer_data`, `icu_properties`, `icu_properties_data`, `icu_provider`, `litemap`, `potential_utf`, `tinystr`, `writeable`, `yoke`, `yoke-derive`, `zerofrom`, `zerofrom-derive`, `zerotrie`, `zerovec`, `zerovec-derive`

### Zlib (3)

`foldhash`, `nanorand`, `zlib-rs`

## npm packages (180)

Present in the production dependency tree that builds the static web export.
Platform-specific native build tools, which differ per build machine and never
ship, are held to the license policy but not listed.

### 0BSD (1)

`tslib`

### Apache-2.0 (1)

`class-variance-authority`

### Apache-2.0 OR MIT (3)

`@tauri-apps/api`, `@tauri-apps/plugin-process`, `@tauri-apps/plugin-updater`

### BSD-3-Clause (1)

`intl-messageformat`

### ISC (3)

`@ungap/structured-clone`, `lucide-react`, `yaml`

### MIT (168)

`@eloqnt/icu-minify`, `@floating-ui/core`, `@floating-ui/dom`, `@floating-ui/react-dom`, `@floating-ui/utils`, `@formatjs/fast-memoize`, `@formatjs/icu-messageformat-parser`, `@formatjs/icu-skeleton-parser`, `@radix-ui/react-arrow`, `@radix-ui/react-compose-refs`, `@radix-ui/react-context`, `@radix-ui/react-dialog`, `@radix-ui/react-dismissable-layer`, `@radix-ui/react-focus-guards`, `@radix-ui/react-focus-scope`, `@radix-ui/react-id`, `@radix-ui/react-popper`, `@radix-ui/react-portal`, `@radix-ui/react-presence`, `@radix-ui/react-primitive`, `@radix-ui/react-slot`, `@radix-ui/react-tooltip`, `@radix-ui/react-use-callback-ref`, `@radix-ui/react-use-controllable-state`, `@radix-ui/react-use-effect-event`, `@radix-ui/react-use-layout-effect`, `@radix-ui/react-use-size`, `@radix-ui/react-visually-hidden`, `@radix-ui/utils`, `@schummar/icu-type-parser`, `@tanstack/history`, `@tanstack/react-router`, `@tanstack/react-store`, `@tanstack/react-virtual`, `@tanstack/router-core`, `@tanstack/store`, `@tanstack/virtual-core`, `@types/debug`, `@types/estree`, `@types/estree-jsx`, `@types/hast`, `@types/mdast`, `@types/ms`, `@types/react`, `@types/react-dom`, `@types/unist`, `@xterm/addon-fit`, `@xterm/addon-search`, `@xterm/addon-unicode11`, `@xterm/addon-web-links`, `@xterm/addon-webgl`, `@xterm/xterm`, `bail`, `ccount`, `character-entities`, `character-entities-html4`, `character-entities-legacy`, `character-reference-invalid`, `clsx`, `cmdk`, `comma-separated-tokens`, `cookie-es`, `csstype`, `debug`, `decode-named-character-reference`, `dequal`, `detect-node-es`, `devlop`, `escape-string-regexp`, `estree-util-is-identifier-name`, `extend`, `framer-motion`, `get-nonce`, `hast-util-to-jsx-runtime`, `hast-util-whitespace`, `html-url-attributes`, `inline-style-parser`, `is-alphabetical`, `is-alphanumerical`, `is-decimal`, `is-hexadecimal`, `is-plain-obj`, `longest-streak`, `markdown-table`, `mdast-util-find-and-replace`, `mdast-util-from-markdown`, `mdast-util-gfm`, `mdast-util-gfm-autolink-literal`, `mdast-util-gfm-footnote`, `mdast-util-gfm-strikethrough`, `mdast-util-gfm-table`, `mdast-util-gfm-task-list-item`, `mdast-util-mdx-expression`, `mdast-util-mdx-jsx`, `mdast-util-mdxjs-esm`, `mdast-util-phrasing`, `mdast-util-to-hast`, `mdast-util-to-markdown`, `mdast-util-to-string`, `micromark`, `micromark-core-commonmark`, `micromark-extension-gfm`, `micromark-extension-gfm-autolink-literal`, `micromark-extension-gfm-footnote`, `micromark-extension-gfm-strikethrough`, `micromark-extension-gfm-table`, `micromark-extension-gfm-tagfilter`, `micromark-extension-gfm-task-list-item`, `micromark-factory-destination`, `micromark-factory-label`, `micromark-factory-space`, `micromark-factory-title`, `micromark-factory-whitespace`, `micromark-util-character`, `micromark-util-chunked`, `micromark-util-classify-character`, `micromark-util-combine-extensions`, `micromark-util-decode-numeric-character-reference`, `micromark-util-decode-string`, `micromark-util-edit-map`, `micromark-util-encode`, `micromark-util-html-tag-name`, `micromark-util-normalize-identifier`, `micromark-util-resolve-all`, `micromark-util-sanitize-uri`, `micromark-util-subtokenize`, `micromark-util-symbol`, `micromark-util-types`, `motion-dom`, `motion-utils`, `ms`, `parse-entities`, `property-information`, `react`, `react-dom`, `react-markdown`, `react-remove-scroll`, `react-remove-scroll-bar`, `react-style-singleton`, `remark-gfm`, `remark-parse`, `remark-rehype`, `remark-stringify`, `scheduler`, `seroval`, `seroval-plugins`, `sonner`, `space-separated-tokens`, `stringify-entities`, `style-to-object`, `tailwind-merge`, `three`, `trim-lines`, `trough`, `unified`, `unist-util-is`, `unist-util-position`, `unist-util-stringify-position`, `unist-util-visit`, `unist-util-visit-parents`, `use-callback-ref`, `use-intl`, `use-sidecar`, `use-sync-external-store`, `vfile`, `vfile-message`, `zod`, `zwitch`

### OFL-1.1 (2)

`@fontsource-variable/jetbrains-mono`, `pretendard`

### Unlicense (1)

`isbot`

## Adapted code (4)

- `src-tauri/crates/map-layout/src/force_atlas2.rs`: adapted from <https://github.com/graphology/graphology/tree/master/src/layout-forceatlas2> under MIT, © Guillaume Plique
- `src-tauri/crates/name-match/src/desk/js_log.rs`: adapted from <https://github.com/v8/v8/blob/main/src/base/ieee754.cc> under BSD-3-Clause, © the V8 project authors
- `src/widgets/ontology-map/interaction/drag-relaxation/force-atlas2.ts`: adapted from <https://github.com/graphology/graphology/tree/master/src/layout-forceatlas2> under MIT, © Guillaume Plique
- `src/widgets/organization-map/lib/type-glyph-paths.ts`: adapted from <https://github.com/lucide-icons/lucide> under ISC, © Lucide Contributors

