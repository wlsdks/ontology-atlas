import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { useCodeReaderRoom } from "../inspector/use-code-reader-room";
import { type ConversationDoors, useConversationStow } from "./use-conversation-stow";

function useDockWithReader(initial: ConversationDoors) {
  const room = useCodeReaderRoom();
  const [doors, setDoors] = useState(initial);
  const [mounted, setChatMounted] = useState(false);
  const door = (name: keyof ConversationDoors) => (open: boolean) => setDoors((current) => ({ ...current, [name]: open }));
  const agentDockOpen = doors.talkDockFrameOpen || doors.vaultAgentOpen || doors.talkPanelOpen;
  const { putAway, returnedOnItsOwn } = useConversationStow({
    room,
    agentDockOpen,
    doors,
    setTalkDockFrameOpen: door("talkDockFrameOpen"),
    setVaultAgentOpen: door("vaultAgentOpen"),
    setTalkPanelOpen: door("talkPanelOpen"),
    setChatMounted,
  });
  return { room, doors, openConversation: () => setDoors((current) => ({ ...current, talkDockFrameOpen: true, talkPanelOpen: true })), mounted, putAway, returnedOnItsOwn };
}

const conversationOpen: ConversationDoors = { talkDockFrameOpen: true, vaultAgentOpen: false, talkPanelOpen: true };
const allClosed: ConversationDoors = { talkDockFrameOpen: false, vaultAgentOpen: false, talkPanelOpen: false };

describe("useConversationStow", () => {
  it("puts the conversation away while the reader holds the room and brings it back as it was, without taking focus", () => {
    const { result } = renderHook(() => useDockWithReader(conversationOpen));
    act(() => result.current.room.hold());
    expect(result.current.doors).toEqual(allClosed);
    expect(result.current.putAway).toBe(true);
    act(() => result.current.room.release());
    expect(result.current.doors).toEqual(conversationOpen);
    expect(result.current.putAway).toBe(false);
    expect(result.current.mounted).toBe(true);
    expect(result.current.returnedOnItsOwn).toBe(true);
  });

  it("gives the room back when the person opens the conversation meanwhile, and restores nothing after", () => {
    const { result } = renderHook(() => useDockWithReader(conversationOpen));
    act(() => result.current.room.hold());
    act(() => result.current.openConversation());
    expect(result.current.room.state).toBe("withdrawn");
    expect(result.current.putAway).toBe(false);
    act(() => result.current.room.release());
    expect(result.current.doors).toEqual({ ...allClosed, talkDockFrameOpen: true, talkPanelOpen: true });
    expect(result.current.returnedOnItsOwn).toBe(false);
  });
});
