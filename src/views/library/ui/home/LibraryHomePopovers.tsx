import type { RefObject, Dispatch, SetStateAction } from "react";
import { useTranslations } from "use-intl";
import { type LibraryUiModel, type RetainedAnswer } from "@/features/library";
import type { AnswerReview } from "@/shared/lib/open-vault/library-protocol";
import type { AnswerRewrite } from "../../lib/questions/answer-rewrites";
import { libraryProviderDisclosure } from "../../lib/compile/compile-availability";
import { useLibraryAgent } from "../../lib/agent/use-library-agent";
import { LibraryStage } from "../compile/LibraryStage";
import { LibraryQuestions } from "../questions/LibraryQuestions";
import { LibraryUsageRows } from "../first-run/LibraryUsageRows";
import { LibraryHomePopover } from "./LibraryHomePopover";
import type { LibrarySelection, LibraryHomeSurface } from "../../model/library-selection";
import type { useLibrarySources } from "../../model/sources/use-library-sources";
import type { useLibraryHome } from "../../model/home/use-library-home";
import type { useLibraryTurns } from "../../model/turns/use-library-turns";

export function LibraryHomePopovers({
  t, homeSurface, setHomeSurface, guideDoorRef, questionsDoorRef,
  choose, busy, model, retainedAnswers, answerReviews, answerRewrites,
  retainedAnswerSlugs, agent, closeHomeSurface, handleCompile, sources, home, turns, agentDoor,
  folderName,
}: {
  t: ReturnType<typeof useTranslations<"library">>;
  /** The open folder's name, for Usage's rows. */
  folderName: string;
  homeSurface: LibraryHomeSurface;
  setHomeSurface: Dispatch<SetStateAction<LibraryHomeSurface>>;
  guideDoorRef: RefObject<HTMLButtonElement | null>;
  questionsDoorRef: RefObject<HTMLButtonElement | null>;
  choose: (next: LibrarySelection) => void;
  busy: boolean;
  model: LibraryUiModel;
  retainedAnswers: readonly RetainedAnswer[];
  answerReviews: ReadonlyMap<string, AnswerReview>;
  answerRewrites: ReadonlyMap<string, AnswerRewrite>;
  retainedAnswerSlugs: Set<string>;
  agent: ReturnType<typeof useLibraryAgent>;
  closeHomeSurface: () => void;
  handleCompile: () => void;
  sources: ReturnType<typeof useLibrarySources>;
  home: ReturnType<typeof useLibraryHome>;
  turns: ReturnType<typeof useLibraryTurns>;
  /** The app has no agent to write with, so a blocked write names the agents page. */
  agentDoor: boolean;
}) {
  const { sourceImportFeedback, handleAddFiles, handleFindDocuments } = sources;
  const { closeGuide } = home;
  const { handleLint, agentOnlyReason } = turns;
  const providerDisclosure = libraryProviderDisclosure({ route: agent.route }, t);
  return (
    <>
      <LibraryHomePopover
        open={homeSurface === "guide"}
        onClose={closeGuide}
        anchorRef={guideDoorRef}
        title={t("home.guide")}
        testId="library-guide-popover"
        t={t}
      >
        <LibraryStage
          model={model}
          route={agent.route}
          agentLabel={agent.runtime?.label ?? null}
          localModel={agent.localModel}
          brain={agent.brain}
          brainChoosable={agent.brainChoosable}
          onChooseBrain={agent.chooseBrain}
          onAddFiles={handleAddFiles}
          addFilesFeedback={homeSurface === 'guide' ? sourceImportFeedback : 'idle'}
          onFindDocuments={handleFindDocuments}
          onCompile={handleCompile}
          onLint={agent.route === "agent" ? handleLint : null}
          lintBlockedReason={agentOnlyReason}
          lintBlockedReasonId={null}
          providerDisclosure={providerDisclosure}
          agentDoor={agentDoor}
          onOpenWiki={(slug) => { closeGuide(); choose({ kind: "wiki", slug }); }}
          answerSlugs={retainedAnswerSlugs}
          busy={busy}
          questions={null}
          t={t}
        />
        <LibraryUsageRows folderName={folderName} t={t} />
      </LibraryHomePopover>
      <LibraryHomePopover
        open={homeSurface === "questions"}
        onClose={closeHomeSurface}
        anchorRef={questionsDoorRef}
        title={t("answers.title")}
        testId="library-questions-popover"
        t={t}
      >
        <div className="px-4 py-3">
          <LibraryQuestions
            answers={retainedAnswers}
            reviews={answerReviews}
            rewrites={answerRewrites}
            onOpen={(slug) => { setHomeSurface(null); choose({ kind: "wiki", slug }); }}
            onAsk={agent.route === "agent" ? () => { setHomeSurface(null); agent.setOpen(true); } : null}
            askBlockedReason={agentOnlyReason}
            askBlockedReasonId={null}
            agentDoor={agentDoor}
            headingHidden
            t={t}
          />
        </div>
      </LibraryHomePopover>
    </>
  );
}
