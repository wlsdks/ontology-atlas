import type { Dispatch, RefObject, SetStateAction } from 'react';
import { NO_AGENT_WORK, type AgentWorkRead } from '@/shared/lib/agent-activity/agent-work';
import { ABSENT_AGENT_ACTIVITY_LOG, type AgentActivityLogRead } from '@/shared/lib/agent-activity/agent-activity-log';
import { ABSENT_MAP_ANALYSIS_RECORD, type MapAnalysisRecordState } from '@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record';
import type { VaultManifest } from '@/entities/docs-vault';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { NO_AGENT_ACTIVITY, type AgentActivityStatus } from '../agent-activity-status';
import type { SidecarReadings } from './sidecar-readings';
import type { AgentConfigStatus } from './vault-sidecars';
import type { VaultOpenOptions, VaultOpenResult } from './vault-starter';

type Status =
  | 'idle'
  | 'opening'
  | 'loading'
  | 'loaded'
  | 'permission-needed'
  | 'error';

/**
 * Error classification the picker localizes. `access-failed` is any other failure and its
 * `errorMessage` carries the cause string (a Tauri `Err(String)`); `root-rejected` has none.
 */
type VaultErrorCode =
  | 'path-missing'
  | 'grant-needed'
  | 'newer-grants'
  | 'permission-denied'
  | 'access-failed'
  | 'root-rejected';

export interface State {
  status: Status;
  handle: FileSystemDirectoryHandle | null;
  manifest: VaultManifest | null;
  agentConfigStatus: AgentConfigStatus | null;
  agentActivityStatus: AgentActivityStatus;
  agentActivityLog: AgentActivityLogRead;
  agentWork: AgentWorkRead;
  /** `.ontology-atlas/map-analysis.jsonl`, which only the MCP server writes. */
  mapAnalysisRecord: MapAnalysisRecordState;
  fileHandles: Map<string, FileSystemFileHandle>;
  imageHandles: Map<string, FileSystemFileHandle>;
  sourceHandles: Map<string, FileSystemFileHandle>;
  errorMessage: string | null;
  /** Meaningful only in the error status — the key the picker uses to pick localized guidance. */
  errorCode: VaultErrorCode | null;
  lastLoadedAt: number | null;
  /** The handle `manifest` was built from: tells "re-reading" from "switching" folders. */
  manifestHandle: FileSystemDirectoryHandle | null;
  partialTotal: number;
  /**
   * The bundled example is open: held in memory with no folder behind it, read only. Its documents
   * are read through `fileHandles` built from the bundled text; every write refuses.
   */
  example: boolean;
  /** The open folder was filled by the open that shows it: there was no screen of it before. */
  isNewlyMade: boolean;
  /** The person chose an organization folder at the open that shows it, and it opened as it was, no such folder yet. */
  isOrganizationChosen: boolean;
}

export function withArrivedPart(s: State, partialTotal: number): State {
  if (s.manifest === null && s.manifestHandle === null) return { ...s, partialTotal };
  return {
    ...s,
    partialTotal,
    manifest: null,
    manifestHandle: null,
    agentConfigStatus: null,
    agentActivityStatus: NO_AGENT_ACTIVITY,
    agentActivityLog: ABSENT_AGENT_ACTIVITY_LOG,
    agentWork: NO_AGENT_WORK,
    mapAnalysisRecord: ABSENT_MAP_ANALYSIS_RECORD,
    fileHandles: new Map(),
    imageHandles: new Map(),
    sourceHandles: new Map(),
  };
}

export function emptyState(status: Status = 'idle'): State {
  return {
    status,
    handle: null,
    manifest: null,
    agentConfigStatus: null,
    agentActivityStatus: NO_AGENT_ACTIVITY,
    agentActivityLog: ABSENT_AGENT_ACTIVITY_LOG,
    agentWork: NO_AGENT_WORK,
    mapAnalysisRecord: ABSENT_MAP_ANALYSIS_RECORD,
    fileHandles: new Map(),
    imageHandles: new Map(),
    sourceHandles: new Map(),
    errorMessage: null,
    errorCode: null,
    lastLoadedAt: null,
    manifestHandle: null,
    partialTotal: 0,
    example: false,
    isNewlyMade: false,
    isOrganizationChosen: false,
  };
}

export interface VaultSessionCore {
  setState: Dispatch<SetStateAction<State>>;
  stateRef: RefObject<State>;
  setAwaitingVaultChoice: Dispatch<SetStateAction<boolean>>;
  sidecarReadings: SidecarReadings;
  vaultReadSessionRef: RefObject<{ handle: FileSystemDirectoryHandle | null }>;
  pickerSequenceRef: RefObject<number>;
  mountedRef: RefObject<boolean>;
  beginVaultReadSession: (handle: FileSystemDirectoryHandle | null) => { handle: FileSystemDirectoryHandle | null };
  /** The revision the window holds now; read before a write, it is what the write moves past. */
  heldIdentity: () => OpenVaultIdentity | null;
  /**
   * Opens `handle`, or waits for the folder already held to move past `options.before` (the
   * revision held now when left out).
   */
  load: (
    handle: FileSystemDirectoryHandle,
    options?: VaultOpenOptions & { before?: OpenVaultIdentity | null; isWrittenHere?: boolean },
  ) => Promise<Omit<VaultOpenResult, 'opened'> | null>;
}
