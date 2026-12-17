import type { MapAnalysisRecordState, MapAnalysisShare, WidestShare } from './map-analysis-protocol';
import { getTauriInvoke } from './tauri-vault-runtime';

/**
 * The map analysis record, `.ontology-atlas/map-analysis.jsonl`, as Rust reads it
 * (`src-tauri/crates/map-analysis-record`, the reader the MCP server numbers each analysis from).
 */
export type { MapAnalysis, MapAnalysisRecordState, MappedShare } from './map-analysis-protocol';

export const ABSENT_MAP_ANALYSIS_RECORD: MapAnalysisRecordState = { kind: 'absent' };

/** The record of the folder at `rootPath`; Rust reads its one fixed file. `null` outside the installed app. */
export async function nativeMapAnalysisRecord(rootPath: string): Promise<MapAnalysisRecordState | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<MapAnalysisRecordState>('read_map_analysis_record', { rootPath });
}

/** The line with the most abilities off the map, by its place in `lines`, and its share. `null` outside the installed app. */
export async function widestMappedShare(lines: readonly (MapAnalysisShare | null)[]): Promise<WidestShare | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<WidestShare | null>('widest_mapped_share', { lines });
}
