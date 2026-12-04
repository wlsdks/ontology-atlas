import type { MeetingBrief, MeetingPerson } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** What the right side of the meeting view shows. */
export type MeetingStage = 'reading' | 'failed' | 'noSeats' | 'noneTicked' | 'nothingOnFile' | 'brief';

/** The seat has no line in any section of the brief. */
export function hasNothingOnFile(person: MeetingPerson): boolean {
  return person.ask.length === 0
    && person.couldSettle.length === 0
    && person.promised.length === 0
    && person.owed.length === 0
    && person.saidAbout.length === 0
    && person.lastWord.length === 0;
}

export function meetingStage(brief: MeetingBrief | null, failed: boolean): MeetingStage {
  if (failed) return 'failed';
  if (!brief) return 'reading';
  if (brief.seats.length === 0) return 'noSeats';
  if (brief.people.length === 0) return 'noneTicked';
  if (brief.betweenThem.length === 0 && brief.people.every(hasNothingOnFile)) return 'nothingOnFile';
  return 'brief';
}
