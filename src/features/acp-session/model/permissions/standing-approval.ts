import { HIDDEN_OR_CONTROL_CHARACTER, isPlainVaultMarkdown } from '@/shared/lib/agent-writes/plain-vault-markdown';

import { PATH_ARGUMENT_KEYS, type AcpPermissionRequest } from './permission-request';
import { atlasToolMode } from './atlas-tool-policy';
import { projectRootForVault } from '../runtime-wiring/vault-mcp-server';
import { ORGANIZATION_FOLDER } from './organization-write-judge';
import { foldedSegment, PATH_SEPARATOR, segmentsBelow, trimRoot } from './path-below';

/**
 * The Atlas writes that apply without a card, so a map build runs to its end. Rewriting a document
 * in place, a commit, and any tool added later still show the card; the removals below pass only
 * within the turn's budget.
 */
export const STANDING_APPROVAL_ATLAS_WRITES: ReadonlySet<string> = new Set([
  'add_concept',
  'add_concepts',
  'add_relation',
  'add_relations',
  'connect_project_source',
  'disconnect_project_source',
  'finalize_project_meaning',
  'patch_concept',
  'remove_relation',
  'rename_concept',
]);

/** Each removes one concept file when confirmed; a prompt-injected turn could empty a vault with them. */
export const BUDGETED_REMOVAL_WRITES: ReadonlySet<string> = new Set(['delete_concept', 'merge_concepts']);

/** Concept files one turn may remove without a card; the next removal pauses on one card listing them all. */
export const REMOVALS_PER_TURN_WITHOUT_CARD = 5;

export interface StandingApprovalContext {
  enabled: boolean;
  vaultRoot: string | null;
  vaultMcpServerName: string | null;
  /**
   * The vault-relative organization document Atlas's judge found fitting the shape for this very
   * request. An organization document may apply without a card only as that path, and then only
   * where any other vault Markdown write may; without it every organization path shows the card.
   */
  organizationFits?: string | null;
}

export interface StandingApprovalAnswer {
  optionId: string;
  target: string;
  /** The concept file a confirmed removal deletes, which counts against the turn's budget; null otherwise. */
  removes: string | null;
}

/**
 * Answers `allow_once` for the writes that apply without a card, or null to show it. Every check
 * fails closed: a missing field, an unknown kind or a path it cannot judge returns null.
 */
export function standingApproval(
  request: AcpPermissionRequest,
  context: StandingApprovalContext,
): StandingApprovalAnswer | null {
  if (!context.enabled || request.toolKind === 'switch_mode') return null;
  const allowOnce = request.options.filter((option) => option.kind === 'allow_once');
  if (allowOnce.length !== 1) return null;
  const approvable = approvableTarget(request, context);
  return approvable ? { optionId: allowOnce[0].optionId, ...approvable } : null;
}

type Approvable = Omit<StandingApprovalAnswer, 'optionId'>;

const passes = (target: string | null): Approvable | null => (target ? { target, removes: null } : null);

function approvableTarget(request: AcpPermissionRequest, context: StandingApprovalContext): Approvable | null {
  const serverName = context.vaultMcpServerName;
  const atlasMode = serverName ? atlasToolMode(request.toolName, serverName) : null;
  // Without a structured correlation the name is the title, and a shell call's title is its command.
  if (atlasMode !== null && request.toolKind === 'execute' && request.writerCorrelation?.status !== 'verified') return null;
  if (request.reviewKind === 'ontology-write') {
    return atlasMode === 'write' ? approvableAtlasWrite(request, context) : null;
  }
  if (atlasMode === 'read') return passes(approvableAtlasRead(request, context));
  return passes(approvableVaultEdit(request, context.vaultRoot, context.organizationFits ?? null));
}

function bareAtlasToolName(request: AcpPermissionRequest, context: StandingApprovalContext): string {
  return (request.toolName ?? '').slice(`mcp__${context.vaultMcpServerName}__`.length);
}

/**
 * The folders a person opened: the vault, and the project it sits in when Atlas made it
 * (`<project>/atlas`); the project is inferred from the folder name alone.
 */
function openedFolderRoots(vaultRoot: string | null): string[] {
  const vault = vaultRoot ? trimRoot(vaultRoot) : '';
  if (!vault) return [];
  const project = projectRootForVault(vault);
  return project ? [vault, project] : [vault];
}

function isRelativePath(path: string): boolean {
  return !/^[\\/~]/.test(path) && !/^[A-Za-z]:/.test(path);
}

/** Relative, or absolute in an opened folder; never `..`, a dot-prefixed segment or a hidden character. */
function pathInsideOpenedFolder(value: unknown, vaultRoot: string | null): boolean {
  if (typeof value !== 'string' || value === '' || value !== value.trim()) return false;
  const segments = value.split(PATH_SEPARATOR);
  if (segments.includes('..') || HIDDEN_OR_CONTROL_CHARACTER.test(value)) return false;
  if (isRelativePath(value)) return !segments.some((segment) => segment.startsWith('.') && segment !== '.');
  return openedFolderRoots(vaultRoot).some((root) => {
    const below = segmentsBelow(root, value);
    return below !== null && !below.some((segment) => segment.startsWith('.'));
  });
}

/** Every path-like argument must lie in an opened folder; a read of anything else still asks. */
function approvableAtlasRead(request: AcpPermissionRequest, context: StandingApprovalContext): string | null {
  if (!atlasReadStaysInOpenedFolders(request.rawInput, context.vaultRoot)) return null;
  return bareAtlasToolName(request, context);
}

/** Whether every path an Atlas read names lies in a folder the person opened; the API-key agent shares it. */
export function atlasReadStaysInOpenedFolders(rawInput: Record<string, unknown>, vaultRoot: string | null): boolean {
  const paths = PATH_ARGUMENT_KEYS.filter((key) => rawInput[key] !== undefined).map((key) => rawInput[key]);
  return paths.every((path) => pathInsideOpenedFolder(path, vaultRoot));
}

function approvableAtlasWrite(request: AcpPermissionRequest, context: StandingApprovalContext): Approvable | null {
  const bareName = bareAtlasToolName(request, context);
  const { rawInput } = request;
  if (BUDGETED_REMOVAL_WRITES.has(bareName)) return approvableRemoval(bareName, rawInput);
  return atlasWriteAppliesWithoutCard(bareName, rawInput, context.vaultRoot) ? passes(bareName) : null;
}

/**
 * Whether one Atlas MCP write, named without its server prefix, applies without a card. The ACP
 * chat and the API-key agent both decide by it; removals are budgeted by the caller and never pass
 * here.
 */
export function atlasWriteAppliesWithoutCard(bareName: string, rawInput: Record<string, unknown>, vaultRoot: string | null): boolean {
  if (!STANDING_APPROVAL_ATLAS_WRITES.has(bareName)) return false;
  // `overwrite` deletes the concept already at the new slug, so it asks as a deletion does.
  if (bareName === 'rename_concept' && !(rawInput.overwrite === undefined || rawInput.overwrite === false)) return false;
  if (bareName === 'connect_project_source' && !bindsOpenedFolder(rawInput, vaultRoot)) return false;
  if (bareName === 'patch_concept' && emptiesABody(rawInput)) return false;
  return true;
}

/** A patch that blanks a body, alone or as any row of a batch, asks: it erases what a person wrote. */
function emptiesABody(rawInput: Record<string, unknown>): boolean {
  const blank = (body: unknown) => typeof body === 'string' && body.trim() === '';
  if (blank(rawInput.body)) return true;
  return Array.isArray(rawInput.patches)
    && rawInput.patches.some((row) => row !== null && typeof row === 'object' && blank((row as Record<string, unknown>).body));
}

/**
 * `force` deletes a concept others still point at, so it asks. Without `confirm: true` the tool only
 * says what it would do, which removes nothing and spends no budget.
 */
function approvableRemoval(bareName: string, rawInput: Record<string, unknown>): Approvable | null {
  if (bareName === 'delete_concept' && !(rawInput.force === undefined || rawInput.force === false)) return null;
  const removed = bareName === 'delete_concept' ? rawInput.slug : rawInput.fromSlug;
  if (typeof removed !== 'string' || removed.trim() === '') return null;
  return { target: bareName, removes: rawInput.confirm === true ? removed : null };
}

/**
 * A bound code folder lets its files be read without a card, so binding passes only when it names
 * an opened folder exactly: an unnamed root is inferred and may be any folder above the vault. A
 * proposal writes nothing but inspects the folder it names, so a named one must be opened too.
 */
export function bindsOpenedFolder(rawInput: Record<string, unknown>, vaultRoot: string | null): boolean {
  const rootPath = rawInput.rootPath;
  if (rawInput.confirm !== true && rootPath === undefined) return true;
  if (typeof rootPath !== 'string' || HIDDEN_OR_CONTROL_CHARACTER.test(rootPath)) return false;
  return openedFolderRoots(vaultRoot).includes(rootPath.replace(/[\\/]+$/, ''));
}

/** The folder of source material a quote is checked against. */
const SOURCES_FOLDER = 'sources';

/** Every path-like argument must name the same file, or the judged path may not be the written one. */
function pathArgumentsAgree(rawInput: Record<string, unknown>): boolean {
  const values = PATH_ARGUMENT_KEYS.filter((key) => rawInput[key] !== undefined).map((key) => rawInput[key]);
  return values.every((value) => typeof value === 'string') && new Set(values).size <= 1;
}

/** The path the judge found fitting, when it names this very file; any other organization path is never approvable. */
function approvableOrganizationEdit(below: readonly string[], organizationFits: string | null): string | null {
  if (organizationFits === null) return null;
  return below.join('/').normalize('NFC') === organizationFits.normalize('NFC') ? organizationFits : null;
}

function approvableVaultEdit(request: AcpPermissionRequest, vaultRoot: string | null, organizationFits: string | null): string | null {
  if (request.reviewKind !== 'permission' || request.toolKind !== 'edit') return null;
  if (request.toolName?.startsWith('mcp__')) return null;
  if (request.pathVerdict !== 'allow-inside-vault' || !pathArgumentsAgree(request.rawInput)) return null;
  const filePath = request.filePath;
  const root = vaultRoot?.replace(/\/+$/, '');
  if (!filePath || !root || !filePath.startsWith('/') || !filePath.startsWith(`${root}/`)) return null;
  if (filePath.split(PATH_SEPARATOR).includes('..')) return null;
  const below = filePath.slice(root.length + 1).split(PATH_SEPARATOR).filter(Boolean);
  if (!isPlainVaultMarkdown(below)) return null;
  // A source is the evidence every organization quote is checked against: a write there never
  // applies unasked, in any folder.
  if (foldedSegment(below[0]) === SOURCES_FOLDER) return null;
  // An organization document passes only as the file Atlas's judge found fitting; the plain
  // Markdown rule below never passes one.
  if (foldedSegment(below[0]) === ORGANIZATION_FOLDER) return approvableOrganizationEdit(below, organizationFits);
  return below[below.length - 1];
}
