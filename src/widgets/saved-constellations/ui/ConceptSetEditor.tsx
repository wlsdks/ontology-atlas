import { useMemo, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';
import { Trash2, X } from 'lucide-react';
import {
  constellationMemberDrafts,
  isSavedConstellationsConflict,
  resolvedDraftCandidates,
  toggleConstellationCandidate,
  unresolvedDraftMembers,
  useConceptSetRemoval,
  type ConstellationCandidate,
  type ConstellationDraft,
  type SavedConstellation,
  type useSavedConstellations,
} from '@/features/saved-constellations';
import { cn } from '@/shared/lib/cn';
import { closeKeepingUnsavedText, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { Button, Checkbox, Dialog, Textarea } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** What the editor opens with: a saved set, or a new one that may start with one concept chosen. */
export interface ConceptSetEditorRequest {
  saved: SavedConstellation | null;
  start?: ConstellationCandidate;
}

/** A set after a save, as the map shows it. */
interface ChangedSet {
  id: string;
  name: string;
  memberSlugs: ReadonlySet<string>;
}

interface Props {
  handle: FileSystemDirectoryHandle | null;
  store: ReturnType<typeof useSavedConstellations>;
  candidates: readonly ConstellationCandidate[];
  request: ConceptSetEditorRequest | null;
  /** `done` once the file was written, naming the set it changed or deleted; absent when nothing was. */
  onClose: (done?: { changed?: ChangedSet; deleted?: string }) => void;
}

const TITLE_ID = 'saved-constellation-editor-title';

type ConflictReview =
  | { stage: 'needs-review' | 'loading' | 'reload-error' }
  | { stage: 'ready'; latest: SavedConstellation | null; saveAsNew: boolean };

/** The picker's sections: each domain with what it holds under it, then what stands in no domain. */
function byDomain(candidates: readonly ConstellationCandidate[]): { domain: string | null; members: ConstellationCandidate[] }[] {
  const held = new Map<string | null, ConstellationCandidate[]>();
  for (const candidate of candidates) {
    const domain = candidate.kind === 'domain' ? candidate.label : candidate.domain ?? null;
    const members = held.get(domain);
    if (!members) held.set(domain, [candidate]);
    else if (candidate.kind === 'domain') members.unshift(candidate);
    else members.push(candidate);
  }
  return [...held]
    .map(([domain, members]) => ({ domain, members }))
    .sort((a, b) => Number(a.domain === null) - Number(b.domain === null));
}

/** The last request stays mounted through the exit motion; each opening starts from its own. */
export function ConceptSetEditor({ request, onClose, ...props }: Props) {
  const [shown, setShown] = useState<{ request: ConceptSetEditorRequest; opening: number } | null>(null);
  if (request && request !== shown?.request) setShown({ request, opening: (shown?.opening ?? 0) + 1 });
  const savingRef = useRef(false);
  const close = () => {
    if (!savingRef.current) closeKeepingUnsavedText(() => onClose());
  };
  return (
    <Dialog open={request !== null} onClose={close} onExited={() => setShown(null)} size="md" labelledBy={TITLE_ID} testId="saved-constellation-editor" className="flex h-[min(44rem,calc(100vh-2rem))] flex-col overflow-hidden p-0">
      {shown ? <EditorBody key={shown.opening} {...props} request={shown.request} open={request !== null} savingRef={savingRef} onClose={onClose} onCancel={close} /> : null}
    </Dialog>
  );
}

function EditorBody({ handle, store, candidates, request, open, savingRef, onClose, onCancel }: Props & {
  request: ConceptSetEditorRequest;
  open: boolean;
  /** Set while the file is written, so the dialog stays until it is. */
  savingRef: RefObject<boolean>;
  onCancel: () => void;
}) {
  const t = useTranslations('constellations');
  const tNode = useTranslations('topology.createNode');
  const removeSet = useConceptSetRemoval(handle, store.deleteConstellation);
  const editingId = request.saved?.folder.id ?? null;
  /** What the editor opened with: anything else in it is not saved yet. */
  const [opened] = useState(() => ({
    name: request.saved?.folder.name ?? '',
    purpose: request.saved?.folder.purpose ?? '',
    memberDrafts: request.saved
      ? constellationMemberDrafts(request.saved)
      : request.start
        ? toggleConstellationCandidate(new Map(), request.start, candidates, true)
        : new Map<string, ConstellationDraft['members'][number]>(),
  }));
  const [name, setName] = useState(opened.name);
  const [purpose, setPurpose] = useState(opened.purpose);
  const [memberDrafts, setMemberDrafts] = useState(opened.memberDrafts);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState<'saveError' | 'deleteError' | null>(null);
  const [saving, setSaving] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [conflictReview, setConflictReview] = useState<ConflictReview | null>(null);
  const kept = useUnsavedText(open && (opened.name !== name || opened.purpose !== purpose || opened.memberDrafts !== memberDrafts));

  const selectedMembers = useMemo(
    () => resolvedDraftCandidates(memberDrafts, candidates),
    [candidates, memberDrafts],
  );
  const selectedUids = useMemo(() => new Set(selectedMembers.map((member) => member.uid)), [selectedMembers]);
  const unresolvedMembers = useMemo(
    () => unresolvedDraftMembers(memberDrafts, candidates),
    [candidates, memberDrafts],
  );
  const conflictMemberChanges = useMemo(() => {
    if (conflictReview?.stage !== 'ready' || !conflictReview.latest) return null;
    const latestByUid = new Map(conflictReview.latest.items.flatMap((item) =>
      item.target.kind === 'ontology' ? [[item.target.uid, item.label] as const] : []));
    const added = [...memberDrafts.values()]
      .filter((member) => !latestByUid.has(member.uid))
      .map((member) => member.label);
    const removed = [...latestByUid]
      .filter(([uid]) => !memberDrafts.has(uid))
      .map(([, label]) => label);
    return { added, removed };
  }, [conflictReview, memberDrafts]);
  const filteredCandidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return candidates;
    return candidates.filter((candidate) =>
      `${candidate.label} ${candidate.mapId} ${candidate.lastKnownPath} ${candidate.kind}`.toLowerCase().includes(needle),
    );
  }, [candidates, query]);
  const sections = useMemo(() => byDomain(filteredCandidates), [filteredCandidates]);

  const writing = (next: boolean) => {
    savingRef.current = next;
    setSaving(next);
  };

  const save = async (saveAsNew = false) => {
    setSaveAttempted(true);
    setNameTouched(true);
    if (!name.trim() || memberDrafts.size === 0) return;
    writing(true);
    if (!conflictReview) setFailed(null);
    try {
      await store.saveConstellation({
        ...(!saveAsNew && editingId ? { id: editingId } : {}),
        name,
        purpose,
        members: [...memberDrafts.values()],
      });
      kept();
      onClose(saveAsNew || !editingId ? {} : { changed: { id: editingId, name: name.trim(), memberSlugs: new Set(selectedMembers.map((member) => member.mapId)) } });
    } catch (error) {
      if (isSavedConstellationsConflict(error)) setConflictReview({ stage: 'needs-review' });
      setFailed('saveError');
    } finally {
      writing(false);
    }
  };

  const reviewConflict = async () => {
    setConflictReview({ stage: 'loading' });
    const result = await store.reload();
    if (result.status !== 'ready') {
      setConflictReview({ stage: 'reload-error' });
      return;
    }
    const latest = editingId
      ? result.constellations.find((saved) => saved.folder.id === editingId) ?? null
      : null;
    setConflictReview({ stage: 'ready', latest, saveAsNew: !latest });
  };

  const remove = async (saved: SavedConstellation) => {
    writing(true);
    setFailed(null);
    try {
      await removeSet(saved);
      kept();
      onClose({ deleted: saved.folder.id });
    } catch {
      setFailed('deleteError');
    } finally {
      writing(false);
    }
  };

  return (
    <>
      <div className="border-b border-[color:var(--color-divider)] px-5 py-4">
        <h2 id={TITLE_ID} className="text-title text-[color:var(--color-text-primary)]">{editingId ? t('editTitle') : t('createTitle')}</h2>
        <p className="mt-1 text-body text-[color:var(--color-text-tertiary)]">{t('editorBody')}</p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 [&>*]:shrink-0">
        <Input
          label={t('nameLabel')}
          placeholder={t('namePlaceholder')}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          onBlur={() => setNameTouched(true)}
          maxLength={120}
          autoComplete="off"
          error={nameTouched && !name.trim() ? t('nameRequired') : undefined}
        />
        <Textarea
          label={t('purposeLabel')}
          value={purpose}
          onChange={(event) => {
            setPurpose(event.target.value);
          }}
          rows={2}
          maxLength={4000}
          autoGrow
          maxRows={3}
          hint={t('purposeHint')}
        />
        {/* The list of concepts takes what is left, so a search changes its rows and moves nothing else. */}
        <div className="flex min-h-88 flex-1 flex-col gap-2">
          <Input
            label={t('membersLabel')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('searchPlaceholder')}
            autoComplete="off"
          />
          {/* One height from none to many, so a tick never moves the list under the pointer. */}
          <div className="h-24 shrink-0 overflow-y-auto">
            {memberDrafts.size === 0 ? <p role={saveAttempted ? 'alert' : undefined} data-testid="saved-constellations-member-required" className={cn('text-label', saveAttempted ? 'text-[color:var(--color-status-danger)]' : 'text-[color:var(--color-text-tertiary)]')}>{t('memberRequired')}</p> : null}
            {selectedMembers.length > 0 ? (
              <div role="group" aria-label={t('chosen', { count: selectedMembers.length })} data-testid="constellation-chosen" className="space-y-1.5">
                <p aria-hidden className="text-label text-[color:var(--color-text-secondary)]">{t('chosen', { count: selectedMembers.length })}</p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedMembers.map((member) => (
                    <Button
                      key={member.uid}
                      variant="outline"
                      size="sm"
                      className="max-w-full"
                      aria-label={t('chosenRemove', { name: member.label })}
                      onClick={() => setMemberDrafts((current) => toggleConstellationCandidate(current, member, candidates, false))}
                    >
                      <span className="truncate">{member.label}</span>
                      <X size={ICON_SIZE.sm} aria-hidden="true" />
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-panel border border-[color:var(--color-divider)] p-[var(--card-pad)]" data-testid="constellation-member-picker">
            {unresolvedMembers.map((member) => (
              <Checkbox
                key={member.uid}
                checked
                onChange={() => setMemberDrafts((current) => {
                  const next = new Map(current);
                  next.delete(member.uid);
                  return next;
                })}
                className="rounded-chip px-2 py-1.5 hover:bg-[color:var(--color-overlay-1)]"
                label={(
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                    <span className="truncate text-body text-[color:var(--color-text-tertiary)]">{member.label}</span>
                    <span className="shrink-0 font-mono text-label uppercase text-[color:var(--color-status-warning)]">{t('missing')}</span>
                  </span>
                )}
              />
            ))}
            {filteredCandidates.length === 0 ? (
              <p className="px-2 py-4 text-center text-body text-[color:var(--color-text-tertiary)]">{t('noMatches')}</p>
            ) : sections.map(({ domain, members }) => (
              <div key={domain ?? ''} role="group" aria-label={domain ?? t('noDomain')} className="pb-2 last:pb-0">
                <p aria-hidden className="px-2 pb-1 pt-1.5 text-label text-[color:var(--color-text-tertiary)]">{domain ?? t('noDomain')}</p>
                {members.map((candidate) => (
                  <Checkbox
                    key={candidate.uid}
                    checked={selectedUids.has(candidate.uid)}
                    onChange={(event) => setMemberDrafts((current) =>
                      toggleConstellationCandidate(current, candidate, candidates, event.target.checked))}
                    className="rounded-chip px-2 py-1.5 hover:bg-[color:var(--color-overlay-1)]"
                    label={(
                      <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                        <span className="truncate text-body text-[color:var(--color-text-primary)]">{candidate.label}</span>
                        <span className="shrink-0 font-mono text-label uppercase text-[color:var(--color-text-quaternary)]">
                          {candidate.kind === 'project'
                            ? tNode('kindProject')
                            : candidate.kind === 'domain'
                              ? tNode('kindDomain')
                              : candidate.kind === 'capability'
                                ? tNode('kindCapability')
                                : tNode('kindElement')}
                        </span>
                      </span>
                    )}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        {conflictReview?.stage === 'ready' ? (
          <section
            className="max-h-40 overflow-y-auto rounded-panel border border-[color:var(--color-status-warning)] bg-[color:var(--color-overlay-1)] p-[var(--card-pad)]"
            aria-labelledby="saved-constellation-conflict-review-title"
            data-testid="saved-constellation-conflict-review"
          >
            <h3 id="saved-constellation-conflict-review-title" className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {t('conflictReviewTitle')}
            </h3>
            {conflictReview.latest ? (
              <div className="mt-3 space-y-3 text-body text-[color:var(--color-text-secondary)]">
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt className="text-[color:var(--color-text-quaternary)]">{t('latestName')}</dt>
                  <dd>{conflictReview.latest.folder.name}</dd>
                  <dt className="text-[color:var(--color-text-quaternary)]">{t('latestPurpose')}</dt>
                  <dd>{conflictReview.latest.folder.purpose || t('purposeUnknown')}</dd>
                </dl>
                {conflictMemberChanges && (conflictMemberChanges.added.length > 0 || conflictMemberChanges.removed.length > 0) ? (
                  <div className="space-y-2">
                    {conflictMemberChanges.added.length > 0 ? (
                      <p><span className="text-[color:var(--color-text-quaternary)]">{t('membersAdded')}</span> {conflictMemberChanges.added.join(', ')}</p>
                    ) : null}
                    {conflictMemberChanges.removed.length > 0 ? (
                      <p><span className="text-[color:var(--color-text-quaternary)]">{t('membersRemoved')}</span> {conflictMemberChanges.removed.join(', ')}</p>
                    ) : null}
                  </div>
                ) : <p>{t('membersUnchanged')}</p>}
              </div>
            ) : (
              <p className="mt-2 text-body text-[color:var(--color-text-secondary)]">
                {editingId ? t('latestDeleted') : t('latestReloadedNew')}
              </p>
            )}
          </section>
        ) : null}
      </div>
      <div className="shrink-0 space-y-3 border-t border-[color:var(--color-divider)] bg-[color:var(--color-panel)] px-5 py-4">
        {failed ? (
          <p role="alert" className="text-body text-[color:var(--color-status-danger)]">
            {conflictReview?.stage === 'reload-error'
              ? t('conflictReloadError')
              : conflictReview
                ? t('conflictMessage')
                : t(failed)}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {request.saved ? (
              <Button variant="ghost" size="sm" className="text-[color:var(--color-status-danger)]" onClick={() => void remove(request.saved!)} disabled={saving || Boolean(conflictReview)}>
                <Trash2 size={ICON_SIZE.sm} aria-hidden="true" />{t('delete')}
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onCancel} disabled={saving}>{t('cancel')}</Button>
            {conflictReview ? (
              conflictReview.stage === 'ready' ? (
                <Button onClick={() => void save(conflictReview.saveAsNew)} busy={saving} busyLabel={t('saving')}>
                  {conflictReview.saveAsNew ? t('saveDraftAsNew') : t('applyDraft')}
                </Button>
              ) : (
                <Button onClick={() => void reviewConflict()} busy={conflictReview.stage === 'loading'} busyLabel={t('reviewingChanges')}>
                  {t('reviewChanges')}
                </Button>
              )
            ) : (
              <Button onClick={() => void save()} busy={saving} busyLabel={t('saving')} disabled={!name.trim() || memberDrafts.size === 0}>{t('save')}</Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
