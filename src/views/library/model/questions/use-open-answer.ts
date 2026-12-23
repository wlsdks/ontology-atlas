import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";

import type { LibraryOriginalLink, VaultDoc } from "@/entities/docs-vault";
import type { LibraryUiModel } from "@/features/library";
import type { AnswerReview } from "@/shared/lib/open-vault/library-protocol";

import type { AnswerRewrite } from "../../lib/questions/answer-rewrites";
import type { ReaderLanding } from "../reader/reader-landing";
import { answerBandState } from "./answer-band";

export interface AnswerDraftPage {
  doc: VaultDoc;
  originals: readonly LibraryOriginalLink[];
  /** What the reader draws of it; the band over it says the rest. */
  reading: string;
}

/** Which question a saved answer answers: the older, the new and the current answer to it are one thread. */
export function answerThreadOf(answer: VaultDoc | null): string | null {
  const thread = answer?.frontmatter.answer_thread;
  return typeof thread === "string" ? thread : answer?.slug ?? null;
}

function draftPage(answer: VaultDoc, rewrite: Extract<AnswerRewrite, { phase: "ready" }>, sources: LibraryUiModel["sources"]): AnswerDraftPage {
  const { page, frontmatter, reading } = rewrite.draft;
  const listed = Array.isArray(frontmatter.sources) ? frontmatter.sources.filter((path): path is string => typeof path === "string") : [];
  const states = new Map(sources.map((row) => [row.path, row.state] as const));
  return {
    doc: { ...answer, slug: page.slug, path: page.path, frontmatter, mtime: undefined },
    originals: listed.map((path) => ({ path, name: path.split("/").pop() || path, state: states.get(path) ?? null })),
    reading,
  };
}

/**
 * The open saved answer with the new one that may wait for it. The draft takes the reader as it
 * arrives, unless the person has read past the band: then the text stays still and the band says so.
 */
export function useOpenAnswer({ answer, replacedBy, rewrites, reviews, sources, articleScrollRef, landingRef }: {
  /** The saved answer the reader has open; null for any other page. */
  answer: VaultDoc | null;
  replacedBy: { slug: string; says: string } | null;
  rewrites: ReadonlyMap<string, AnswerRewrite>;
  reviews: ReadonlyMap<string, AnswerReview>;
  sources: LibraryUiModel["sources"];
  articleScrollRef: RefObject<HTMLElement | null>;
  landingRef: RefObject<ReaderLanding | null>;
}) {
  const slug = answer?.slug ?? null;
  const rewrite = (slug !== null && !replacedBy ? rewrites.get(slug) : undefined) ?? null;
  const waiting = rewrite?.phase === "ready" ? rewrite.draft.page.slug : null;
  /** `isRead` is null from a draft's arrival under an open answer until its page has been looked at. */
  const [place, setPlace] = useState<{ slug: string | null; waiting: string | null; isRead: boolean | null }>({ slug, waiting, isRead: true });
  if (place.slug !== slug || place.waiting !== waiting) setPlace({ slug, waiting, isRead: place.slug === slug ? null : true });
  const bandRef = useRef<HTMLDivElement>(null);
  const readDraft = useCallback(() => setPlace((current) => ({ ...current, isRead: true })), []);
  const readSaved = useCallback(() => setPlace((current) => ({ ...current, isRead: false })), []);
  const isUnplaced = waiting !== null && place.isRead === null;

  // Before the frame is painted, so the older answer is never drawn on the way to the new one.
  useLayoutEffect(() => {
    if (!isUnplaced) return;
    const scroller = articleScrollRef.current;
    const band = bandRef.current;
    const isPastBand = scroller && band && band.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().top;
    if (!isPastBand) landingRef.current = { slug: waiting, top: scroller?.scrollTop ?? 0 };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the drawn page says whether the person has read past the band.
    setPlace((current) => ({ ...current, isRead: !isPastBand }));
  }, [articleScrollRef, isUnplaced, landingRef, waiting]);

  const readsDraft = waiting !== null && place.isRead === true;
  const draft = useMemo(
    () => (answer && readsDraft && rewrite?.phase === "ready" ? draftPage(answer, rewrite, sources) : null),
    [answer, readsDraft, rewrite, sources],
  );
  const asks = (slug !== null ? reviews.get(slug) : undefined) ?? null;
  const { slug: currentSlug = null, says = "" } = replacedBy ?? {};
  const band = useMemo(
    () => (slug === null ? null : answerBandState({ replacedBy: currentSlug === null ? null : { slug: currentSlug, says }, rewrite, asks, readsDraft, isUnplaced })),
    [asks, currentSlug, isUnplaced, readsDraft, rewrite, says, slug],
  );
  return {
    band, bandRef, draft, readDraft, readSaved,
    thread: answerThreadOf(answer),
  };
}
