import nav from '../../../messages/en/gatewayNav.json';
import { SITE_URL } from '@/shared/config';
import { formatAssetSize, RELEASE_FILES, type ReleaseFiles } from '@/views/download';
import { GUIDE_PAGES, guideCanonicalPath } from '@/views/gateway-doc';

import { readVaultDoc } from './read-vault-doc';

const REPO = 'https://github.com/wlsdks/ontology-atlas';

const FILE_FOR = { dmg: 'macOS 14 or later, Apple Silicon', exe: 'Windows 10 or later, x64 (beta)', deb: 'Ubuntu and Debian, x64', rpm: 'Fedora, x64', appimage: 'other Linux distributions, x64' } as const;

/** Which file is for whom, from the same facts the download page shows, so an answer never names an old version. */
function filesOf(release: ReleaseFiles): string {
  if (!release.published) return '';
  const files = release.files.map((file) => `- [${FILE_FOR[file.format]}](${file.downloadUrl}): ${formatAssetSize(file.sizeBytes)}`);
  return `## Files of ${release.tag}${release.publishedAt ? `, released ${release.publishedAt.slice(0, 10)}` : ''}\n\n${files.join('\n')}\n\n`;
}

/** The summary an answer engine reads first. Every claim here is one the visible pages already make. */
export function llmsTxt(): string {
  const titles = nav.guidePages as Record<string, string>;
  const guide = GUIDE_PAGES.map((page) => `- [${titles[page.titleKey] ?? page.segment}](${SITE_URL}/en/${guideCanonicalPath(page)}/)`).join('\n');
  return `# Ontology Atlas

> Ontology Atlas is a desktop app for work you hand to AI agents. Type a task and Atlas starts Claude Code in a branch and folder of its own. When it stops, the agent's own report stands above the files it changed: what it left out, what it did not check and what it decided.

- Several tasks run side by side. One that asks to run a command moves to the top; you allow it once, deny it, or say what to do instead.
- The report is the agent's own account. Atlas asks for it and shows it, and does not check it.
- Changed files stand under the part of your map they belong to, or their folder, and say when another task changed the same part.
- The map is one Markdown file per concept in your repository, versioned and reviewed in Git like the code. Claude Code, Codex, Cursor and Antigravity read and write it over MCP. Tasks work without a map.
- A line on the map is a declared relationship, not proof of runtime impact; missing evidence shows as unknown.
- Tickets: the agent first writes when the work is done; a change in a place outside its plan stands out beside it.
- Harness (macOS, Linux): the files agents read, the hooks that block a command and the checks at commit and in CI, with a hook whose script is missing.
- This computer (macOS): CPU and memory per agent session, and which Claude Code session waits for an answer. The menu bar panel allows or denies a command of a started task with the window closed.
- My constellation: the days you worked with agents, from commits that name one and, on macOS, Claude Code conversations.
- FDE folder: a map of a customer's organization from your notes and their documents; every record keeps whether it was written, said or seen, by whom, when, and the exact words, and you rule which account stands.
- Free and MIT licensed. No account, no Atlas server and no telemetry; a coding agent you connect talks to its own provider.
- Desktop app for macOS (Apple Silicon, notarized), Linux x64 and, as a beta, Windows x64. Elsewhere, the MCP server runs from the source code.

## Start

- [Overview](${SITE_URL}/en/overview/): what Atlas does
- [Download](${SITE_URL}/en/download/): each file of the latest release, its SHA-256 and how to check it
- [Changelog](${SITE_URL}/en/changelog/)

${filesOf(RELEASE_FILES)}## Guide

${guide}

## Source

- [Repository](${REPO}): the app and the MCP server
- [MCP server](${REPO}/blob/main/mcp/README.md): the tools an agent calls
- [License (MIT)](${REPO}/blob/main/LICENSE)

## Optional

- [The whole guide in one file](${SITE_URL}/llms-full.txt)
`;
}

/** The whole English guide in one file, chapter by chapter in reading order. */
export function llmsFullTxt(): string {
  const chapters = GUIDE_PAGES.flatMap((page) => {
    const body = readVaultDoc(page.slug);
    if (!body) return [];
    return [`<!-- ${SITE_URL}/en/${guideCanonicalPath(page)}/ -->\n\n${body.trim()}`];
  });
  return `# Ontology Atlas guide\n\n> The full guide of Ontology Atlas, a desktop app for work you hand to AI agents. Summary and links: ${SITE_URL}/llms.txt\n\n${chapters.join('\n\n---\n\n')}\n`;
}
