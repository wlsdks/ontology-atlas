---
title: "Data, privacy and safety"
doc_type: guide
status: current
area: product
---

# Data, privacy and safety

Where does your data live when you use Ontology Atlas? This chapter answers
that, and covers what can leave your computer and when, how coding agents
connected over MCP fit in, and how to check that the app you downloaded is the
one we built. You can check every statement here in the public source code.

## The short version

- Your ontology is plain Markdown in a folder you choose. Atlas does not upload
  it.
- Atlas has no backend server, no account and no telemetry.
- The app connects to the internet only through the paths listed below, and
  most of them run only when you press a button.
- A coding agent you connect is a separate program. It may send your prompts and
  what it reads to its own provider, and Atlas cannot see or log that traffic.

## What stays on your computer

- **The ontology folder.** The Markdown files are the only source of truth. If
  you delete the app, the folder stays, and any editor or script can still read
  it.
- **`.ontology-atlas/` inside the folder.** Folder settings and the transfer log
  described below. Git leaves this folder out by default.
- **The app's search index.** On by default in the app. It is built from the
  folder's files, kept in your computer's cache folder, and never sent
  anywhere. Turn it off or delete it in Settings, under **Privacy · data** ›
  **Stored on this computer**.
- **API keys for model providers** (app only). They are kept in the operating
  system's credential store, such as the macOS Keychain. They are never written
  to the folder or kept on a web page.
- **Small preferences**, such as the list of recent folders. The app keeps each
  folder's path in its own storage so it can offer that folder again; deleting
  it changes nothing in the folder.
- **Pictures in messages** (app only). A picture you paste into a message to an
  agent is kept in the app's data folder for 30 days and up to 500 MB in all, so
  that the agent can read it and the conversation shows it again. Older ones are
  removed when Atlas starts and when you paste another. Any program you run can
  read it there. Delete them all in Settings, under **Privacy ·
  data** › **Stored on this computer**.
- **Harness history** (app only). For a connected repository, Harness checks
  Claude Code's memory and session files in the background and keeps numbers
  only: counts, sizes, times, short session ids, and tool and hook names, never
  what you or the agent wrote. It stays in the app's data folder for 120 days
  unless you choose 30 days, a year or Off, or delete it, in Settings, under
  **Privacy · data** › **Stored on this computer**.

Atlas reads only the folders you choose. Harness in the app also reads Claude
Code's memory and session files for a connected repository from your home
folder, as Harness history above describes, and changes a memory file only when
you press Keep. When Atlas reads a folder, it skips dotfiles and dot folders
such as `.env` and `.git/`.

## What can leave your computer

The app lists every outbound path in Settings, under **Privacy · data** ›
**Outbound transfers**. They are:

| Path | When | Goes to | Folder content? |
|---|---|---|---|
| Update check | Automatic, can be turned off | ontologyatlas.com | No |
| Update download | When you press it | github.com | No |
| Model providers | When you press it | Anthropic, OpenAI or Google API | What you send |
| Local model server | When you press it | The address you entered | What you send |
| Search-by-meaning model download | When you press it | huggingface.co | No |
| External model review | When you press it | api.typesafe.ai | What you send |
| Coding agent installs | When you press it | nodejs.org, npm registry | No |
| GitHub PR descriptions | When you press it | api.github.com | No |
| CI runs and deployments on GitHub | When you press it | api.github.com | No |
| Git clone, push, pull and fetch | When you press it | Your Git remote | What you send |
| MCP servers you add to the folder | When an agent uses them | Their addresses | Sent by the agent |
| Auto-pull | Every ten minutes, once you turn it on for a repository | Your Git remote | No |
| Browser tabs in Work | When you open a page | The addresses you open | What you send |
| Codex plan use | When you open Usage or the menu bar panel | OpenAI, asked by Codex | No |
| Coding agents | When an agent works | The agent's own provider | Atlas does not see it |

Atlas records each model call it makes, including calls to a local model
server, in `.ontology-atlas/llm-audit.jsonl` in the folder. To turn off the
automatic update check, use Settings › **About** › **Check for updates
automatically**.

When you ask GitHub for CI runs and deployments, Atlas sends the repository's
owner and name, and the number of a run or a deployment that GitHub itself named
before. It does not sign in, and sends no branch name, commit or folder name.
Like any request, it shows GitHub your internet address and the Atlas version.
The answer stays in memory until you close Atlas. Atlas never asks by itself.

The website, ontologyatlas.com, loads only its own files and opens no folder on
your computer. Atlas reads your folder in the app and never uploads it.

## Coding agents and MCP

The Atlas MCP server is not a service that keeps running. Your coding agent
starts it on your computer when it needs it, talks to it over standard input
and output (stdio), and stops it when the session ends. The server opens no
network port and makes no network request.

The agent itself is a different matter. Claude Code, Codex, Cursor and other
agents send your prompts and the files they read to their own providers. That
traffic belongs to the agent, follows the agent's own settings, and does not
appear in Atlas's log.

Who approves a write depends on where the agent runs:

- **In the app's agent chat**, Claude Code and Codex ask as your own settings of
  each say. With Atlas's map tools they add to the map without asking, and
  ask before deleting or merging concepts. You can undo the Markdown files they
  changed in the folder and most other files they edited there. They read whatever your settings let them read, so keep secrets out of
  a project you open with them. An agent on an API key or a local model writes the
  folder's Markdown without asking, and its other writes wait for you.

  With **Ask before every write** on in Settings, every write waits, except
  an agent's work tickets, which change no file of your project, and commands that
  your own or the project's settings of that agent allow. Undo
  covers Markdown files however they changed. It covers another kind of file when
  the agent wrote it with its file tools, up to 8 MiB a file and 64 MiB a turn. It
  leaves out another kind of file that only a command changed, hidden files, files
  named like secrets, files that share their contents with another name, files kept
  only in the cloud, and the files the map does not list: inside more than 12 nested folders, under
  `node_modules`, `out`, `build` or `dist`, in a cache folder marked with
  `CACHEDIR.TAG`, or larger than 32 MiB. It also leaves out what you save through Atlas during the turn. It cannot tell
  apart a change from a program Atlas does not see, such as a sync client or
  `git pull`, so undo takes that back with the turn.
- **An agent connected over MCP** in its own terminal or editor writes under
  that tool's permission rules, not Atlas's.

In both cases the change is a Markdown diff in your folder, so you can review or
revert it in Git.

## Check the app you downloaded

- **macOS**: the app is signed with an Apple Developer ID and notarized by
  Apple. Before a build is published, the release process verifies the signed
  disk image and the installed app. A build that fails does not become a
  release. In-app updates are signed as well.
- **Windows x64 beta**: the installer is not signed, so SmartScreen may show an
  unknown-publisher warning, and a managed computer may block it. Before
  release, the build is scanned with Microsoft Defender, installed silently,
  and launched. The [code signing policy](/guide/code-signing)
  says what is changing.
- **Linux x64**: the `.deb`, `.rpm` and AppImage are signed with Atlas's update
  key, which the app checks before it installs an update. Before release, each
  package is installed and launched on the systems it names.
- **Intel Mac**: there is no app. Run the MCP server from source
  ([Connect a coding agent](/guide/connect-agent)).

On the [releases page](https://github.com/wlsdks/ontology-atlas/releases),
each installer and the MCP bundle (`.mcpb`) has a `.sha256`
file beside it. Compare that value with the checksum of the file you
downloaded.

On macOS:

```sh
shasum -a 256 <file>
```

On Linux:

```sh
sha256sum <file>
```

On Windows, in PowerShell:

```powershell
Get-FileHash <file> -Algorithm SHA256
```

## Remove the app

Removing the app never touches your ontology folders. Before you remove it,
press **Remove key** for any model provider under Agent setup › Models, because the
system's credential store keeps keys after the app is gone.

- **macOS**: quit the app and move Ontology Atlas from Applications to the Trash.
- **Windows**: open Settings › Apps › Installed apps, find Ontology Atlas and
  choose Uninstall. The uninstaller offers to delete the app's data as well.
- **Linux**: run `sudo apt remove ontology-atlas` for the `.deb` or
  `sudo dnf remove ontology-atlas` for the `.rpm`. Delete the file itself for
  the AppImage.

To remove the app's own data too, delete the `dev.jinan.ontology-atlas` folders:

| System | Where |
|---|---|
| macOS | `~/Library/Application Support`, `~/Library/Caches`, `~/Library/Logs`, `~/Library/WebKit` |
| Windows | `%APPDATA%`, `%LOCALAPPDATA%` |
| Linux | `~/.local/share`, `~/.cache`, `~/.config` |

The `.ontology-atlas/` folder inside each ontology folder holds its settings and
transfer log. Delete it only if you no longer need them.

## Open source

The app and the MCP server are in one public repository under the MIT
license: [github.com/wlsdks/ontology-atlas](https://github.com/wlsdks/ontology-atlas).
The outbound paths listed above come from one file in the source,
[outbound-paths.ts](https://github.com/wlsdks/ontology-atlas/blob/main/src/widgets/app-settings-menu/model/outbound-paths.ts).
To report a security problem, follow
[SECURITY.md](https://github.com/wlsdks/ontology-atlas/blob/main/SECURITY.md).
