---
title: "What is Ontology Atlas?"
doc_type: guide
status: current
area: product
---

# What is Ontology Atlas?

Ontology Atlas is a desktop app for work you hand to AI agents. You type a task,
and Atlas starts Claude Code in a branch and folder of its own. When it stops,
the agent's own report stands above the files it changed.

You and your agents also keep a map of your code, or of a client's teams and
systems when you work inside their company, as Markdown files in a folder on
your computer. Each dependency on the map can say why it is there. Tasks work
without a map.

A **Code** folder holds a map of what your code builds and why; Claude Code,
Codex, Cursor and Antigravity read and update it over MCP (Model Context
Protocol). An **FDE** folder holds a map of how a customer's organization runs,
read from your notes and their documents. You see either as a map on screen.

This guide explains what that means, how to start, and how to keep the map
accurate while agents change the code.

## Hand over a task and read what came of it

Open **Work**, type a task and press **Start**. Atlas makes a branch and a folder
beside your repository and starts the Claude Code on your computer there, with
your own settings and sign-in. The files you have open stay as they are.

- **Several tasks at once.** One list says what each agent does now. A task that
  needs you turns amber and moves to the top with the command it wants to run.
- **The report.** When the agent stops, it says what it left out, what it did not
  check and what it decided for you. Atlas asks for this report and shows it; it
  does not check that the report is right.
- **The changed files.** They stand under the part of the map they belong to, or
  under their folder, and a line says when another task changed the same part.

Tasks and the chat run on macOS and Linux
([where it runs](#where-it-runs)). The feature page for
[Work](https://github.com/wlsdks/ontology-atlas/blob/main/docs/features/work-status.md)
has every detail.

## The problem the map solves

Coding agents change code faster than a team can read it. After a few weeks of
handing work to agents, simple questions get hard to answer. Which part of the
product does this file serve? What depends on it? What did the last change
touch? The agent's own summary of its work is a claim, not independent evidence.

Atlas keeps the answers next to the code:

- **What each part is for.** A domain such as "Orders", a capability such as
  "Check out a cart", and the implementation elements that realize it.
- **Where it lives.** A concept can name the source path that implements it.
- **What depends on what.** Relations are written down, with a one-line reason
  where it matters.
- **What nobody knows yet.** A missing relation is shown as unknown, never as
  "safe".

## What you see on the map

One concept is one Markdown file. At the top of the file is a short info
block, called frontmatter: a few lines of YAML with the concept's `kind`,
`title` and relations. The concept becomes a point on the map, and its relations
become lines. Select a concept and the map lights up what it depends on and what
uses it, and a panel names each one.

The map shows the same concepts in two views: **Flat** and **Neural**. Its View
menu also opens **Domains**, one project arranged by domain.
Other screens in the app read the same folder, among them **Wiki** (source
documents and wiki pages), **Harness** (what an agent reads in your
repository and what checks its work), **Review** (what to recheck after an
agent's work, and merged changes), **Git**, **Needs you** (what only you
can decide) and **Work** (hand a task to an agent, and see
which agent works where).

## For a customer's organization (FDE)

An FDE folder maps a customer's organization from your notes and their
documents. Every record keeps whether it was written, said or seen, when, and
the exact words. See
[Map a customer's organization (FDE)](/guide/organization-folder) for how to
start one.

## Who uses it

- **You**, to understand the system, check the evidence behind a concept, and
  correct or reject what an agent wrote. Every change is a Markdown diff you
  review in Git like code.
- **Your coding agent**, to read the concepts, code paths and open questions a
  task touches before it starts, and to propose updates after it changes the
  code. The agent starts the Atlas MCP server on your computer, so the app does
  not need to be open.

## Where it runs

- **macOS app** (Apple Silicon): everything in this guide. Signed and notarized,
  with the MCP server inside the app.
- **Windows x64 beta**: unsigned. It has the map, Review and Git, and your agent
  reaches the map over MCP. Tasks and the chat do not run there.
- **Website**: ontologyatlas.com introduces Atlas and hands over the app. It
  opens no folder, registers no agent and stores no keys.
- **Linux x64**: a `.deb`, an `.rpm` and an AppImage, with tasks, the chat and
  the map. The status in the menu bar is on macOS only.
- **Intel Mac**: there is no app. Run the MCP server from a source
  checkout
  ([Connect a coding agent](/guide/connect-agent)).

There is no account, no Atlas server and no telemetry. Your folder stays plain
Markdown on your disk ([Data, privacy and safety](/guide/trust)).

## When it helps, and when it does not

It helps when you hand over several tasks and lose track of which one waits, when
the codebase is too large to hold in your head, when you paste the same
background into every agent session, or when you need to see what a change may
affect before you accept it.

The map adds little to a project of a few files, or when you only need code
structure: search and a language server answer that faster. A line on the map
is a declared relation, not proof of runtime behavior. And Atlas is early: its
own benchmark has not yet shown that agents give better answers with it
([the measurement](https://github.com/wlsdks/ontology-atlas/blob/main/docs/benchmark/README.md#current-measurement-status)).

## Read next

1. [What is an ontology?](/guide/what-is-an-ontology): the idea behind the map,
   in general and for a codebase.
2. [Atlas compared with code graphs, wikis, note apps and
   CLAUDE.md](/guide/atlas-compared): what Atlas holds that those tools do
   not, and when they are the better choice.
3. [Getting started](/guide/first-five-minutes): download the app, then open or
   create your ontology folder.
4. [Connect a coding agent](/guide/connect-agent): let Claude Code, Codex or
   Cursor read the map over MCP.
5. [Build the first map from your code](/guide/from-your-repo): let the agent
   draft the first concepts, and review them.
