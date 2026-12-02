import { atlasToolMode } from './atlas-tool-policy';
import type { AcpPermissionRequest } from './permission-request';
import { shellCommandOf } from './shell-command';

const HIDDEN_OR_CONTROL_CHARACTER = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

/**
 * A look into the vault's code folder that the turn may allow without a card: a file read, a search,
 * an Atlas read, or a shell command Rust judged read-only, each judged inside the code folder
 * (`allow-inside-code-folder`). Never an edit, another command or another server's tool.
 */
export function isCodeFolderLookup(request: AcpPermissionRequest, vaultMcpServerName: string | null): boolean {
  if (request.reviewKind !== 'permission' || request.pathVerdict !== 'allow-inside-code-folder') return false;
  if (request.toolKind === 'execute') return shellCommandOf(request) !== null;
  const filePath = request.filePath;
  if (!filePath || filePath !== filePath.trim() || HIDDEN_OR_CONTROL_CHARACTER.test(filePath)) return false;
  if (request.toolName?.startsWith('mcp__')) {
    return vaultMcpServerName !== null && atlasToolMode(request.toolName, vaultMcpServerName) === 'read';
  }
  if (request.toolKind === 'read') return isPlainFileRead(request, filePath);
  if (request.toolKind === 'search') return searchStaysInJudgedFolder(request, filePath);
  return false;
}

/** Every string argument is the judged path itself, unpadded, so the tool cannot open another file. */
function isPlainFileRead(request: AcpPermissionRequest, filePath: string): boolean {
  const values = Object.values(request.rawInput);
  const strings = values.filter((value) => typeof value === 'string');
  if (strings.length === 0 || strings.some((value) => value !== filePath)) return false;
  return values.every((value) => typeof value === 'string' || typeof value === 'number');
}

/**
 * A Claude Glob takes its folder from an absolute `pattern` the path verdict never sees, so every
 * file filter must stay relative to the judged folder (no root, home, drive or `..` segment) and name
 * no file the one-file rule would ask about; a dot folder such as `.github` is named freely. Grep's `pattern` is a content regex, not a file filter.
 */
function searchStaysInJudgedFolder(request: AcpPermissionRequest, filePath: string): boolean {
  return Object.entries(request.rawInput).every(([key, value]) => {
    if (typeof value === 'number' || typeof value === 'boolean') return true;
    if (typeof value !== 'string') return false;
    if (value === filePath) return true;
    if (HIDDEN_OR_CONTROL_CHARACTER.test(value)) return false;
    if (request.toolName === 'Grep' && key === 'pattern') return true;
    return isOrdinaryRelativeFileFilter(value);
  });
}

/** The words Rust's `ordinary_name` and `secret_word_in_file_name` ask about, read in a glob. */
const SECRET_FRAGMENTS = [
  'secret', 'credential', 'password', 'passwd', 'privatekey', 'private_key', 'private-key', 'apikey',
  'api_key', 'api-key', 'serviceaccount', 'service_account', 'service-account', 'id_rsa', 'id_dsa',
  'id_ecdsa', 'id_ed25519', 'tfstate', 'tfvars', 'kubeconfig', 'htpasswd', 'netrc', 'npmrc', 'pgpass',
  'keystore', 'keychain',
];
const SECRET_WORDS = new Set(['env', 'token', 'tokens', 'key', 'keys', 'private']);

/** Rust's Harness `DENIED_NAMES` and the code-folder rule's credential folders. */
const CREDENTIAL_NAMES = new Set([
  '.git', '.ssh', '.aws', '.gnupg', '.env', '.npmrc', '.netrc', '.pypirc', '.git-credentials', '.htpasswd',
  '.dockercfg', '.docker', '.kube', '.azure', '.gcloud', '.config', '.hg', '.svn', '.envrc', '.dev.vars',
  '.yarnrc.yml', '.terraformrc', '.my.cnf', '.mcp.json',
]);

/** A dot name a filter may not name: Git's folder, a credential name, or a pattern that can match a dot file. */
function isRefusedDotName(name: string): boolean {
  if (!name.startsWith('.')) return false;
  const lower = name.toLowerCase();
  return /[*?]/.test(name) || CREDENTIAL_NAMES.has(lower) || lower.startsWith('.env') || lower.endsWith('.git');
}

function isOrdinaryRelativeFileFilter(filter: string): boolean {
  if (/^[\\/~]/.test(filter) || /^[A-Za-z]:/.test(filter)) return false;
  if (filter.split(/[\\/]/).includes('..')) return false;
  if (filter.split(/[\\/{},()|![\]]/).some(isRefusedDotName)) return false;
  const lower = filter.toLowerCase();
  if (SECRET_FRAGMENTS.some((fragment) => lower.includes(fragment))) return false;
  return !lower.split(/[^a-z0-9]+/).some((word) => SECRET_WORDS.has(word));
}
