import type {
  Automation,
  AutomationBlock,
  AutomationText,
  DayOfWeek,
  Schedule,
  StartWhen,
  TimeOfDay,
} from '@/shared/lib/automations/automation-listing';

/** The `automations.organization` messages; keys are built from the crate's choices, so they are strings here. */
export type ChainWords = (key: string, values?: Record<string, string | number>) => string;

const WEEK: DayOfWeek[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const WORD_JOINER = '\u2060';

/** A time of day on the person's clock, in their locale's way of writing it. WebKit would end a line after its colon. */
function timeOfDay(locale: string, at: TimeOfDay): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2024, 0, 1, at.hour, at.minute)))
    .replace(':', `:${WORD_JOINER}`);
}

/** The name of a day of the week in the person's locale; 1 January 2024 was a Monday. */
export function dayName(locale: string, day: DayOfWeek): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2024, 0, 1 + WEEK.indexOf(day))));
}

function schedulePhrase(t: ChainWords, locale: string, schedule: Schedule): string {
  switch (schedule.every) {
    case 'hour': return t('start.everyHour');
    case 'day': return t('start.everyDay', { time: timeOfDay(locale, schedule.at) });
    case 'weekday': return t('start.everyWeekday', { time: timeOfDay(locale, schedule.at) });
    case 'week': return t('start.everyWeek', { day: dayName(locale, schedule.on), time: timeOfDay(locale, schedule.at) });
  }
}

/** What starts an automation, as the phrase that opens its sentence and names its Start block. */
export function startPhrase(t: ChainWords, locale: string, when: StartWhen): string {
  switch (when.choice) {
    case 'atSetTimes': return schedulePhrase(t, locale, when.schedule);
    case 'promiseNearsDue': return t('start.promiseNearsDue', { days: when.days });
    case 'commitLands': return t('start.commitLands', { branch: when.branch });
    case 'pathChanges': return t('start.pathChanges', { path: when.path });
    case 'automationFinished':
    case 'fetchFoundNew': return t(`start.${when.choice}`, { automation: when.automation });
    default: return t(`start.${when.choice}`);
  }
}

/** The path a Read names, or nothing for a choice that names none. */
export function readPath(what: Extract<AutomationBlock['step'], { kind: 'read' }>['what']): string {
  switch (what.choice) {
    case 'process': return what.process;
    case 'goalMeasures': return what.goal;
    case 'conceptAndNeighbours': return what.concept;
    case 'namedFile': return what.file;
    default: return '';
  }
}

/**
 * A text field as words: what the person typed as written, and a pick of another block's result
 * as the item of a For each, the title of an AI step, or the block's id.
 */
export function textWords(t: ChainWords, automation: Automation, text: AutomationText): string {
  return text.map((part) => {
    if ('literal' in part) return part.literal;
    const picked = automation.blocks.find((block) => block.id === part.pick);
    if (picked?.step.kind === 'forEach') return t('pickItem');
    if (picked?.step.kind === 'aiStep') return picked.step.title;
    return t('pick', { block: part.pick });
  }).join('');
}

/** The one line inside a block under its kind: what this block of this automation does. */
export function blockDetail(t: ChainWords, locale: string, automation: Automation, block: AutomationBlock): string {
  const step = block.step;
  switch (step.kind) {
    case 'start': return startPhrase(t, locale, step.when);
    case 'read': return t(`read.${step.what.choice}`, { path: readPath(step.what) });
    case 'branch': {
      const test = step.test;
      return t(`question.${test.choice}`, {
        count: 'count' in test ? test.count : 0,
        word: 'word' in test ? test.word : '',
      });
    }
    case 'forEach': return t('detail.forEach', { cap: step.cap });
    case 'aiStep': return step.title;
    case 'make': {
      const what = step.what;
      if (what.choice === 'deliverableDraft' || what.choice === 'wikiDraft') return t(`make.${what.choice}`, { title: textWords(t, automation, what.title) });
      if (what.choice === 'markdownFile') return t('make.markdownFile', { folder: what.folder });
      return t(`make.${what.choice}`);
    }
    case 'askMe': return textWords(t, automation, step.question);
    case 'connect':
      if (step.action === 'fetch') return t('detail.fetch', { service: step.service });
      if (step.action === 'send') return t('detail.sendService', { service: step.service, to: step.to });
      return t('detail.sendConnection', { connection: step.connection });
  }
}
