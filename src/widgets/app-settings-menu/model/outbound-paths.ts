import { MODEL_DOWNLOAD_HOSTS } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';

type OutboundTrigger = 'automatic' | 'press' | 'agent-use' | 'menu-bar';

type OutboundCarries = 'no-folder-content' | 'what-you-send' | 'agent-sends' | 'provider-owned';

const OUTBOUND_AUDIT_LOG = '.ontology-atlas/llm-audit.jsonl';

export const OUTBOUND_DESTINATION_PLACEHOLDERS = [
  'your-runner-address',
  'npm-registry',
  'your-connector-urls',
  'your-git-remote',
  'your-coding-tool-provider',
  'your-web-addresses',
] as const;

export type OutboundDestinationPlaceholder = (typeof OUTBOUND_DESTINATION_PLACEHOLDERS)[number];

export interface OutboundPath {
  id: string;
  trigger: OutboundTrigger;
  hosts: readonly (string | OutboundDestinationPlaceholder)[];
  carries: OutboundCarries;
  recordedIn: typeof OUTBOUND_AUDIT_LOG | null;
}

export const OUTBOUND_PATHS: readonly OutboundPath[] = [
  {
    id: 'update-check',
    trigger: 'automatic',
    hosts: ['ontologyatlas.com'],
    carries: 'no-folder-content',
    recordedIn: null,
  },
  {
    id: 'update-download',
    trigger: 'press',
    hosts: ['github.com'],
    carries: 'no-folder-content',
    recordedIn: null,
  },
  {
    id: 'model-providers',
    trigger: 'press',
    hosts: ['api.anthropic.com', 'api.openai.com', 'generativelanguage.googleapis.com'],
    carries: 'what-you-send',
    recordedIn: OUTBOUND_AUDIT_LOG,
  },
  {
    id: 'local-runner',
    trigger: 'press',
    hosts: ['your-runner-address'],
    carries: 'what-you-send',
    recordedIn: OUTBOUND_AUDIT_LOG,
  },
  {
    // The hosts the download and its redirects may reach, the list download.rs checks against.
    id: 'vector-model',
    trigger: 'press',
    hosts: [...MODEL_DOWNLOAD_HOSTS],
    carries: 'no-folder-content',
    recordedIn: OUTBOUND_AUDIT_LOG,
  },
  {
    id: 'jev',
    trigger: 'press',
    hosts: ['api.typesafe.ai'],
    carries: 'what-you-send',
    recordedIn: OUTBOUND_AUDIT_LOG,
  },
  {
    id: 'tool-downloads',
    trigger: 'press',
    hosts: ['nodejs.org', 'npm-registry'],
    carries: 'no-folder-content',
    recordedIn: null,
  },
  {
    id: 'connectors',
    trigger: 'agent-use',
    hosts: ['your-connector-urls'],
    carries: 'agent-sends',
    recordedIn: null,
  },
  {
    id: 'git-pr-descriptions',
    trigger: 'press',
    hosts: ['api.github.com'],
    carries: 'no-folder-content',
    recordedIn: null,
  },
  {
    id: 'git-ci-runs',
    trigger: 'press',
    hosts: ['api.github.com'],
    carries: 'no-folder-content',
    recordedIn: null,
  },
  {
    // Only where a person switched it on for a repository, and only while Git shows that repository.
    id: 'git-ci-follow',
    trigger: 'automatic',
    hosts: ['api.github.com'],
    carries: 'no-folder-content',
    recordedIn: null,
  },
  {
    id: 'git-remote',
    trigger: 'press',
    hosts: ['your-git-remote'],
    carries: 'what-you-send',
    recordedIn: null,
  },
  {
    // Asks origin for new commits every ten minutes, only where a person switched Auto-pull on.
    id: 'git-auto-pull',
    trigger: 'automatic',
    hosts: ['your-git-remote'],
    carries: 'no-folder-content',
    recordedIn: null,
  },
  {
    // A page gets what the person types or picks in it; Atlas hands it nothing of a folder.
    id: 'web-tab',
    trigger: 'press',
    hosts: ['your-web-addresses'],
    carries: 'what-you-send',
    recordedIn: null,
  },
  {
    id: 'coding-tools',
    trigger: 'agent-use',
    hosts: ['your-coding-tool-provider'],
    carries: 'provider-owned',
    recordedIn: null,
  },
  {
    // Codex asks its maker; Atlas gets a percentage back and sends nothing itself.
    id: 'plan-use',
    trigger: 'menu-bar',
    hosts: ['your-coding-tool-provider'],
    carries: 'no-folder-content',
    recordedIn: null,
  },
];
