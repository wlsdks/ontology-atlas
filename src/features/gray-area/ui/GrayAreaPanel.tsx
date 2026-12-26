import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState, useReviewMark } from '@/entities/vault-session';
import type { RecordedAnalysis } from '@/shared/contract/vault';
import { oneLine } from '@/shared/lib/agent-request/data-block';
import { withRequestLine } from '@/shared/lib/agent-request/request-line';
import type { MapPanelProps } from '@/shared/lib/features/map-seat';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { checkGrayAreaEvidence, type GrayAreaSnapshot } from '../model/tauri-gray-area';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { findingKey, type GrayAreaCandidate } from '../model/candidates';
import { selectionOf } from '../model/check/checked-scope';
import { forgetGrayArea, selectionMemoryKey } from '../model/check/forget';
import type { GrayAreaSelection } from '../model/check/use-gray-area-check';
import { answerRecordOf } from '../model/investigation/answer-record';
import { useInvestigationHistory } from '../model/investigation/use-investigation-history';
import { ConnectCheckedCode } from './ConnectCheckedCode';
import { GrayAreaInspector } from './GrayAreaInspector';

const NO_DOCS: VaultDoc[] = [];

/** The check of what the ontology misses, for the concepts chosen on the map. */
export function GrayAreaPanel(props: MapPanelProps) {
  const { open, opening, onExited } = props;
  // Held here, so a review's notice keeps its Undo after the panel closed.
  const review = useReviewMark();
  const [isGone, setIsGone] = useState(!open);
  if (open && isGone) setIsGone(false);
  const shown = useRef(opening);
  useEffect(() => {
    if (shown.current.key !== opening.key) forgetGrayArea(shown.current);
    shown.current = opening;
    if (!open) forgetGrayArea(opening);
  }, [open, opening]);
  return isGone ? null : <Check key={opening.key} {...props} review={review} onExited={() => { setIsGone(true); onExited(); }} />;
}

function Check({ open, opening, map, onExited, review }: MapPanelProps & { review: ReturnType<typeof useReviewMark> }) {
  const t = useTranslations('grayArea');
  const locale = useLocale();
  const { handle, manifest, status } = useLocalVaultState('handle', 'manifest', 'status');
  const vaultPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const docs = manifest?.docs ?? NO_DOCS;
  const nameOf = useCallback((slug: string) => {
    const doc = docs.find((item) => item.slug === slug);
    return doc ? resolveLocaleDisplayName(doc.frontmatter, locale, doc.title) : slug;
  }, [docs, locale]);
  // What an opening checks stays as it was chosen, whatever a document is called later.
  const [selection] = useState(() => readArrivalMemory<GrayAreaSelection>(selectionMemoryKey(opening)) ?? selectionOf(opening, docs, nameOf));
  useEffect(() => { if (open && selection) writeArrivalMemory(selectionMemoryKey(selection), selection); }, [open, selection]);
  const { close } = map;
  useEffect(() => { if (!selection) close(); }, [close, selection]);
  // A review being taken back counts no more from the press on: its row returns before the file does.
  const reviews = useMemo(
    () => Object.fromEntries(Object.entries(review.marks).filter(([slug]) => !review.undoing.has(slug))),
    [review.marks, review.undoing],
  );
  const revision = docs.map((doc) => `${doc.slug}:${doc.mtime ?? doc.updatedAt}`).join('|');
  const history = useInvestigationHistory(status === 'loaded' ? handle : null);
  const currentVault = useLatestRef(vaultPath);
  if (!selection) return null;

  const { label, busy, run, openChat, ask, draft } = map.agent;
  const { projectUid } = selection;
  const subjectOf = (candidate: GrayAreaCandidate) => [candidate.slug, candidate.relatedSlug].filter((slug): slug is string => Boolean(slug)).map(nameOf).join(' · ');
  const titleOf = (candidate: GrayAreaCandidate) => t('conversation', { subject: subjectOf(candidate) });
  /** The request in a person's words, which is all the conversation shows of it. */
  const lineOf = (candidate: GrayAreaCandidate, asksFix: boolean) => {
    const subject = oneLine(subjectOf(candidate));
    return asksFix ? t('fixLine', { subject }) : t('askLine', { subject, kind: candidate.kind === 'missing-link' ? 'link' : candidate.kind === 'recorded-gap' ? 'gap' : 'code' });
  };
  return (
    <GrayAreaInspector
      open={open} vaultPath={vaultPath} selection={selection} revision={revision}
      reviews={reviews} reviewing={review.busy} history={history}
      agent={{ label, busy, run: run && { ...run, finding: run.about }, onOpenChat: openChat }}
      nameOf={nameOf}
      onClose={close}
      onFocus={(candidate) => map.show(candidate.kind === 'missing-link' && candidate.relatedSlug ? [candidate.slug, candidate.relatedSlug] : candidate.path.length > 0 ? candidate.path : [candidate.slug])}
      onNarrowScope={map.chooseAnother}
      onStands={map.standsOnReturn}
      connectCode={handle ? ({ isChecking, onConnected }) => (
        <ConnectCheckedCode vaultHandle={handle} projectSlug={selection.projectSlug} docs={docs} nodes={map.concepts} isChecking={isChecking} onConnected={onConnected} />
      ) : undefined}
      onEdit={map.write}
      onStillRight={(slug, name) => {
        // The files were read again since the press; another folder may have been opened meanwhile.
        if (currentVault.current !== vaultPath) return;
        const doc = docs.find((item) => item.slug === slug);
        if (doc) void review.confirm(doc, { waited: doc.frontmatter.review_state === 'needs_review', name });
      }}
      onAddRelation={({ slug, relatedSlug }) => { if (relatedSlug) map.relate(slug, relatedSlug); }}
      onAnalyze={ask && projectUid ? (text: string, candidate: GrayAreaCandidate, snapshot: GrayAreaSnapshot, sourceRoot: string, answer?: RecordedAnalysis) => ask({
        text, sourceRoot,
        shown: lineOf(candidate, answer !== undefined),
        label: subjectOf(candidate),
        title: titleOf(candidate),
        refused: t('continuation.refused'),
        about: findingKey(candidate),
        stands: () => checkGrayAreaEvidence(vaultPath!, snapshot),
        record: answerRecordOf({ text, snapshot, projectUid, answer }),
      }) : undefined}
      asSent={ask ? (text, candidate, asksFix) => withRequestLine(text, lineOf(candidate, asksFix)) : undefined}
      onPrepare={draft ? (packet, candidate, _snapshot, sourceRoot, answer) => {
        const subject = subjectOf(candidate);
        const question = t(candidate.kind === 'missing-link' ? 'readImport' : candidate.kind === 'changed-source' ? 'readDrift' : 'readGap');
        const lead = answer ? lineOf(candidate, true) : t('draftLead', { subject: oneLine(subject), question });
        draft({ text: `${lead}\n\nScope:\n\n${packet}`, label: subject, title: titleOf(candidate), sourceRoot: projectUid ? sourceRoot : null });
      } : undefined}
      onExited={onExited}
    />
  );
}
