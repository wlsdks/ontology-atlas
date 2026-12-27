---
title: "Getting started"
doc_type: guide
status: current
area: product
---

# Getting started

Start here to hand Claude Code its first task in Atlas, then to get your own
ontology folder onto the map and let your coding agent read it. You do this in
the desktop app.

## Get the app

Download it from [ontologyatlas.com](https://ontologyatlas.com/en/download/).
The macOS build is for Apple Silicon and is signed and notarized. The Windows x64
build is an unsigned beta, so SmartScreen may warn before it runs.

The app reads your folder in place, reopens it next time without asking again,
shows Git history, keeps model API keys in your system's credential store, and
registers the MCP server with your coding agent in one click. On macOS and Linux
it also starts tasks and runs the agent chat beside the map. A web page opens none of your folders, so ontologyatlas.com
only introduces Atlas and hands over the app.

There is no app for an Intel Mac. There, run the MCP server from a source
checkout: [Connect from a source checkout](/guide/connect-agent).

## Hand over your first task

This needs macOS or Linux, a Git repository, and
[Claude Code](https://code.claude.com/docs/en/overview) installed and signed in.
It needs no map.

1. Press **Open** and choose your repository.
2. Open **Work** in the sidebar and type a small task, for example: "Orders over
   $50 still pay for shipping. Fix it."
3. Press **Start**. Atlas makes a branch and a folder beside your repository and
   starts Claude Code there. The files you have open stay as they are.
4. When the task turns amber, it waits for you. Read the command it wants to run,
   then allow it once, deny it, or say what to do instead.
5. When it stops, read its report: what it left out, what it did not check, what
   it decided for you. Then press a changed file to see its lines.

[Work](https://github.com/wlsdks/ontology-atlas/blob/main/docs/features/work-status.md)
says how to continue a task, keep its branch and clear its folder.

## Open or create your ontology folder

With no folder open, the app offers two ways to start: **Open** a Markdown
folder you already have, or make a **New** one:

- **Code**: choose your code folder. Atlas shows the path and asks before it
  makes an `atlas` folder there. Your code stays as it is. If a coding agent is
  ready in the app, the question names it: press **Create**, and the agent reads
  the code and writes a first map.
- **FDE**: a folder for work at a customer, about how their organization runs.
  No code is read.
- **Empty**: a folder with starter files. Choose whether it holds an ontology, a
  wiki or both.

FDE and Empty go under `Ontology Atlas` in your home folder, or in an empty
folder you choose.

### What Atlas does with the folder

Any Markdown folder works. A file whose frontmatter (the YAML lines at the top)
has a `kind:` line becomes a concept on the map. Other Markdown files stay
ordinary documents. Opening a folder does not move or rename any file.
[The ontology folder](/guide/vault-structure) describes the layout.

## Let your coding agent read the map

The map is most useful when your coding agent reads it before a task. To
connect one in the app:

1. Open **Agent setup** in the sidebar, then the **MCP** tab.
2. Press **Connect** for your agent. For Claude Code, Atlas writes `.mcp.json`
   into the folder. For Codex, it writes `.codex/config.toml`. Cursor and
   Antigravity are listed too.
3. Quit and reopen that agent.
4. Ask the agent about your next task, for example: "Before you change checkout,
   read the Atlas concepts it touches and tell me what depends on it."

The agent starts the Atlas MCP server on your computer when it needs it. The
server opens no network port. [Connect a coding agent](/guide/connect-agent)
covers each agent, connecting from a source checkout, and checking the connection.

If your folder has no concepts yet, let the agent draft them from your code:
[Build the first map from your code](/guide/from-your-repo).

## Read next

- [What is an ontology?](/guide/what-is-an-ontology), if the word is new to you.
- [Reading the map](/guide/reading-the-map).
- [Data, privacy and safety](/guide/trust): what stays on your disk and what can
  leave it.
