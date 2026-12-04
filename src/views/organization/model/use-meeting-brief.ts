import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeOrganizationMeetingBrief,
  type MeetingBrief,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { addressOfRoom } from './meeting-room';
import { todayStamp } from './use-organization-overview';

/** Outside the installed app nothing is read: the folder answers as holding no seat. */
const NO_BRIEF: MeetingBrief = { seats: [], room: [], betweenThem: [], people: [] };

/** One brief as read: the folder and room it was asked for, and the answer, `null` when the read failed. */
interface BriefRead {
  key: string;
  brief: MeetingBrief | null;
}

const keyOf = (rootPath: string, room: readonly string[]) => `${rootPath}\u0000${addressOfRoom(room)}`;

/**
 * The brief for the seats of `room` in the organization folder at `rootPath`. It is read when the
 * view opens and when the room changes; while `turnRunning` it is not read again, and it is read
 * once when the turn ends. One read is in flight at a time: a change meanwhile waits for it and is
 * read once after, with the room as it is then. A re-read keeps the last brief on screen; a read
 * that fails is `failed`, which `readNow` reads again.
 */
export function useMeetingBrief(rootPath: string | null, room: readonly string[], turnRunning: boolean) {
  const [read, setRead] = useState<BriefRead | null>(null);
  const wantedRef = useRef<{ rootPath: string; room: readonly string[] } | null>(null);
  const runningRef = useRef(false);
  const queuedRef = useRef(false);

  const start = useCallback(() => {
    const read = () => {
      const wanted = wantedRef.current;
      if (!wanted) return;
      if (runningRef.current) {
        queuedRef.current = true;
        return;
      }
      runningRef.current = true;
      const key = keyOf(wanted.rootPath, wanted.room);
      void nativeOrganizationMeetingBrief(wanted.rootPath, wanted.room, todayStamp())
        .then((brief) => brief ?? NO_BRIEF, () => null)
        .then((brief) => {
          runningRef.current = false;
          const now = wantedRef.current;
          // An answer for a room or folder the person has since left is not shown; the read queued after it is.
          if (now && keyOf(now.rootPath, now.room) === key) {
            setRead((last) => (brief === null && last?.brief && last.key.startsWith(`${now.rootPath}\u0000`) ? last : { key, brief }));
          }
          if (queuedRef.current) {
            queuedRef.current = false;
            read();
          }
        });
    };
    read();
  }, []);

  const roomKey = addressOfRoom(room);
  const askedRef = useRef<{ rootPath: string; roomKey: string } | null>(null);
  const missedTurnRef = useRef(false);
  useEffect(() => {
    if (!rootPath) {
      wantedRef.current = null;
      askedRef.current = null;
      return;
    }
    wantedRef.current = { rootPath, room: roomKey ? roomKey.split(',') : [] };
    const asked = askedRef.current;
    const sameFolder = asked?.rootPath === rootPath;
    if (turnRunning && sameFolder) {
      missedTurnRef.current = true;
      return;
    }
    if (sameFolder && asked.roomKey === roomKey && !missedTurnRef.current) return;
    missedTurnRef.current = false;
    askedRef.current = { rootPath, roomKey };
    start();
  }, [rootPath, roomKey, turnRunning, start]);

  const readNow = useCallback(() => start(), [start]);

  const shown = read && rootPath && read.key.startsWith(`${rootPath}\u0000`) ? read : null;
  return {
    brief: shown?.brief ?? null,
    /** The room, as the address writes it, the brief shown was read for. */
    briefFor: shown ? shown.key.slice(rootPath!.length + 1) : null,
    failed: shown !== null && shown.brief === null,
    readNow,
  };
}
