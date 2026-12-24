/** A question asked from the panel, while the agent works on it. */
export interface GrayAreaRun {
  /** The finding it asks about, as `findingKey` names it. */
  finding: string;
  /** `refused`: the conversation would not start it, so nothing was sent. `answered`: the conversation has the answer. `stopped`: a person stopped it. `broken`: it ended by itself without its answer. */
  state: 'running' | 'answered' | 'refused' | 'stopped' | 'broken';
  startedAt: number;
  /** It asked for a permission and stands until the person answers in the conversation. */
  waiting: boolean;
  /** Its agent does not start yet: another conversation of the folder is not finished. */
  held?: boolean;
  /** The last thing the agent said it was doing. */
  step: { act: string; target: string | null } | null;
  onStop: (() => void) | null;
}

export interface GrayAreaAgent {
  /** Null while no agent could answer. */
  label: string | null;
  /** The conversation is working on something else, or waits for the person. */
  busy: boolean;
  run: GrayAreaRun | null;
  onOpenChat: () => void;
}
