---
title: "Build the first map from your code"
doc_type: guide
status: current
area: product
---

# Build the first map from your code

Here you build the first codebase ontology for your repository: the domains,
capabilities and elements your code implements, and the relations between them.
A coding agent such as Claude Code or Codex reads the code over MCP and
writes the first map. In the app's agent chat its Markdown edits apply at once
and you can undo them; an agent in its own terminal writes under that tool's
rules. Either way each change is a Markdown diff you keep, correct or revert.

## Who does what

Atlas does not turn your code into meaning on its own. The agent reads the
code and writes concepts and relations with evidence as Markdown in the
ontology folder; you review that diff and keep what is right. Building the map
only reads your code. On the **Git** screen, Pull, Discard and Put back do change
files, and each runs only when you press it.

Repository scans give evidence, not answers. `analyze_repo_structure` and
`infer_imports` write nothing. A folder name or an import
line is something the agent observed. It is not yet a domain, a capability or
a dependency.

## Start in the app

The desktop app offers three ways to start.

**Build ontology from code.** On the start card, this button asks you to pick
your code folder. Atlas shows the path of the `atlas` folder it will create
inside that code folder (or reuses an existing one) and waits for you to press
**Create**. It then opens an agent chat with your coding agent, which reads the
code and writes a first map in one run. Its writes go ahead without asking, and
you can undo them; with **Ask before every write** on in Settings, each one asks
first.

**Getting started.** A folder that has no map yet shows its own folders around
the project's name. When a coding agent is ready in the app, press **Build the
map**: the agent reads the project's code and documents and writes the whole map
in one run, without stopping to ask. The folder it is reading lights up, and
**Stop** ends the run; files already written stay. With no agent ready,
**Set up Claude** prepares one, and **Copy prompt for your agent** copies the same request for the agent
you run in your terminal. **Build it yourself** starts with a project you
write by hand.

**Build from code with an API key or a local model.** In the macOS app, the
agent panel beside the map has **Build from code**. It needs a model set up under
**Agent setup** › **Models** and code connected to the folder: keep the folder inside
your project as `atlas/`, or connect the code from the project on the map.
Press it and the agent maps the code in the conversation, using the same tools a
coding agent gets. What the tools read goes to the model you chose. Each change
is listed in the conversation and can be undone.

## What to ask the agent

Keep the first map small. Pick one behavior you want to understand and ask
for that, for example:

```text
Build the first Atlas map of this repository, focused on [one behavior,
such as accepting an order].

Call connection_info first and confirm the ontology folder and the code
repository. Read the list_concepts census and the concepts that already
exist, so you do not add duplicates. Treat the starter files as examples, not as facts.

Read the entry point, its conditions and its failure paths. Propose a small
batch before writing. For each concept give a definition sentence, what it
includes and excludes, the file that implements it, and what you could not
check. For each relation, say why it holds.

Stop so I can correct or approve the batch. Then write only what I
approved and run validate_vault.
```

A handful of concepts is enough for a first pass. Add more when you have
another question to answer.

## Review before saving

A good proposal is specific enough that you can disagree with one claim at a
time. Check each concept and relation:

- **The name says what it does.** A folder or library name alone tells a
  teammate too little.
- **The body has all its parts.** A definition sentence, `## Includes`,
  `## Excludes` and `## Uncertainty`. `validate_vault` warns when one is missing.
- **The evidence points at a file.** A capability or element has a `path` to
  the code. A path that exists does not prove the explanation, so open it.
- **The relation holds.** Ask whether the capability would still work without
  the target. An import alone does not prove a dependency.

Approve only a batch you have actually read, then ask for the next one. Once
the map has settled into shape, the agent can bind the project to the code
folder with `connect_project_source` and record the result with
`finalize_project_meaning`. A successful write still does not mean the meaning
is accepted: read the diff before you commit.

## Reuse CLAUDE.md and AGENTS.md

Your agent instruction files often describe the codebase already. Ask the
agent to run the MCP tool `absorb_document` on one of them. By default it only
returns a plan. With `confirm: true`, it saves policy and rule sections as
`document` concepts and backs up the original file as `.pre-absorb.bak`. It
then rewrites the original as a short pointer file that keeps the sections it
did not absorb. Architecture sections are only proposed, never written
automatically.

Markdown documents without Atlas frontmatter never turn into a map by their
folders. The agent reads them as evidence beside the code.

Next: [Reading the map](/guide/reading-the-map), and later
[Keep the map current as code changes](/guide/growing-vault).
