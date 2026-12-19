import { useEffect, useRef } from "react";
import { heldFolderOf, useDataSourceMode, useLocalVaultState, useOpenFolderManifest, useVaultIdentityScope } from "@/entities/vault-session";
import {
  getChangeBaseline,
  keepChangeBaseline,
  renewFirstForms,
  restorePersistedBaseline,
  setChangeBaselineScope,
  shouldAutoMarkBaseline,
} from "@/entities/knowledge-graph";
import { markOpenVault, renewBaseline } from "@/shared/lib/open-vault/tauri-open-vault-graph";
import { useOntologyInsight } from "../model/use-ontology-insight";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { isOutdatedCode } from "@/shared/lib/open-vault/use-held-answer";

/** Per scope, not per mount, or a folder switch compares one vault's baseline against another's graph. Once, so an explicit Clear is not re-marked. */
export function OntologyLiveBaselineInit() {
  const mode = useDataSourceMode();
  const { example } = useLocalVaultState("example");
  const { insight } = useOntologyInsight();
  const vaultScope = useVaultIdentityScope();
  const identity = heldFolderOf(useOpenFolderManifest())?.identity ?? null;
  const handledScopeRef = useRef<string | null>(null);

  useEffect(() => {
    if (!insight) return;
    if (handledScopeRef.current === vaultScope) return;
    setChangeBaselineScope(vaultScope);
    handledScopeRef.current = null;
    // The example is read only, and reading it leaves nothing on the computer.
    if (identity === null || example) return;
    // A revision that replaced this one starts over with its own; nothing of this one is kept.
    let current = true;
    const settle = async () => {
      // Not renewed, the baseline kept on disk is read as it was.
      await renewFirstForms((first) => renewBaseline(identity, first)).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
      if (!current) return;
      const isKept = restorePersistedBaseline(insight.nodes) || getChangeBaseline() !== null;
      if (shouldAutoMarkBaseline({ mode, hasBaseline: isKept, nodeCount: insight.nodes.length })) {
        const marked = await markOpenVault(identity, Date.now());
        if (!current) return;
        keepChangeBaseline(marked);
      }
      handledScopeRef.current = vaultScope;
    };
    settle().catch((error: unknown) => {
      // Refused as the folder moved on: the next revision runs this again.
      if (!isOutdatedCode(failureCodeOf(error) ?? '')) reportWebviewError('unhandledrejection', error);
    });
    return () => {
      current = false;
    };
  }, [mode, example, insight, vaultScope, identity]);

  return null;
}
