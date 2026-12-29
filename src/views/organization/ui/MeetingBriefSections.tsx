import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useDayWords } from '@/shared/lib/organization/use-day-words';
import type {
  MeetingBrief,
  MeetingPerson,
  MeetingPromise,
  MeetingRef,
  MeetingSeat,
  MeetingSide,
  OverviewDocument,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';

import { hasNothingOnFile } from '../model/meeting-stage';
import { BasisMark, ClaimLine } from '@/widgets/organization-claim';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';

/** Where a line of the brief opens its document: the relation it is about, or its open questions. */
export interface BriefLineTarget {
  slug: string;
  relation: string | null;
  questions: boolean;
}

interface BriefContext {
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  answerLabel: (says: string, answer: string) => string;
  onOpenLine: (target: BriefLineTarget) => void;
}

const DIM = 'text-label text-[color:var(--color-text-tertiary)]';
const LINE = cn(controlClass({ shape: 'row', size: 'sm' }), 'min-w-0 flex-col items-stretch gap-0.5');

function LineButton({ target, children, context }: {
  target: BriefLineTarget;
  children: ReactNode;
  context: BriefContext;
}) {
  return (
    <button type="button" data-testid="organization-brief-line" data-slug={target.slug} onClick={() => context.onOpenLine(target)} className={LINE}>
      {children}
    </button>
  );
}

function DocumentName({ slug, title, context, after }: { slug: string; title: string; context: BriefContext; after?: ReactNode }) {
  const type = context.documents.get(slug)?.type;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {type ? <OrganizationTypeGlyph type={type} /> : null}
      <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">{title || context.titleOf(slug)}</span>
      {after}
    </span>
  );
}

function ThroughUnit({ unit }: { unit: MeetingRef | null }) {
  const t = useTranslations('organization');
  if (!unit) return null;
  return (
    <span data-testid="organization-brief-through" className={cn('inline-flex items-center gap-1', DIM)}>
      <OrganizationTypeGlyph type="unit" />
      {t('meeting.throughUnit', { unit: unit.title })}
    </span>
  );
}

/** A place's standing answers, the unequal sign between them, each with the claims behind it. */
function Sides({ sides, says, context }: { sides: readonly MeetingSide[]; says: string; context: BriefContext }) {
  const dayWords = useDayWords();
  return (
    <div className={cn('grid min-w-0 gap-x-6 gap-y-3 pl-2', sides.length === 2 && '@[36rem]/brief:grid-cols-2')}>
      {sides.map((side, index) => (
        <div key={`${side.to ?? side.answer}\u0000${index}`} data-testid="organization-brief-side" className="flex min-w-0 flex-col gap-1.5">
          <span className="flex min-w-0 items-baseline gap-2 text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {index > 0 ? <span aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]">≠</span> : null}
            <span className="min-w-0 break-words">{context.answerLabel(says, dayWords(side.answer))}</span>
          </span>
          <ul className="flex min-w-0 flex-col gap-1.5">
            {side.claims.map((claim, claimIndex) => (
              <ClaimLine key={claimIndex} claim={claim} documents={context.documents} titleOf={context.titleOf} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** One section of a seat's brief: its title with how many lines it holds, then the lines. */
function Section({ heading, count, testId, children }: { heading: ReactNode; count: number; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} className="flex min-w-0 flex-col gap-1">
      <h4 className="flex items-baseline gap-1.5 px-2 pb-1 text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">
        {heading}
        <span data-testid="organization-brief-section-count" className="tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>
      </h4>
      <div className="flex min-w-0 flex-col gap-2">{children}</div>
    </section>
  );
}

function PromiseLine({ promise, says, context }: { promise: MeetingPromise; says: string; context: BriefContext }) {
  const dayWords = useDayWords();
  const t = useTranslations('organization');
  return (
    <LineButton target={{ slug: promise.slug, relation: says, questions: false }} context={context}>
      <DocumentName slug={promise.slug} title={promise.title} context={context} />
      <span className={cn('flex min-w-0 flex-wrap items-center gap-x-2', DIM)}>
        {promise.due ? <span className="tabular-nums">{t('due', { date: dayWords(promise.due) })}</span> : null}
        {promise.state ? <span>{context.answerLabel('state', promise.state)}</span> : null}
        {promise.pastDue ? <span data-testid="organization-brief-past-due" className="text-[color:var(--color-organization-past-due)]">{t('meeting.pastDue')}</span> : null}
        <ThroughUnit unit={promise.throughUnit} />
      </span>
    </LineButton>
  );
}

/** How many of a seat's last words show before the person asks for the rest. */
const LAST_WORDS_SHOWN = 5;

function PersonBrief({ person, seat, seatHeading, context }: { person: MeetingPerson; seat: MeetingSeat | undefined; seatHeading: boolean; context: BriefContext }) {
  const dayWords = useDayWords();
  const t = useTranslations('organization');
  const nothing = hasNothingOnFile(person);
  const [everyWord, setEveryWord] = useState(false);
  return (
    <section data-testid="organization-brief-person" data-slug={person.seat.slug} className="flex min-w-0 flex-col gap-7">
      {seatHeading ? <header className="flex min-w-0 flex-col gap-0.5 border-b border-[color:var(--color-border-soft)] px-2 pb-2">
        <h3 className="flex min-w-0 items-center gap-2 text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          <OrganizationTypeGlyph type="role" size={14} />
          <span className="min-w-0 truncate">{person.seat.title}</span>
          {seat?.holder ? <span className="text-body font-normal text-[color:var(--color-text-tertiary)]">{seat.holder}</span> : null}
        </h3>
        {seat?.unit ? (
          <span className={cn('flex min-w-0 items-center gap-1.5', DIM)}>
            <OrganizationTypeGlyph type="unit" />
            <span className="min-w-0 truncate">{seat.unit.title}</span>
          </span>
        ) : null}
      </header> : null}
      {nothing ? (
        <p data-testid="organization-brief-nothing" className="px-2 text-body text-[color:var(--color-text-tertiary)]">{t('meeting.nothing')}</p>
      ) : null}
      {person.ask.length > 0 ? (
        <Section heading={t('meeting.ask')} count={person.ask.length} testId="organization-brief-ask">
          {person.ask.map((ask, index) => (
            <LineButton key={`${ask.slug}\u0000${index}`} target={{ slug: ask.slug, relation: null, questions: true }} context={context}>
              <span className="break-words text-[color:var(--color-text-primary)]">{ask.text}</span>
              <span className={DIM}><DocumentName slug={ask.slug} title={ask.title} context={context} /></span>
            </LineButton>
          ))}
        </Section>
      ) : null}
      {person.couldSettle.length > 0 ? (
        <Section heading={t('meeting.couldSettle')} count={person.couldSettle.length} testId="organization-brief-could-settle">
          {person.couldSettle.map((settle) => (
            <div key={`${settle.slug}\u0000${settle.says}`} className="flex min-w-0 flex-col gap-1.5">
              <LineButton target={{ slug: settle.slug, relation: settle.says, questions: false }} context={context}>
                <DocumentName slug={settle.slug} title={settle.title} context={context} after={<span className={cn('flex-none', DIM)}>{context.relationLabel(settle.says)}</span>} />
                <span className={cn('flex min-w-0 flex-wrap items-center gap-x-2', DIM)}>
                  <span data-testid="organization-brief-why">{t(`meeting.why.${settle.why}`)}</span>
                  <ThroughUnit unit={settle.throughUnit} />
                </span>
              </LineButton>
              <Sides sides={settle.sides} says={settle.says} context={context} />
            </div>
          ))}
        </Section>
      ) : null}
      {person.promised.length > 0 ? (
        <Section heading={t('meeting.promised')} count={person.promised.length} testId="organization-brief-promised">
          {person.promised.map((promise) => <PromiseLine key={promise.slug} promise={promise} says="promised_by" context={context} />)}
        </Section>
      ) : null}
      {person.owed.length > 0 ? (
        <Section heading={t('meeting.owed')} count={person.owed.length} testId="organization-brief-owed">
          {person.owed.map((promise) => <PromiseLine key={promise.slug} promise={promise} says="promised_to" context={context} />)}
        </Section>
      ) : null}
      {person.saidAbout.length > 0 ? (
        <Section heading={t('meeting.saidAbout')} count={person.saidAbout.length} testId="organization-brief-said-about">
          {person.saidAbout.map((said) => (
            <LineButton key={`${said.slug}\u0000${said.says}`} target={{ slug: said.slug, relation: said.says, questions: false }} context={context}>
              <DocumentName slug={said.slug} title={said.title} context={context} />
              <span className={cn('flex min-w-0 flex-wrap items-center gap-x-2', DIM)}>
                <span className="break-words">
                  {t('stance', { says: said.says, subject: said.throughUnit?.title ?? person.seat.title, speaker: said.saidBy.map((ref) => ref.title).join(', ') })}
                </span>
                <ThroughUnit unit={said.throughUnit} />
              </span>
            </LineButton>
          ))}
        </Section>
      ) : null}
      {person.lastWord.length > 0 ? (
        <Section heading={t('meeting.lastWord')} count={person.lastWord.length} testId="organization-brief-last-word">
          {(everyWord ? person.lastWord : person.lastWord.slice(0, LAST_WORDS_SHOWN)).map((word, index) => (
            <LineButton key={`${word.slug}\u0000${word.says}\u0000${index}`} target={{ slug: word.slug, relation: word.says, questions: false }} context={context}>
              <DocumentName
                slug={word.slug}
                title={word.title}
                context={context}
                after={(
                  <>
                    <span className={cn('flex-none', DIM)}>{context.relationLabel(word.says)}</span>
                    <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">{context.answerLabel(word.says, dayWords(word.answer))}</span>
                    {word.alsoBacks > 0 ? (
                      <span data-testid="organization-brief-also-backs" title={t('meeting.alsoBacks', { count: word.alsoBacks })} className={cn('flex-none tabular-nums', DIM)}>
                        <span aria-hidden>+{word.alsoBacks}</span>
                        <span className="sr-only">{t('meeting.alsoBacks', { count: word.alsoBacks })}</span>
                      </span>
                    ) : null}
                  </>
                )}
              />
              {/* Cut to one line on screen only: the full quote stays in the button's name. */}
              <span data-testid="organization-brief-word-quote" className={cn('flex min-w-0 items-center gap-2', DIM)}>
                <BasisMark basis={word.claim.basis} />
                <span className="flex-none tabular-nums">{word.claim.when}</span>
                <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]">“{word.claim.quote}”</span>
              </span>
            </LineButton>
          ))}
          {!everyWord && person.lastWord.length > LAST_WORDS_SHOWN ? (
            <button type="button" data-testid="organization-brief-more" onClick={() => setEveryWord(true)} className={cn(controlClass({ shape: 'link', size: 'md', tone: 'secondary' }), 'self-start px-2')}>
              {t('meeting.more', { count: person.lastWord.length - LAST_WORDS_SHOWN })}
            </button>
          ) : null}
        </Section>
      ) : null}
    </section>
  );
}

/**
 * The brief for the room: where its seats said different things to each other, then for each seat
 * what to ask, what it could settle, what it promised and is owed, what others said about it, and
 * its last word. Every line is a button that opens its document. Where the seat is already named
 * above the sections (the org chart's panel), `seatHeading` is false and each seat's heading is left out.
 */
export function MeetingBriefSections({ brief, seats, seatHeading = true, ...context }: { brief: MeetingBrief; seats: readonly MeetingSeat[]; seatHeading?: boolean } & BriefContext) {
  const t = useTranslations('organization');
  return (
    <div className="flex min-w-0 flex-col gap-8">
      {brief.betweenThem.length > 0 ? (
        <section data-testid="organization-brief-between" className="flex min-w-0 flex-col gap-3">
          <h3 className="flex items-center gap-2 px-2 text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            <span aria-hidden className="text-[color:var(--color-text-tertiary)]">≠</span>
            {t('meeting.betweenThem')}
          </h3>
          {brief.betweenThem.map((place) => (
            <div key={`${place.slug}\u0000${place.says}`} className="flex min-w-0 flex-col gap-1.5">
              <LineButton target={{ slug: place.slug, relation: place.says, questions: false }} context={context}>
                <DocumentName slug={place.slug} title={place.title} context={context} after={<span className={cn('flex-none', DIM)}>{context.relationLabel(place.says)}</span>} />
              </LineButton>
              <Sides sides={place.sides} says={place.says} context={context} />
            </div>
          ))}
        </section>
      ) : null}
      {brief.people.map((person) => (
        <PersonBrief key={person.seat.slug} person={person} seat={seats.find((seat) => seat.slug === person.seat.slug)} seatHeading={seatHeading} context={context} />
      ))}
    </div>
  );
}
