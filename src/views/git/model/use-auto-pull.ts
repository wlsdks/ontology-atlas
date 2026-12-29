import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import { askAutoPull, lookAutoPull, markAutoPullSeen, readAutoPull, setAutoPull, type AutoPullNow } from "@/shared/lib/git/auto-pull";
import { useAutoPullNews } from "@/shared/lib/git/auto-pull-news";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";

export interface AutoPullReading {
  /** The last answer; `null` before the first. */
  now: AutoPullNow | null;
  /** The newest read had no answer, so `now` may be old. */
  isUnread: boolean;
}

/**
 * How Auto-pull stands in this repository. Read again whenever Rust says that some repository changed, and with
 * each `standing`, which names what the bar shows: the branch, its commits and the act that runs.
 */
export function useAutoPull({ vaultPath, standing, touched, isOnScreen, onMoved }: {
  /** `null` where there is nothing to pull into. */
  vaultPath: string | null;
  standing: string;
  /** Another one whenever what holds the branch back may have ended: its commits, files or an act of this page. */
  touched: string;
  isOnScreen: () => boolean;
  /** Atlas moved the branch by itself since the last answer. */
  onMoved: () => void;
}) {
  const [now, remember] = useArrivalMemory<AutoPullNow | null>(vaultPath && `${vaultPath}:git-auto-pull`, null);
  const [unreadOf, setUnreadOf] = useState<string | null>(null);
  const [isSetting, setSetting] = useState(false);
  const { changes } = useAutoPullNews();
  const asked = useRef(0);
  const lastMove = useRef<{ vaultPath: string; at: string | null } | null>(null);
  const tellOfMove = useEffectEvent(onMoved);

  const read = useCallback(async () => {
    if (vaultPath === null) return;
    asked.current += 1;
    const mine = asked.current;
    const reply = await readAutoPull(vaultPath);
    if (mine !== asked.current || !isOnScreen()) return;
    setUnreadOf(reply.kind === "ok" ? null : vaultPath);
    if (reply.kind === "ok") remember(reply.value);
  }, [vaultPath, isOnScreen, remember]);
  useEffect(() => void read(), [read, changes, standing]);
  const isOn = now?.isOn === true;
  // By itself Atlas looks once a minute, and until then the panel would repeat what the person has just done.
  useEffect(() => {
    if (vaultPath !== null && isOn) void lookAutoPull(vaultPath);
  }, [vaultPath, isOn, touched]);

  useEffect(() => {
    if (vaultPath === null || now === null) return;
    const at = now.moves[0]?.at ?? null;
    const before = lastMove.current;
    lastMove.current = { vaultPath, at };
    if (before?.vaultPath === vaultPath && before.at !== at) tellOfMove();
  }, [vaultPath, now]);

  /** Answers whether the switch stands as it was asked to. */
  const set = async (isOn: boolean): Promise<boolean> => {
    if (vaultPath === null || isSetting) return true;
    setSetting(true);
    const pressed = await setAutoPull(vaultPath, isOn);
    await read();
    setSetting(false);
    return pressed.kind === "ok" && pressed.value.every((became) => became.kind === "done");
  };
  /** The person looks at the list of moves, so the newest is news no more. */
  const see = async () => {
    if (vaultPath === null || now?.state.kind !== "brought") return;
    await markAutoPullSeen(vaultPath);
    await read();
  };
  /** What comes of it is told as any change of the state is. */
  const ask = () => void (vaultPath !== null && askAutoPull(vaultPath));
  return { now, isUnread: unreadOf !== null && unreadOf === vaultPath, isSetting, set, see, ask };
}
