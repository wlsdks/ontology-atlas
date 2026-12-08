import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { Armchair } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { copyText } from '@/shared/lib/clipboard/copy-text';
import { cn } from '@/shared/lib/cn';
import type { OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, FeatureStage, useToast } from '@/shared/ui';

import { meetingBriefMarkdown } from '../lib/meeting-brief-markdown';
import { addressOfRoom, sameRoom } from '../model/meeting-room';
import { meetingStage } from '../model/meeting-stage';
import { useMeetingBrief } from '../model/use-meeting-brief';
import { todayStamp } from '../model/use-organization-overview';
import { MeetingBriefSections, type BriefLineTarget } from './MeetingBriefSections';
import { MeetingSeatList } from './MeetingSeatList';

const SEAT_LIST_HEADING_ID = 'organization-seat-list-heading';

/** The seat's mark, large, on the meeting view's stages. */
function SeatArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <Armchair size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

/**
 * Before a meeting: the seats on the left, ticked into the room, and on the right the brief for the
 * room, which a script computes from the folder's claims. The brief is read when the view opens and
 * when the room changes; while a turn of the folder runs it stays as it was.
 */
export function OrganizationMeeting({
  rootPath,
  room,
  turnRunning,
  documents,
  titleOf,
  relationLabel,
  answerLabel,
  onRoomChange,
  onToggleSeat,
  onOpenLine,
  noSeatsAction,
}: {
  rootPath: string;
  room: readonly string[];
  turnRunning: boolean;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  answerLabel: (says: string, answer: string) => string;
  /** Writes the room the brief answered for, unknown slugs dropped. */
  onRoomChange: (room: string[]) => void;
  onToggleSeat: (slug: string) => void;
  onOpenLine: (target: BriefLineTarget) => void;
  /** What gives the folder its seats: reading the sources waiting, or adding some. */
  noSeatsAction: ReactNode;
}) {
  const t = useTranslations('organization');
  const toast = useToast();
  const { brief, briefFor, failed, readNow } = useMeetingBrief(rootPath, room, turnRunning);
  const stage = meetingStage(brief, failed);

  // A slug the address names that is no seat is dropped from the address once the brief says so.
  const seatsOfRoom = brief && briefFor === addressOfRoom(room) && !sameRoom(brief.room, room) ? brief.room : null;
  useEffect(() => {
    if (seatsOfRoom) onRoomChange(seatsOfRoom);
  }, [onRoomChange, seatsOfRoom]);

  const copyBrief = async () => {
    if (!brief) return;
    const text = meetingBriefMarkdown(brief, todayStamp(), {
      heading: t('meeting.opener'),
      titleOf,
      relationLabel,
      answerLabel,
      due: (date) => t('due', { date }),
      pastDue: t('meeting.pastDue'),
      why: (why) => t(`meeting.why.${why}`),
      throughUnit: (unit) => t('meeting.throughUnit', { unit }),
      stance: (says, subject, speaker) => t('stance', { says, subject, speaker }),
      more: (count) => t('meeting.more', { count }),
      alsoBacks: (count) => t('meeting.alsoBacks', { count }),
      nothing: t('meeting.nothing'),
      sections: {
        betweenThem: t('meeting.betweenThem'),
        ask: t('meeting.ask'),
        couldSettle: t('meeting.couldSettle'),
        promised: t('meeting.promised'),
        owed: t('meeting.owed'),
        saidAbout: t('meeting.saidAbout'),
        lastWord: t('meeting.lastWord'),
      },
    });
    if (await copyText(text)) toast.show(t('meeting.copied'), 'info');
  };

  if (stage === 'failed') {
    return (
      <FeatureStage
        data-testid="organization-meeting-failed"
        art={() => <SeatArtwork />}
        title={t('readFailed')}
        action={(
          <Button size="sm" data-testid="organization-meeting-read-again" onClick={readNow} className="atlas-touch-floor">
            {t('readAgain')}
          </Button>
        )}
      />
    );
  }
  if (stage === 'noSeats') {
    return (
      <FeatureStage
        data-testid="organization-meeting-no-seats"
        data-meeting-stage={stage}
        art={() => <SeatArtwork />}
        title={t('meeting.noSeatsTitle')}
        body={t('meeting.noSeatsBody')}
        action={noSeatsAction}
      />
    );
  }

  return (
    <div data-testid="organization-meeting" data-meeting-stage={stage} className="@container/meeting flex min-w-0 flex-1 flex-col">
      <div className="grid min-w-0 flex-1 gap-8 @[56rem]/meeting:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
        {/* Wide, the column stands still and only its seat list scrolls, so the find stays in reach. */}
        <div className="flex min-w-0 flex-col gap-2 @[56rem]/meeting:sticky @[56rem]/meeting:top-19 @[56rem]/meeting:max-h-[calc(100dvh-6rem)] @[56rem]/meeting:self-start">
          <h2 id={SEAT_LIST_HEADING_ID} className="flex flex-none items-center gap-1.5 px-2 text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {t('meeting.seats')}
            <span className="tabular-nums text-[color:var(--color-text-secondary)]">{brief?.seats.length ?? ''}</span>
          </h2>
          {brief ? (
            <MeetingSeatList
              seats={brief.seats}
              room={room}
              labelledBy={SEAT_LIST_HEADING_ID}
              scrollerClassName="@[56rem]/meeting:overflow-y-auto"
              onToggle={onToggleSeat}
            />
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col">
          {stage === 'noneTicked' ? (
            <FeatureStage
              data-testid="organization-meeting-none-ticked"
              className="my-auto"
              art={() => <SeatArtwork />}
              title={t('meeting.noneTickedTitle')}
              body={t('meeting.noneTickedBody')}
            />
          ) : brief && stage !== 'reading' ? (
            <div aria-live="polite" data-testid="organization-brief" className="@container/brief flex min-w-0 max-w-[var(--measure-prose)] flex-col gap-6 pb-6">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2 px-2">
                {/* One seat's own heading names it; a room of several is named here once. */}
                {brief.people.length > 1 ? (
                  <h2 data-testid="organization-brief-room" className="min-w-0 break-words text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                    {brief.people.map((person) => person.seat.title).join(' · ')}
                  </h2>
                ) : <span aria-hidden />}
                <Button variant="outline" size="sm" data-testid="organization-copy-brief" onClick={() => void copyBrief()} className={cn('atlas-touch-floor flex-none')}>
                  {t('meeting.copy')}
                </Button>
              </div>
              <MeetingBriefSections
                brief={brief}
                seats={brief.seats}
                documents={documents}
                titleOf={titleOf}
                relationLabel={relationLabel}
                answerLabel={answerLabel}
                onOpenLine={onOpenLine}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
