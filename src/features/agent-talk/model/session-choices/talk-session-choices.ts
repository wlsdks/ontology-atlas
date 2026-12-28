export interface TalkChoice {
  id: string;
  name: string;
  description: string | null;
  /** `_meta.kind` as the adapter stated it; the safety check reads it, so dropping it disarms that check. */
  metaKind?: string | null;
  /** The adapter's `_meta` verbatim, so a new field can be seen without first editing the parser. */
  meta?: Record<string, unknown> | null;
  /** How long a model can think, by the program's own words, the shortest first. */
  efforts?: readonly string[];
}

export interface TalkSessionChoices {
  models: TalkChoice[];
  currentModelId: string | null;
  /** The model that answers where none is named, as far as the program told it. */
  answers: TalkChoice | null;
  /** How long the current model can think; none where nobody knows it. */
  efforts: readonly string[];
  /** `null`: what the person's own settings say, or the model takes by itself. */
  currentEffort: string | null;
  modes: TalkChoice[];
  currentModeId: string | null;
  /** Modes that remain in the list but whose outside-the-folder gate has not been measured. */
  unverifiedModeIds: string[];
  droppedModeCount: number;
}
