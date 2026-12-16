import { getTauriInvoke } from './tauri-vault-runtime';

/**
 * The map analysis record, `.ontology-atlas/map-analysis.jsonl`, as Rust reads it
 * (`src-tauri/crates/map-analysis-record`, the reader the MCP server numbers each analysis from).
 * The types mirror its reply (`MapAnalysisRecordState`).
 */

/** The record as the map reads it: no file, a file no line of which parses, or its analyses. */
export type MapAnalysisRecordState =
  | { kind: 'absent' }
  | { kind: 'unreadable' }
  /** `readAtMs` is the clock the lines were read at, so a line that just arrived is never read as ahead of it. */
  | { kind: 'read'; analyses: MapAnalysis[]; readAtMs: number };

export const ABSENT_MAP_ANALYSIS_RECORD: MapAnalysisRecordState = { kind: 'absent' };

export interface MapAnalysisShare {
  total: number;
  offMap: number;
}

export interface MapAnalysisAreas {
  total: number;
  notMapped: number;
}

export interface MapAnalysisConcepts {
  added: number;
  changed: number;
  removed: number;
}

/** One analysis: the latest line of its sessions gives its share, commit, agent and origin; its concepts are summed. */
export interface MapAnalysis {
  id: string;
  number: number;
  origin: 'press' | 'session';
  startedAt: string;
  at: string;
  agent: string | null;
  sourceCommit: string | null;
  sourceDirty: boolean | null;
  abilities: MapAnalysisShare | null;
  areas: MapAnalysisAreas | null;
  concepts: MapAnalysisConcepts;
  sessions: number;
}

/** The record of the folder at `rootPath`; Rust reads its one fixed file. `null` outside the installed app. */
export async function nativeMapAnalysisRecord(rootPath: string): Promise<MapAnalysisRecordState | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<MapAnalysisRecordState>('read_map_analysis_record', { rootPath });
}
