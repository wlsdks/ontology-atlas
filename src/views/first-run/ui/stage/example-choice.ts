import { DOOR_EXAMPLE_IDS, type DoorExampleId } from './door-examples';

/** The example the door showed last: a display preference, never vault data. */
const LAST_EXAMPLE_STORAGE_KEY = 'atlas.door.example';

/** One example drawn uniformly from all but the one shown last, so no two launches in a row repeat. */
export function pickExample(previous: string | null, random: () => number): DoorExampleId {
  const choices = DOOR_EXAMPLE_IDS.filter((id) => id !== previous);
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
}

function readLastExample(): string | null {
  try {
    return window.localStorage.getItem(LAST_EXAMPLE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeLastExample(id: DoorExampleId): void {
  try {
    window.localStorage.setItem(LAST_EXAMPLE_STORAGE_KEY, id);
  } catch {
    // Storage refused: this launch still shows its pick; the next may repeat it.
  }
}

let launchPick: DoorExampleId | null = null;

/** This launch's example, picked once and remembered, so the door keeps it however often it mounts. */
export function launchExample(): DoorExampleId {
  if (launchPick === null) {
    launchPick = pickExample(readLastExample(), Math.random);
    writeLastExample(launchPick);
  }
  return launchPick;
}
