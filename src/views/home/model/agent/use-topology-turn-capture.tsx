import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";
import type { useAcpRuntimeController } from './use-acp-runtime-controller';

import { resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import type { AnalysisCaptureContext } from "@/features/acp-session";
import { analysisGraphFromInsight, useAnalysisCapture } from "@/features/acp-session";
import { questionCaptureContext } from '../map-features/capture-context';
import { isKeptRequest } from './kept-request';
import { useCallback, useMemo, useState } from "react";
import { useTaskReviewBaseline } from "./use-task-review-baseline";

const everyRequestItReceives = () => true;
const NO_DOCS: readonly never[] = [];

interface Options {
  questionBasis: ReturnType<typeof useAcpRuntimeController>['questionBasis'];
  topologyVaultReadModel: Pick<ReturnType<typeof useTopologyVaultReadModel>, "ontologyInsight" | "vault" | "gitVaultPath">;
}
/**
 * What the map's conversation records around a turn: a question of a panel it answers, and the
 * baseline its write review cards compare against.
 */
export function useTopologyTurnCapture({ topologyVaultReadModel, questionBasis }: Options) {
  const { ontologyInsight, vault, gitVaultPath } = topologyVaultReadModel;

  const meaningAnalysisContext = useMemo<AnalysisCaptureContext>(() => {
    const project = (ontologyInsight?.nodes ?? []).filter((node) => node.kind === 'project');
    const projectSlug = project.length === 1 ? resolveNodeAgentTarget(project[0]).ref : null;
    const projectDoc = vault.manifest?.docs.find((doc) => doc.slug === projectSlug);
    return {
      mode: 'meaning', surface: 'map', handle: vault.handle,
      writable: vault.status === 'loaded',
      fileHandles: vault.fileHandles,
      scope: {
        projectSlug,
        projectUid: typeof projectDoc?.frontmatter.uid === 'string' ? projectDoc.frontmatter.uid : null,
        targetSlugs: [], profileSlug: null
      },
      graph: analysisGraphFromInsight(ontologyInsight),
      sourceFingerprint: null, profileHash: null,
    };
  }, [ontologyInsight, vault.handle, vault.manifest, vault.status, vault.fileHandles]);
  const captureTaskBaseline = useTaskReviewBaseline({
    handle: vault.handle,
    vaultRoot: gitVaultPath,
    fileHandles: vault.fileHandles,
    docs: vault.manifest?.docs ?? NO_DOCS,
    nodes: ontologyInsight?.nodes ?? [],
    projectSlug: meaningAnalysisContext.scope.projectSlug,
  });
  const questionContext = useMemo(()=>questionCaptureContext(meaningAnalysisContext,questionBasis,gitVaultPath,vault.manifest?.docs??[]),[questionBasis,gitVaultPath,vault.manifest,meaningAnalysisContext]);
  const ordinaryCapture = useAnalysisCapture(meaningAnalysisContext, isKeptRequest);
  const questionCapture = useAnalysisCapture(questionContext??meaningAnalysisContext, everyRequestItReceives);
  const [captureKind,setCaptureKind] = useState<'meaning'|'question'>('meaning');
  const analysisCapture = {
    ...(captureKind==='question'?questionCapture:ordinaryCapture),
    onTurnStarted:useCallback((start:import('@/features/acp-session').AcpTurnStart)=>{
      const isQuestion=Boolean(questionContext&&questionBasis?.text===start.text);
      setCaptureKind(isQuestion?'question':'meaning');
      return (isQuestion?questionCapture:ordinaryCapture).onTurnStarted(start);
    },[questionContext,questionBasis,questionCapture,ordinaryCapture]),
  };
  return { meaningAnalysisContext, analysisCapture, captureTaskBaseline } as const;
}
