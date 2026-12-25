---
title: "The page names a folder, and only its permission opens it"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured; a command can no longer forget to ask for permission"
---

# The page names a folder, and only its permission opens it

## The problem

A person chooses the folders Atlas may read. The page sent a folder and a file name with each question,
and every command had to remember to check them. Nothing noticed a command that forgot. On Windows some
looked at a path before they checked it, a security fault of the class use before permission.

At start, before the permissions were read, a question was answered "not granted", which no reload
corrects.

## What we did

The page now sends the name of a folder and nothing else. In Rust that name is a type whose text no
other code can read. Its only way out is the list of permissions, which gives back a folder that may be
opened (`src-tauri/crates/granted-vault/src/asked_vault.rs`). The file is chosen in Rust. Before the list is read, the
answer is "starting".

## What it saved

Not measured. In the sketch, four ways to go around the permission did not compile, and the right way
did. Two others compiled and were then closed.

## What we compared it with

A check in each command, as before, or one check in front of all of them. Neither is noticed when it is
missing.

## What it can miss, and when to go back

The review changed four rules after the first build. The most telling: the size of a log was asked after
it was read, so a log that was cut and grew back in between passed as whole.

It holds for commands that have moved; older ones still check for themselves. The agents' own server
takes a folder by any path.

No network drive was tried by hand. The Windows part first ran in CI.

## Where the idea came from

Our own design. The type is a form of a common practice: a value that can only be made by its check.

## Commits or pull requests

Pull request #5056, which contains the closed #5032 and was not merged when this was written:
`105cb91503`, `fd143463b4`, `e1f4a3428c`, `11eb58c386`. Slice S28c.
