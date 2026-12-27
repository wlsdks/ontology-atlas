export interface TalkChoice {
  id: string;
  name: string;
  description: string | null;
  /** `_meta.kind` as the adapter stated it; the safety check reads it, so dropping it disarms that check. */
  metaKind?: string | null;
  /** The adapter's `_meta` verbatim, so a new field can be seen without first editing the parser. */
  meta?: Record<string, unknown> | null;
}

export interface TalkSessionChoices {
  models: TalkChoice[];
  currentModelId: string | null;
  modes: TalkChoice[];
  currentModeId: string | null;
  /** Modes that remain in the list but whose outside-the-folder gate has not been measured. */
  unverifiedModeIds: string[];
  droppedModeCount: number;
}
