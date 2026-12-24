import { asPlainRecord, asRecord } from '../adapter-json';
import { modeKeepsGate, partitionModes } from './mode-safety';

export interface AcpChoice {
  id: string;
  name: string;
  description: string | null;
  /** `_meta.kind` as the adapter stated it; the safety check reads it, so dropping it disarms that check. */
  metaKind?: string | null;
  /** The adapter's `_meta` verbatim, so a new field can be seen without first editing the parser. */
  meta?: Record<string, unknown> | null;
}

interface ParsedChoices {
  choices: AcpChoice[];
  dropped: number;
}

function toChoices(raw: unknown, listKey: string): ParsedChoices {
  const block = asRecord(raw);
  const list = block && Array.isArray(block[listKey]) ? (block[listKey] as unknown[]) : [];
  const out: AcpChoice[] = [];
  let dropped = 0;
  for (const item of list) {
    const row = asRecord(item);
    const id =
      typeof row?.modelId === 'string'
        ? row.modelId
        : typeof row?.id === 'string'
          ? row.id
          : null;
    if (!id) {
      dropped += 1;
      continue;
    }
    const meta = asPlainRecord(row._meta);
    out.push({
      id,
      name: typeof row.name === 'string' && row.name.trim() ? row.name : id,
      description: typeof row.description === 'string' ? row.description : null,
      metaKind: typeof meta?.kind === 'string' ? meta.kind : null,
      meta,
    });
  }
  return { choices: out, dropped };
}

function currentId(raw: unknown, key: string): string | null {
  const block = asRecord(raw);
  const value = block?.[key];
  return typeof value === 'string' ? value : null;
}

export interface AcpSessionChoices {
  models: AcpChoice[];
  currentModelId: string | null;
  modes: AcpChoice[];
  currentModeId: string | null;
  /** Modes that remain in the list but whose outside-the-folder gate has not been measured. */
  unverifiedModeIds: string[];
  droppedModeCount: number;
}

type OfferedModes = Pick<AcpSessionChoices, 'modes' | 'unverifiedModeIds'>;

export function readSessionChoices(result: Record<string, unknown>): AcpSessionChoices {
  const modelChoices = toChoices(result.models, 'availableModels');
  const modeChoices = toChoices(result.modes, 'availableModes');
  const modePartition = partitionModes(modeChoices.choices);
  const offered = { modes: modePartition.offered, unverifiedModeIds: modePartition.unverified };
  return {
    models: modelChoices.choices,
    currentModelId: currentId(result.models, 'currentModelId'),
    modes: modePartition.offered,
    currentModeId: leastAsking(offered, [currentId(result.modes, 'currentModeId'), ...modesAmongOptions(result.configOptions)]),
    unverifiedModeIds: modePartition.unverified,
    droppedModeCount: modeChoices.dropped + modePartition.dropped,
  };
}

/**
 * A gate-removing mode is shown as current but not re-listed (`use-acp-session.ts` raises `gate-off`);
 * an unadvertised mode is shown marked unchecked.
 */
export function applyCurrentMode(
  choices: AcpSessionChoices,
  modeId: string,
): AcpSessionChoices {
  const id = modeId.trim();
  if (!id) return choices;
  if (choices.modes.some((mode) => mode.id === id)) return { ...choices, currentModeId: id };
  if (!modeKeepsGate(id)) return { ...choices, currentModeId: id };
  return {
    ...choices,
    currentModeId: id,
    modes: [...choices.modes, { id, name: id, description: null, metaKind: null, meta: null }],
    unverifiedModeIds: choices.unverifiedModeIds.includes(id)
      ? choices.unverifiedModeIds
      : [...choices.unverifiedModeIds, id],
  };
}

/**
 * Whether the mode is measured to ask before each write, or to write nothing. Judged on the adapter's
 * own list, since the name alone leaves out the kind: a mode that is not on it does not count.
 */
export function modeAsks({ modes, unverifiedModeIds }: OfferedModes, modeId: string): boolean {
  return modes.some((mode) => mode.id === modeId) && !unverifiedModeIds.includes(modeId);
}

/** Whether the conversation is in a mode that asks; an adapter that states no modes has none that skips it. */
export function isInAskingMode(choices: AcpSessionChoices): boolean {
  if (choices.currentModeId === null) return choices.modes.length === 0;
  return modeAsks(choices, choices.currentModeId);
}

/** The current mode where the adapter stated it more than once: one that may not ask counts first. */
export function leastAsking(choices: OfferedModes, stated: readonly (string | null)[]): string | null {
  const modeIds = stated.filter((id) => id !== null);
  return modeIds.find((id) => !modeAsks(choices, id)) ?? modeIds[0] ?? null;
}

/** What a person may choose while every write must ask: a mode nobody has checked is not among it. */
export function askingChoices(choices: AcpSessionChoices): AcpSessionChoices {
  if (choices.unverifiedModeIds.length === 0) return choices;
  return { ...choices, modes: choices.modes.filter((mode) => !choices.unverifiedModeIds.includes(mode.id)), unverifiedModeIds: [] };
}

/**
 * The mode an update says the conversation is in now. Some adapters tell a move, also one Atlas asked
 * for, only among their own options. Null for an update that names none.
 */
export function modeToldBy(update: Record<string, unknown>, choices: OfferedModes): string | null {
  if (update.sessionUpdate === 'current_mode_update') return modeId(update.currentModeId);
  return update.sessionUpdate === 'config_option_update' ? leastAsking(choices, modesAmongOptions(update.configOptions)) : null;
}

function modesAmongOptions(configOptions: unknown): (string | null)[] {
  if (!Array.isArray(configOptions)) return [];
  return configOptions.map(asRecord).filter((row) => row.category === 'mode' || row.id === 'mode').map((option) => modeId(option.currentValue));
}

function modeId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
