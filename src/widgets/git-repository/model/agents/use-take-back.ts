import { useRef, useState } from "react";

import type { Acts } from "@/shared/lib/atlas-client/call";
import { offer, press } from "@/shared/lib/atlas-client/act";

import { plannedFolders, type PlannedFolder } from "../../lib/agents/planned";
import { asOwnAct } from "../own-acts";
import { readAgentChanges } from "./use-agent-changes";

type Input = Acts["agent_changes_take_back"]["input"];
type Place = Input["place"];
const workItOut = (input: Input) => offer("agent_changes_take_back", input);
type Offered = Extract<Awaited<ReturnType<typeof workItOut>>, { kind: "ok" }>["value"];
type Failure = { code: string };

/** What a person was asked, while the question stands. */
export interface AskedBack {
  picked: readonly string[];
  /** It brings back what was taken back. */
  bringsBack: boolean;
  /** The agent worked in another folder than the open one, so the place can be chosen. */
  hasOwnFolder: boolean;
  place: Place;
  /** `null` while it is worked out. */
  answer: { kind: "planned"; offered: Offered; folders: PlannedFolder[] } | { kind: "refused"; failure: Failure } | null;
  isPressed: boolean;
}

/** What the last press came to. */
export interface SaidBack {
  /** What was picked for it. */
  picked: readonly string[];
  bringsBack: boolean;
  files: number;
  /** Some of it is, or may be, in the folder the person has open. */
  isHere: boolean;
  /** The other folders it is, or may be, in. */
  elsewhere: readonly string[];
  moved: readonly string[];
  /** A commit made now would hold these as they were before. */
  stagedApart: readonly string[];
  /** By which it is taken back in turn. */
  ids: readonly string[];
  /** Folders in which nothing was changed, and why. */
  failures: readonly Failure[];
  /** Whether some of it was changed is not known. */
  isUnknown: boolean;
}

export interface TakeBack {
  asked: AskedBack | null;
  said: SaidBack | null;
  ask: (of: Pick<AskedBack, "picked" | "bringsBack" | "hasOwnFolder">) => void;
  setPlace: (place: Place) => void;
  again: () => void;
  cancel: () => void;
  go: () => Promise<void>;
  closeSaid: () => void;
}

/** Works out what taking back would do, shows that, and does it with the press. */
export function useTakeBack(vaultPath: string, onDone: () => void): TakeBack {
  const [asked, setAsked] = useState<AskedBack | null>(null);
  const [said, setSaid] = useState<SaidBack | null>(null);
  /** The question an answer belongs to: a later one makes it late. */
  const turn = useRef(0);
  const workOut = async (question: Omit<AskedBack, "answer" | "isPressed">) => {
    const mine = ++turn.current;
    setAsked({ ...question, answer: null, isPressed: false });
    const reply = await workItOut({ repositoryPath: vaultPath, picked: [...question.picked], place: question.place });
    if (mine !== turn.current) return;
    setAsked({
      ...question,
      isPressed: false,
      answer: reply.kind === "ok" ? { kind: "planned", offered: reply.value, folders: plannedFolders(reply.value.shown) } : { kind: "refused", failure: reply.failure },
    });
  };
  const cancel = () => {
    turn.current += 1;
    setAsked(null);
  };
  const go = async () => {
    if (asked?.answer?.kind !== "planned" || asked.isPressed) return;
    const { offered } = asked.answer;
    const mine = turn.current;
    setAsked({ ...asked, isPressed: true });
    const pressed = await asOwnAct(vaultPath, async () => {
      const answer = await press(offered);
      await readAgentChanges(vaultPath);
      return answer;
    });
    onDone();
    if (mine !== turn.current) return;
    if (pressed.kind === "failed") {
      setAsked({ ...asked, isPressed: false, answer: { kind: "refused", failure: pressed.failure } });
      return;
    }
    turn.current += 1;
    setAsked(null);
    const ended = pressed.kind === "ok" ? pressed.value : [];
    const did = ended.flatMap((one) => (one.kind === "done" ? [one.did] : []));
    const isUnknown = pressed.kind === "unknown" || ended.some((one) => one.kind === "unknown");
    const stands = asked.answer.folders.filter(({ folder, goes }) => did.some((one) => one.folder === folder && one.files > 0) || (isUnknown && goes.length > 0 && !did.some((one) => one.folder === folder)));
    setSaid({
      picked: asked.picked,
      isHere: stands.some(({ isHere }) => isHere),
      elsewhere: stands.filter(({ isHere }) => !isHere).map(({ folder }) => folder),
      bringsBack: asked.bringsBack,
      files: did.reduce((sum, one) => sum + one.files, 0),
      moved: did.flatMap((one) => one.moved),
      stagedApart: did.flatMap((one) => one.stagedApart),
      ids: did.flatMap((one) => (one.id === null ? [] : [one.id])),
      failures: ended.flatMap((one) => (one.kind === "not-done" ? [one.failure] : [])),
      isUnknown,
    });
  };
  return {
    asked,
    said,
    ask: (of) => {
      setSaid(null);
      void workOut({ ...of, place: "where-it-worked" });
    },
    setPlace: (place) => {
      if (asked !== null && !asked.isPressed) void workOut({ picked: asked.picked, bringsBack: asked.bringsBack, hasOwnFolder: asked.hasOwnFolder, place });
    },
    again: () => {
      if (asked !== null) void workOut({ picked: asked.picked, bringsBack: asked.bringsBack, hasOwnFolder: asked.hasOwnFolder, place: asked.place });
    },
    cancel,
    go,
    closeSaid: () => setSaid(null),
  };
}
