import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";
import type { useAcpRuntimeController } from './use-acp-runtime-controller';

import { resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import type { AnalysisCaptureContext } from "@/features/acp-session";
import { analysisGraphFromInsight, useAnalysisCapture } from "@/features/acp-session";
import { investigationCaptureContext } from '../gray-area/investigation-context';
import { isRecordedReviewRequest } from '@/widgets/analysis-workbench';
import { useCallback, useMemo, useState } from "react";
import { useTaskReviewBaseline } from "./use-task-review-baseline";

const everyRequestItReceives = () => true;
const NO_DOCS: readonly never[] = [];

interface Options {
  investigationBasis?:ReturnType<typeof useAcpRuntimeController>['investigationBasis'];
  topologyVaultReadModel: Pick<ReturnType<typeof useTopologyVaultReadModel>, "ontologyInsight" | "vault" | "gitVaultPath">;
}
/**
 * What the map's conversation records around a turn: a gray-area investigation it answers, and the
 * baseline its write review cards compare against.
 */
export function useTopologyTurnCapture({ topologyVaultReadModel, investigationBasis }: Options) {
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
  const investigationContext = useMemo(()=>investigationCaptureContext(meaningAnalysisContext,investigationBasis,gitVaultPath,vault.manifest?.docs??[]),[investigationBasis,gitVaultPath,vault.manifest,meaningAnalysisContext]);
  const ordinaryCapture = useAnalysisCapture(meaningAnalysisContext, isRecordedReviewRequest);
  const investigationCapture = useAnalysisCapture(investigationContext??meaningAnalysisContext, everyRequestItReceives);
  const [captureKind,setCaptureKind] = useState<'meaning'|'investigation'>('meaning');
  const analysisCapture = {
    ...(captureKind==='investigation'?investigationCapture:ordinaryCapture),
    onTurnStarted:useCallback((start:import('@/features/acp-session').AcpTurnStart)=>{
      const investigate=Boolean(investigationContext&&investigationBasis?.text===start.text);
      setCaptureKind(investigate?'investigation':'meaning');
      return (investigate?investigationCapture:ordinaryCapture).onTurnStarted(start);
    },[investigationContext,investigationBasis,investigationCapture,ordinaryCapture]),
  };
  return { meaningAnalysisContext, analysisCapture, captureTaskBaseline } as const;
}
