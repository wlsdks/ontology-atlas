import { useEffect } from "react";
import { useLocale, useTranslations } from "use-intl";
import { useNavigate } from '@tanstack/react-router';
import { useLocalVaultState, useVaultSessionIdentityScope } from "@/entities/vault-session";
import { deskSentence, useVectorRun, useVectorRunStageShown, type VectorRun } from "@/features/vault-vectors";
import { workRuns, type MeaningRunObservation } from "@/features/work-run";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { navigateWithCrossfade } from "@/shared/lib/navigation/route-crossfade";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { withSearch } from "@/shared/lib/navigation/app-address";
import { deadline } from "@/shared/lib/scheduling/delays";

const WIKI_DESK_ADDRESS = withSearch(DESTINATION_ADDRESS.library, { tab: "wiki" });
const DESK_FIELD_WAIT_MS = 4_000;

function observationOf(run: VectorRun | null, failure: string | null): MeaningRunObservation | null {
  if (run === null) return null;
  const phase = run.phase === "stopped" && run.failure !== null ? "failed" : run.phase;
  if (phase === "off" || phase === "notSetUp") return null;
  return {
    phase,
    updating: run.updating,
    quiet: run.quiet,
    filesDone: run.filesDone,
    filesTotal: run.filesTotal,
    bytes: run.model ? { done: run.model.doneBytes, total: run.model.totalBytes } : null,
    reading: run.currentPath,
    minutesLeft: run.minutesLeft,
    failure,
    pressed: run.pressed,
  };
}

function focusDeskFieldWhenDrawn() {
  const field = () => document.querySelector<HTMLInputElement>('#main [data-testid="question-desk-input"]');
  const focus = () => {
    const input = field();
    if (!input || input.getClientRects().length === 0) return false;
    input.focus({ preventScroll: false });
    return true;
  };
  if (focus()) return;
  const observer = new MutationObserver(() => {
    if (focus()) stop();
  });
  const giveUp = deadline(() => stop(), DESK_FIELD_WAIT_MS);
  function stop() {
    observer.disconnect();
    giveUp();
  }
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
}

export function MeaningRunSeat() {
  const vault = useLocalVaultState("handle");
  const folder = useVaultSessionIdentityScope();
  const rootPath = vault.handle ? (getTauriVaultRootPath(vault.handle) ?? null) : null;
  const run = useVectorRun(rootPath);
  const stageShown = useVectorRunStageShown(rootPath);
  const navigate = useNavigate({ from: '/$locale' });
  const t = useTranslations("library.questionDesk.meaning");
  const locale = useLocale();
  // The desk's own sentence, so the seat and the desk never word one failure two ways.
  const failure = run?.failure ? deskSentence(t, locale, run.failure) : null;

  useEffect(() => {
    workRuns.observeMeaning(folder, observationOf(run, failure), stageShown, Date.now());
  }, [folder, run, failure, stageShown]);

  const stop = run?.stop ?? null;
  useEffect(() => {
    workRuns.setMeaningStop(stop);
  }, [stop]);
  useEffect(() => () => workRuns.setMeaningStop(null), []);

  useEffect(() => {
    workRuns.setMeaningDoor((kind) => {
      navigateWithCrossfade(WIKI_DESK_ADDRESS, () => void navigate(WIKI_DESK_ADDRESS));
      if (kind === "ask") focusDeskFieldWhenDrawn();
    });
    return () => workRuns.setMeaningDoor(null);
  }, [navigate]);

  return null;
}
