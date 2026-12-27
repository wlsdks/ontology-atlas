import nav from '../../../messages/en/gatewayNav.json';
import { SITE_URL } from '@/shared/config';
import { GUIDE_PAGES, guideCanonicalPath } from '@/views/gateway-doc';

import { readVaultDoc } from './read-vault-doc';

const REPO = 'https://github.com/wlsdks/ontology-atlas';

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
- FDE folder: a map of a customer's organization from your notes and their documents; every record keeps whether it was written, said or seen, by whom, when, and the exact words, and you rule which account stands.
- Free and MIT licensed. No account, no Atlas server and no telemetry; a coding agent you connect talks to its own provider.
- Desktop app for macOS (Apple Silicon, notarized), Linux x64 and, as a beta, Windows x64. Elsewhere, the MCP server runs from the source code.

## Start

- [Overview](${SITE_URL}/en/overview/): what Atlas does
- [Download](${SITE_URL}/en/download/): each file of the latest release, its SHA-256 and how to check it
- [Changelog](${SITE_URL}/en/changelog/)

## Guide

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
