---
uid: 13a4f669-cc21-4435-9a40-fbb183e6a105
slug: elements/source-declaration-outline
kind: element
title: Source declaration outline
display_en: Source declaration outline
display_ko: 소스 선언 목차
domain: domains/code-evidence
path: src-tauri/crates/source-reads/src/file_outline.rs
created_by: "agent:claude-code"
---

Lists a file's declarations with the line each one starts at, so the next bounded read lands on the range that answers the question instead of the head of a long file.

## Includes
- Declarations with their line numbers and a shortened signature: from the syntax tree for the languages `source-scan` parses (`src-tauri/crates/source-scan/src/source_outline.rs`), from headings for Markdown, and from a line scan for Ruby, C# and PHP. A language with none of these says `unknown`, never "no declarations".
- PHP's scan lists `class`, `interface`, `trait` and `enum`, and named functions: a method when indented, a function at the margin; a closure names nothing and is skipped (`src-tauri/crates/source-reads/src/file_outline.rs`, `php_declarations`).
- C#'s scan lists types and members whichever way a body is written: a brace on the header's line or the next, one expression, or none in an interface; parameters are followed over at most 40 lines (`csharp_declarations`).
- The line a declaration ends on, from a syntax tree; a line scan does not see it, and a symbol read then ends before the next declaration.
- A ceiling of 400 declarations per file, with the truncation said out loud rather than silently dropped.

## Excludes
- Claiming what a declaration does; this is a table of contents, never a reading of behaviour.
- Opening a file itself, and proving absence: a declaration it misses is not evidence there is none.

## Uncertainty
- Read on 2026-11-29: the headers of `src-tauri/crates/source-reads/src/file_outline.rs` and `src-tauri/crates/source-scan/src/source_outline.rs`, and `OUTLINE_DECLARATION_LIMIT` (400). Read on 2026-12-13: the PHP scanner, and on 2026-12-26 the C# one. The other per-language rules were not read, so which declaration shapes each of them matches is unverified here.