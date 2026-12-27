import { useCallback, useEffect } from "react";
import { useTranslations } from "use-intl";

import { useMediaQuery } from "@/shared/lib/use-media-query";
import type { AnswerFold } from "@/widgets/agent-talk-panel";

import { DOCK_COLUMN_QUERY } from "../../lib/agent/dock-column";
import type { AnswerRewrite, RewriteTurn } from "../../lib/questions/answer-rewrites";
import type { LibrarySelection } from "../library-selection";
import type { RetainedLibraryAnswer } from "./library-answer";
import type { LibraryAgentOpeningRequest } from "./library-turn-requests";
import { useKeptDeskState } from "./kept-desk-state";

/**
 * The last request whose answer is read outside the conversation: a report on the question desk, or a new
 * answer beside the saved one it is about. `saved` is the page it became.
 */
export type AnswerPlace = { request: string; saved: string | null } & ({ kind: "report" } | { kind: "answer"; about: string });

/** Where that answer is now: on the desk, on a page, or nowhere but in the conversation. */
export function whereAnswerStands(place: AnswerPlace | null, { isReportRunning, isReportShown, rewriting, rewrites, knownSlugs }: {
  isReportRunning: boolean;
  isReportShown: boolean;
  rewriting: Pick<RewriteTurn, "slug"> | null;
  rewrites: ReadonlyMap<string, Pick<AnswerRewrite, "phase">>;
  knownSlugs: ReadonlySet<string>;
}): { page: string | null } | null {
  if (!place) return null;
  if (place.kind === "report" && (isReportRunning || isReportShown)) return { page: null };
  if (place.kind === "answer" && (rewriting?.slug === place.about || rewrites.get(place.about)?.phase === "ready")) return { page: place.about };
  return place.saved !== null && knownSlugs.has(place.saved) ? { page: place.saved } : null;
}

const NOWHERE = null;

/** Keeps the place for the session, so coming back to the Library finds the conversation as short as it was left. */
export function useAnswerPlace(vaultScope: string) {
  const [place, setPlace] = useKeptDeskState<AnswerPlace | null>(vaultScope, "answerPlace", NOWHERE);
  const reportAsked = useCallback((request: string) => setPlace({ kind: "report", request, saved: null }), [setPlace]);
  const rewriteAsked = useCallback((request: string, about: string) => setPlace({ kind: "answer", request, about, saved: null }), [setPlace]);
  const answerSaved = useCallback((answer: Pick<RetainedLibraryAnswer, "origin">, slug: string) => {
    if (answer.origin === "question-report") setPlace((current) => (current?.kind === "report" ? { ...current, saved: slug } : current));
  }, [setPlace]);
  return { place, setPlace, reportAsked, rewriteAsked, answerSaved };
}

/** What the conversation keeps of an answer that is read elsewhere on the screen. */
export function useAnswerFold({ answers, openingRequest, turnRunning, isReportShown, rewriting, rewrites, knownSlugs, isDeskVisible, selected, choose, showDesk, closeDock }: {
  answers: ReturnType<typeof useAnswerPlace>;
  openingRequest: LibraryAgentOpeningRequest | null;
  turnRunning: boolean;
  /** The desk draws the report now, or would if it were on screen. */
  isReportShown: boolean;
  rewriting: RewriteTurn | null;
  rewrites: ReadonlyMap<string, AnswerRewrite>;
  knownSlugs: ReadonlySet<string>;
  isDeskVisible: boolean;
  selected: LibrarySelection;
  choose: (next: LibrarySelection) => void;
  showDesk: () => void;
  closeDock: () => void;
}): AnswerFold | null {
  const t = useTranslations("agentTalk");
  const isColumn = useMediaQuery(DOCK_COLUMN_QUERY);
  const { place, setPlace } = answers;

  // Once it is used, the draft is gone and only its page's name tells where the answer went.
  const ready = place?.kind === "answer" ? rewrites.get(place.about) : undefined;
  const drafted = ready?.phase === "ready" ? ready.draft.page.slug : null;
  useEffect(() => {
    if (drafted) setPlace((current) => (current && current.saved !== drafted ? { ...current, saved: drafted } : current));
  }, [drafted, setPlace]);

  if (openingRequest?.kind === "lint") {
    return { request: openingRequest.text, line: t("checkAnswerLine"), doorLabel: t("checkAnswerDoor"), onOpen: () => choose({ kind: "report" }) };
  }
  const isReportRunning = turnRunning && openingRequest?.text === place?.request;
  const stands = whereAnswerStands(place, { isReportRunning, isReportShown, rewriting, rewrites, knownSlugs });
  if (!place || !stands) return null;
  const { page } = stands;
  const isInSight = isColumn && (page === null ? isDeskVisible : selected?.kind === "wiki" && selected.slug === page);
  return {
    request: place.request,
    inReader: place.kind,
    onOpen: isInSight ? null : () => {
      if (page === null) showDesk();
      else choose({ kind: "wiki", slug: page });
      if (!isColumn) closeDock();
    },
  };
}
