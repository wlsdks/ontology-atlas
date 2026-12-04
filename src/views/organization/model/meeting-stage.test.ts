import { describe, expect, it } from 'vitest';

import type { MeetingBrief, MeetingPerson } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { meetingStage } from './meeting-stage';

const SEAT = { slug: 'organization/roles/lead', title: 'Claims lead', holder: null, unit: null, lines: 0 };

function person(overrides: Partial<MeetingPerson> = {}): MeetingPerson {
  return { seat: { slug: SEAT.slug, title: SEAT.title }, ask: [], couldSettle: [], promised: [], owed: [], saidAbout: [], lastWord: [], lastWordMore: 0, ...overrides };
}

const brief = (overrides: Partial<MeetingBrief>): MeetingBrief => ({ seats: [SEAT], room: [], betweenThem: [], people: [], ...overrides });

describe('meetingStage', () => {
  it('is reading before the first answer and failed when the read failed', () => {
    expect(meetingStage(null, false)).toBe('reading');
    expect(meetingStage(null, true)).toBe('failed');
  });

  it('asks for the room when the folder has seats and none is ticked, and says where seats come from when it has none', () => {
    expect(meetingStage(brief({}), false)).toBe('noneTicked');
    expect(meetingStage(brief({ seats: [] }), false)).toBe('noSeats');
  });

  it('says nothing is on file only when no ticked seat has a line', () => {
    expect(meetingStage(brief({ room: [SEAT.slug], people: [person()] }), false)).toBe('nothingOnFile');
    expect(meetingStage(brief({ room: [SEAT.slug], people: [person(), person({ ask: [{ slug: 'organization/systems/ledger', title: 'Ledger', text: 'Who owns it?' }] })] }), false)).toBe('brief');
  });
});
