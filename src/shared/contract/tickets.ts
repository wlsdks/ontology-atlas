// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Opens the file of a ticket as text, or shows it in its folder, also one that is damaged. */
    ticket_file_show: { kind: 'cue'; input: TicketFileShowInput; output: null; code: 'ticket-busy' | 'ticket-damaged' | 'ticket-empty' | 'ticket-has-one' | 'ticket-needs-map' | 'ticket-newer' | 'ticket-no-repository' | 'ticket-not-granted' | 'ticket-not-nameable' | 'ticket-not-saved' | 'ticket-not-there' };
    /** The tickets one ticket is linked with, by the lines one left and another took up. */
    ticket_links: { kind: 'fetch'; input: TicketLinksInput; output: TicketLinksOutput; code: never };
    /** One ticket whole: what was set at its start beside the files that changed, and what was left. */
    ticket_open: { kind: 'fetch'; input: TicketOpenInput; output: TicketOpenOutput; code: never };
    /** The open tickets of a repository and the last finished ones, where each stands, and what keeps being left. */
    tickets_list: { kind: 'fetch'; input: TicketsListInput; output: TicketsListOutput; code: never };
    /** The merged tickets that were meant for one part of the code, all or those that changed another one too, and why their agents widened their scope. */
    tickets_of_line: { kind: 'fetch'; input: TicketsOfLineInput; output: TicketsOfLineOutput; code: never };
    /** From which part of the code to which other one the merged tickets of the last 90 days often left the scope they began with. */
    tickets_outside_scope: { kind: 'fetch'; input: TicketsOutsideScopeInput; output: TicketsOutsideScopeOutput; code: never };
    /** The tickets of a repository in time, which later one replaced lines of which earlier one, and what they left for a person. */
    tickets_over_time: { kind: 'fetch'; input: TicketsOverTimeInput; output: TicketsOverTimeOutput; code: never };
    /** The rule that asks agents to write tickets, and the instruction files of the repository it would join. */
    tickets_rule: { kind: 'fetch'; input: TicketsRuleInput; output: TicketsRuleOutput; code: never };
    /** The tickets of a repository that hold the words asked for or are about a part of the code, finished ones included. */
    tickets_search: { kind: 'fetch'; input: TicketsSearchInput; output: TicketsSearchOutput; code: never };
    /** Whether the tickets of a repository, or where they stand, changed since they were listed. */
    tickets_stamp: { kind: 'fetch'; input: TicketsStampInput; output: TicketsStampOutput; code: never };
    /** The files that each worktree changed whose branch has commits and no ticket. */
    work_without_ticket: { kind: 'fetch'; input: WorkWithoutTicketInput; output: WorkWithoutTicketOutput; code: never };
  }
  interface Acts {
    /** Takes a ticket's file away, or puts back one that was removed since Atlas opened. */
    ticket_remove: { kind: 'act'; input: TicketRemoveInput; shown: null; did: null; code: 'ticket-busy' | 'ticket-damaged' | 'ticket-empty' | 'ticket-has-one' | 'ticket-needs-map' | 'ticket-newer' | 'ticket-no-repository' | 'ticket-not-granted' | 'ticket-not-nameable' | 'ticket-not-saved' | 'ticket-not-there' };
    /** Marks lines that tickets left as not needed, or opens them again. */
    ticket_settle: { kind: 'act'; input: TicketSettleInput; shown: null; did: TicketSettled; code: 'ticket-busy' | 'ticket-damaged' | 'ticket-empty' | 'ticket-has-one' | 'ticket-needs-map' | 'ticket-newer' | 'ticket-no-repository' | 'ticket-not-granted' | 'ticket-not-nameable' | 'ticket-not-saved' | 'ticket-not-there' };
    /** Writes a ticket in the person's own words, for an agent to take, and settles by it what others left. */
    ticket_write: { kind: 'act'; input: TicketWriteInput; shown: null; did: TicketWritten; code: 'ticket-busy' | 'ticket-damaged' | 'ticket-empty' | 'ticket-has-one' | 'ticket-needs-map' | 'ticket-newer' | 'ticket-no-repository' | 'ticket-not-granted' | 'ticket-not-nameable' | 'ticket-not-saved' | 'ticket-not-there' };
    /** Adds the rule that asks agents to write tickets at the end of each instruction file of the repository that agents read. */
    tickets_rule_add: { kind: 'act'; input: TicketsRuleAddInput; shown: null; did: null; code: 'tickets-rule-already-there' | 'tickets-rule-file-changed' | 'tickets-rule-file-unread' | 'tickets-rule-no-repository' | 'tickets-rule-not-granted' | 'tickets-rule-not-saved' | 'tickets-rule-nothing-added' };
    /** Takes the rule for tickets out again where the person's last press added it, and a file away that the press made and that holds nothing else. */
    tickets_rule_take_back: { kind: 'act'; input: TicketsRuleTakeBackInput; shown: null; did: TicketsRuleTakenBack; code: 'tickets-rule-already-there' | 'tickets-rule-file-changed' | 'tickets-rule-file-unread' | 'tickets-rule-no-repository' | 'tickets-rule-not-granted' | 'tickets-rule-not-saved' | 'tickets-rule-nothing-added' };
  }
}

/**
 * What is seen of an agent where the ticket's work is done.
 */
export type AgentNow = "works" | "waits-for-you" | "nobody-seen" | "not-known";

/**
 * Whose words `asked` holds.
 */
export type AskedIs = "their-words" | "my-summary";

/**
 * A line that was left in a ticket, named by the page.
 */
export type AskedLine = {
/**
 * `T-214`.
 */
ticket: string,
/**
 * `L1`.
 */
line: string, };

/**
 * The folder the window holds, as the page knows it.
 */
export type AskedMap = { openId: number, revision: number,
/**
 * The page's count of the times it had Git read again.
 */
look: number, };

/**
 * A place of a line, as it was told.
 */
export type AskedPlace = { "kind": "concept", concept: string, } | { "kind": "folder", folder: string, };

/**
 * What the figures rest on. `merged` is the sum of `compared`, `withoutScope`, `needsMap` and `notReadable`.
 */
export type Basis = {
/**
 * How far back a ticket may have been merged.
 */
days: Count,
/**
 * The tickets merged in those days.
 */
merged: Count, compared: Count,
/**
 * Those whose first scope names no place, all of the repository, or a concept without code on the map.
 */
withoutScope: Count,
/**
 * Those whose first scope names a concept, while no map was asked for.
 */
needsMap: Count,
/**
 * Those whose two commits are not both known, or not in Git any more.
 */
notReadable: Count,
/**
 * The tickets that wait for their agent or for their merge.
 */
openTickets: Count,
/**
 * When the newest merged ticket landed, however long ago; `null` where none was merged.
 */
lastMergedAt: Moment | null, };

export type BranchMove = { wentOnAt: Moment, branch: string,
/**
 * The branch it was on before; `null` where none was checked out.
 */
from: string | null, };

/**
 * A worktree whose branch has commits that main does not have, and no ticket.
 */
export type BranchWithoutTicket = { branch: string, folder: string, task: TaskId | null, lastCommitAt: Moment, };

export type ChangedIn = { "kind": "scope", place: TicketPlace, } | { "kind": "outside", place: PlaceOf, };

export type ChangesNotRead = "needs-map" | "gone" | "unreadable";

/**
 * A commit of the work.
 */
export type CommitMade = { commit: string, madeAt: Moment, subject: string, };

/**
 * How many.
 */
export type Count = number;

export type DoneWhen = { text: string,
/**
 * The agent's word. While `checkedAt` is `null` nothing was said of it yet.
 */
met: PointStands,
/**
 * How that was seen, in the agent's words.
 */
how: string | null,
/**
 * Another agent than the ticket's, where one said it.
 */
by: string | null, checkedAt: Moment | null,
/**
 * The files of the work that changed on the disk since it was last said to be met, there or in the close; `null` of one that
 * is not met, and where the files are not on the disk any more.
 */
changedSince: Count | null,
/**
 * The looks at it before the last one, the first one first.
 */
earlier: Array<PointLook>, };

export type FoundLine = {
/**
 * `null` of a line written by hand without its time.
 */
foundAt: Moment | null,
/**
 * Another agent than the ticket's, where one wrote it.
 */
by: string | null, text: string, };

/**
 * What tickets of the last 30 days left under the same label, and nothing settled.
 */
export type KeepsBeingLeft = {
/**
 * At most five, each of three tickets or more; the one with the most tickets first.
 */
groups: Array<LeftGroup>, };

export type LeftForPerson = {
/**
 * All of them, those that are not in `lines` too.
 */
count: Count,
/**
 * Those of the ticket closed last first, at most 200.
 */
lines: Array<PersonLine>, };

export type LeftGroup = {
/**
 * The label, as the newest of the tickets writes it.
 */
about: string, tickets: Count,
/**
 * The one left last first, at most 200.
 */
lines: Array<LeftLine>, };

export type LeftHeading = "left-out" | "not-checked";

export type LeftInTicket = {
/**
 * `L1`: names the line to `ticket_settle` and `ticket_write`.
 */
line: string, heading: LeftHeading,
/**
 * Another agent than the ticket's, where one left it.
 */
by: string | null, about: string, text: string, settledBy: WhoSettles | null,
/**
 * `null` while it is open.
 */
settled: Settled | null,
/**
 * The other tickets of the last 30 days that left the same label open.
 */
alsoLeftBy: Count, };

export type LeftLine = { ticket: string, line: string, text: string, };

export type LineEnds = { from: PartPlace, to: PartPlace,
/**
 * The newest tickets that changed both, at the time it was written.
 */
seenIn: Array<TicketNamed>, };

export type LineToSettle = { from: AskedPlace, to: AskedPlace,
/**
 * As for the lines.
 */
map?: AskedMap | null, };

/**
 * What a person had done about a line.
 */
export type LineWork = { "kind": "none" } | { "kind": "barred", why: WhyNoTicket, } | { "kind": "on-it", row: TicketRow, } | { "kind": "since",
/**
 * `T-214`.
 */
ticket: string, changed: Count, of: Count,
/**
 * Of so many more nobody can tell, as files or concepts moved since. Neither figure has them.
 */
untold: Count,
/**
 * Why another ticket cannot be written; `null` where it can, as it is as often as before.
 */
barred: WhyNoTicket | null, };

export type LinesChanged = { added: Count, removed: Count, };

export type LinesRead = { "kind": "read", added: Count, } | { "kind": "reading" } | { "kind": "none" } | { "kind": "gone" } | { "kind": "untold" };

/**
 * One ticket of the line of work that the asked one stands in.
 */
export type LinkedTicket = { number: string,
/**
 * `null` for a ticket that is deleted.
 */
read: RowRead | null,
/**
 * What it left that the asked one, or a ticket between the two, took up.
 */
left: Array<string>,
/**
 * What it took up of the asked one, or of a ticket between the two.
 */
tookUp: Array<TookUp>, };

export type MapRead = "read" | "not-asked" | "unread";

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type MustNot = { "kind": "place", place: TicketPlace,
/**
 * The changed files that lie in it and in no place added later; `null` where it is a concept the map did not tell of, or the
 * changes were not read.
 */
changed: Count | null,
/**
 * When the scope was widened into it or a part of it after all; `null` while it stands as it was set.
 */
widenedAt: Moment | null, } | { "kind": "words", words: string, };

/**
 * A line that stands as it did.
 */
export type NotSettledLine = { ticket: string, line: string, why: WhyNotSettled, };

export type OpenedTicket = { row: TicketRow, writtenBy: WrittenBy, asked: string, askedIs: AskedIs,
/**
 * The left lines of other tickets that it was written from.
 */
from: Array<WrittenFrom>,
/**
 * The line between two parts of the code it was written to settle, as Relations tells it now; `null` too
 * where the map does not have one of them any more.
 */
settles: LineEnds | null,
/**
 * `settles` cannot be told yet, as the tickets are still read or the map moved: ask again soon.
 */
isLineAwaited: boolean,
/**
 * The worktree it is done in; `null` until it is taken.
 */
folder: string | null,
/**
 * Where the sessions of its agent are told; `null` where Git lists its worktree no more.
 */
sessionPlace: SessionPlace | null,
/**
 * As it was set at the start; `row.places` has what was added too.
 */
mayChange: Array<TicketPlace>, widened: Array<PlacesAdded>,
/**
 * The other branches it went on in, the first one first. `row.branch` is the last of them.
 */
wentOn: Array<BranchMove>, mustNot: Array<MustNot>, doneWhen: Array<DoneWhen>, found: Array<FoundLine>, did: Array<Said>, decided: Array<Said>,
/**
 * First what was left out, then what was not checked.
 */
left: Array<LeftInTicket>, commits: TicketCommits, changes: TicketChanges, map: MapRead,
/**
 * The whole file, up to 256 KiB, to copy or to save elsewhere.
 */
markdown: string,
/**
 * The ticket's file on this computer.
 */
path: string, };

export type Part = { place: PartPlace,
/**
 * The compared tickets that were meant for it. 0 of a part that a line only leads to.
 */
tickets: Count,
/**
 * The told lines from it or to it, the weaker ones included.
 */
lines: Count,
/**
 * Whether what is told of it is all there is to say. Not where a line of it was left out for their number,
 * nor where of too few of its tickets anybody can tell what lay outside its scope.
 */
isJudged: boolean, };

export type PartNamed = { "kind": "concept", slug: string, map: AskedMap, } | { "kind": "folder", path: string, };

/**
 * A part of the product. A concept is told as a place of a ticket is, and a folder as one outside its scope.
 */
export type PartPlace = { "kind": "concept", concept: string, } | { "kind": "folder", folder: string, };

export type PersonLine = {
/**
 * `T-214`.
 */
ticket: string,
/**
 * Of that ticket.
 */
title: string,
/**
 * `L1`.
 */
line: string, text: string, };

export type PlaceChanged = { of: ChangedIn,
/**
 * The one with the most changed lines first.
 */
files: Array<TicketFile>, };

export type PlaceOf = { "kind": "concept", concept: string, note: string, } | { "kind": "module-of", concept: string, note: string, folder: string, } | { "kind": "folder", folder: string, };

export type PlaceOfWork = {
/**
 * The concept that has the files, or else their folder.
 */
place: PlaceOf,
/**
 * The one with the most changed lines first.
 */
files: Array<TicketFile>, };

export type PlacesAdded = { widenedAt: Moment,
/**
 * Another agent than the ticket's, where one did.
 */
by: string | null, places: Array<TicketPlace>, why: string, };

/**
 * What an agent wrote when it looked at a condition.
 */
export type PointLook = { lookedAt: Moment, how: string | null, by: string | null, };

export type PointStands = "met" | "not-met" | "not-checked";

export type RemoveHow = "remove" | "put-back";

export type Report = { "kind": "not-given" } | { "kind": "closed",
/**
 * When the agent last wrote its results.
 */
closedAt: Moment,
/**
 * The lines that were left and that nothing settled since.
 */
left: Count, };

/**
 * The later ticket replaced or removed so many of the code lines the earlier one added.
 */
export type Rewrite = { later: string, earlier: string, lines: Count,
/**
 * At least 10 lines and 1% of what the earlier one added: drawn. Others are told on a press.
 */
isDrawn: boolean, };

export type RowRead = { "kind": "ticket", row: TicketRow, } | { "kind": "newer", number: string, } | { "kind": "damaged", number: string, };

export type Said = {
/**
 * Another agent than the ticket's, where one said it.
 */
by: string | null, text: string, };

/**
 * Of `of` tickets whose first scope names `from`, `changed` also changed `to`, which lies outside it. A folder
 * is told as deep as the limits still hold, for the files below it that belong to no concept: no other line
 * from the same part leads to one above or below it, unless a ticket settles one of the two.
 *
 * A line stays while a ticket of the last 90 days is to settle it, and for 90 days after main took that one,
 * also where the limits do not hold any more.
 */
export type ScopeLine = { from: PartPlace, to: PartPlace, changed: Count, of: Count, work: LineWork, };

export type ScopesStand = { "kind": "none-merged" } | { "kind": "none-lately" } | { "kind": "too-many-without-scope" } | { "kind": "few" } | { "kind": "no-line" } | { "kind": "lines",
/**
 * At most five, the highest share first.
 */
lines: Array<ScopeLine>,
/**
 * Those that pass the same limits after them, in the same order.
 * At most a hundred.
 */
weaker: Array<ScopeLine>,
/**
 * How many pass them after those, and are not told.
 */
beyond: Count, };

export type SearchedAmong = "older";

/**
 * How Work's session list is asked for the agents of a ticket. The list tells no worktree of a repository
 * it is asked for by another folder than its top, such as the one that has the map.
 */
export type SessionPlace = { repositoryPath: string,
/**
 * The id a session names the ticket's worktree by.
 */
worktree: string, };

export type SettleHow = "not-needed" | "undo";

export type Settled = { "kind": "by-ticket", settledAt: Moment, ticket: string, } | { "kind": "not-needed", settledAt: Moment, };

export type ShowFile = "as-text" | "in-folder";

/**
 * The id the task has in the list of started work.
 */
export type TaskId = string;

export type TicketChanges = { "kind": "read", total: Count,
/**
 * `null` where that cannot be told: the ticket names no place, or a concept the map does not have.
 */
outside: Count | null,
/**
 * First each place of the ticket in its own order, also one without a file, and then what lies
 * in none of them. A file stands in one, and at most 2,000 are told.
 */
places: Array<PlaceChanged>, } | { "kind": "not-taken" } | { "kind": "not-read", why: ChangesNotRead, };

/**
 * Full hashes, `null` while nothing was seen.
 */
export type TicketCommits = {
/**
 * What its changes are counted from.
 */
base: string | null,
/**
 * The newest commit seen in the work, also once its branch is gone.
 */
newest: string | null,
/**
 * When that was made; `null` also where Git has cleared the commit away.
 */
newestAt: Moment | null,
/**
 * The commit of main that has it.
 */
landed: string | null,
/**
 * The newest first, at most 200, without merges.
 */
made: Array<CommitMade>, };

export type TicketFile = {
/**
 * From the top of the repository.
 */
path: string,
/**
 * `null` where they are not counted, as of a picture.
 */
lines: LinesChanged | null,
/**
 * Whether a commit of the work changes it. One that is `false` waits for its first commit.
 */
isCommitted: boolean,
/**
 * When it last changed on the disk; `null` once the work has left its worktree, and of a file that is gone.
 */
changedAt: Moment | null, };

export type TicketFileShowInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * `T-214`. The file is found by it, and no path is taken from the page.
 */
number: string, how: ShowFile, };

export type TicketInTime = {
/**
 * `T-214`.
 */
number: string, title: string, state: TicketState,
/**
 * The program that took it, as the ticket names it: `claude-code`.
 */
agent: string | null,
/**
 * `null` of one nobody took.
 */
beganAt: Moment | null,
/**
 * When its agent closed it, else when main took it; `null` while it is open or nobody took it. Of one without
 * either that is `gone` or `not-known`, the last moment anything was known of it.
 */
endedAt: Moment | null,
/**
 * Since when its agent waits for the person.
 */
waitingSinceAt: Moment | null,
/**
 * Left lines nobody settled, of which only a person can do so.
 */
leftForPerson: Count,
/**
 * Left lines nobody settled, all.
 */
left: Count, lines: LinesRead, };

export type TicketLinksInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * `T-214`.
 */
number: string, };

export type TicketLinksOutput = { "kind": "read",
/**
 * The lowest number first, the asked one among them, each once; none where that one is not there.
 */
tickets: Array<LinkedTicket>,
/**
 * Those a line names that are not linked by it: it was taken back, or no such ticket ever was.
 */
notLinked: Array<string>,
/**
 * Not every ticket that a line names was read, so there may be more.
 */
goesOn: boolean, } | { "kind": "unread", why: TicketsUnread, };

export type TicketNamed = {
/**
 * `T-214`.
 */
number: string,
/**
 * `false` once it is deleted.
 */
isThere: boolean, };

export type TicketOpenInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * `T-214`.
 */
number: string,
/**
 * The open folder that says what each file belongs to; without one there are folders alone.
 */
map?: AskedMap | null, };

export type TicketOpenOutput = { "kind": "open", ticket: OpenedTicket, } | { "kind": "newer",
/**
 * Its file on this computer.
 */
path: string, } | { "kind": "damaged", path: string,
/**
 * The file as it stands, up to 64 KiB.
 */
text: string,
/**
 * The file is longer than `text`.
 */
isCut: boolean, } | { "kind": "gone" } | { "kind": "unread", why: TicketsUnread, };

/**
 * A place a ticket names itself.
 */
export type TicketPlace = { "kind": "concept", concept: string, } | { "kind": "lost-concept", concept: string, } | { "kind": "path", path: string, };

export type TicketRemoveInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * `T-214`.
 */
number: string, how: RemoveHow, };

export type TicketRow = {
/**
 * `T-214`.
 */
number: string, title: string, state: TicketState, agentNow: AgentNow, report: Report,
/**
 * The program that took it, as the ticket names it: `claude-code`.
 */
agent: string | null,
/**
 * The task Atlas started whose folder the work stands in; `null` for work Atlas did not start. What
 * it asks the person is in `task_asks`.
 */
task: TaskId | null,
/**
 * `null` until it is taken, and of a worktree with no branch checked out.
 */
branch: string | null, writtenAt: Moment,
/**
 * When its work began; `null` until it is taken or started.
 */
beganAt: Moment | null,
/**
 * When its agent last did something for it: wrote in it, committed, or was at work. What a person does
 * with the ticket does not move it.
 */
lastWordAt: Moment,
/**
 * Since when its agent waits for the person; `null` also where only the waiting itself is known.
 */
waitingSinceAt: Moment | null,
/**
 * When main took its work.
 */
landedAt: Moment | null,
/**
 * All it may change by now, what was added later included.
 */
places: Array<TicketPlace>,
/**
 * The committed files outside `places`, and of an opened ticket those that wait for a commit too.
 * `null` where that is not known: not read yet, no place is named, or a concept the map does not have.
 */
outside: Count | null,
/**
 * The other open tickets that may change the same place, or did change the same file.
 */
sharesWith: Array<string>, };

export type TicketSettleInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, lines: Array<AskedLine>, how: SettleHow, };

export type TicketSettled = {
/**
 * Those that stand as they did.
 */
notSettled: Array<NotSettledLine>, };

/**
 * Worked out from Git and from what runs, and never written.
 */
export type TicketState = "not-taken" | "not-begun" | "working" | "waits-for-you" | "at-rest" | "merged" | "gone" | "not-known";

export type TicketTitled = {
/**
 * `T-214`.
 */
number: string, title: string, };

export type TicketWriteInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * The title is made of its first line.
 */
asked: string,
/**
 * The lines this ticket takes up. They are settled by it.
 */
from: Array<AskedLine>,
/**
 * The line it is to settle, by the two places it was told with, and no `from` or `worktree` beside it. The
 * ticket names both, and the newest tickets behind the line. Refused where there is no such line any
 * more, and where a ticket is on it already.
 */
line?: LineToSettle | null,
/**
 * The worktree whose branch it is for, where work goes on without one; else it waits for an agent.
 */
worktree?: string | null, };

export type TicketWritten = {
/**
 * `T-214`.
 */
number: string,
/**
 * Those of `from` that stay open or were settled before. The ticket stands either way.
 */
notSettled: Array<NotSettledLine>, };

export type TicketsListInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * The open folder that says which files a concept has; without one a ticket that names concepts has
 * no `outside`.
 */
map?: AskedMap | null, };

export type TicketsListOutput = { "kind": "read",
/**
 * Every open ticket, and those that ended in the last three days. The highest number first.
 */
rows: Array<RowRead>, keeps: KeepsBeingLeft, withoutTicket: Array<BranchWithoutTicket>,
/**
 * The finished tickets that are in no row. The search finds them.
 */
older: Count,
/**
 * Tickets past the newest 1,000 are read in the background, and an open one among them is not in
 * `rows` yet. `stamp` changes once they are read.
 */
isStillReading: boolean,
/**
 * `not-asked` also where no ticket names a concept.
 */
map: MapRead, stamp: TicketsStamp, } | { "kind": "unread", why: TicketsUnread, };

export type TicketsOfDay = { startsAt: Moment,
/**
 * Those that ended on it.
 */
tickets: Count, };

export type TicketsOfLineInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * As for the lines.
 */
map?: AskedMap | null, from: AskedPlace,
/**
 * `null` for all the compared tickets that were meant for `from`, wherever they went.
 */
to?: AskedPlace | null,
/**
 * How many rows the page has already.
 */
skip: number, };

export type TicketsOfLineOutput = { "kind": "reading", progress: TicketsReadSoFar, } | { "kind": "read",
/**
 * The tickets for `from` that changed `to`, which lies outside their first scope; `of` without a `to`.
 */
changed: Count,
/**
 * The tickets for `from`.
 */
of: Count,
/**
 * Of `changed`, those whose scope was widened into `to` later; 0 without a `to`.
 */
widened: Count,
/**
 * Why, the ticket merged last first, at most 50.
 */
reasons: Array<WidenedFor>,
/**
 * The tickets of `changed`, the one merged last first, at most 50. None of them says `outside` or
 * `sharesWith`.
 */
rows: Array<RowRead>, hasMore: boolean, map: MapRead, } | { "kind": "map-moved" } | { "kind": "unread", why: TicketsUnread, };

export type TicketsOutsideScopeInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * The open folder that says what each file belongs to; without one there are folders alone.
 */
map?: AskedMap | null, };

export type TicketsOutsideScopeOutput = { "kind": "reading", progress: TicketsReadSoFar, } | { "kind": "told", basis: Basis, standing: ScopesStand,
/**
 * The lines a ticket settled that fewer than a third of the 8 or more tickets begun since went again,
 * for 90 days. No other list has them.
 */
calmer: Array<ScopeLine>,
/**
 * Every part a compared ticket was meant for and each end of a line. The one with the most tickets first.
 * Tests, documents and translations are none.
 */
parts: Array<Part>, map: MapRead,
/**
 * The tickets a part needs before a line can begin at it.
 */
fewestTickets: Count,
/**
 * Whether what was read is kept for the next time. Where it is not, all of it is read again then.
 */
isKept: boolean,
/**
 * Whether Git tells what each concept had when a ticket for it began. Where it does not, a ticket that
 * changed nothing of a concept is not counted as going beyond it.
 */
isMapHistoryKnown: boolean, } | { "kind": "map-moved" } | { "kind": "unread", why: TicketsUnread, };

export type TicketsOverTimeInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * Only tickets that ended at this moment or before it; `null` for the newest, open ones and those nobody took included.
 */
untilAt?: Moment | null,
/**
 * Where each day of the strip begins on the person's clock, the newest first, at most 91; empty where no strip is asked for.
 */
dayStarts: Array<Moment>, };

export type TicketsOverTimeOutput = { "kind": "told",
/**
 * At most 300: not taken first, then open, then by end, the newest first.
 */
tickets: Array<TicketInTime>,
/**
 * Every pair of which one end is in `tickets`.
 */
rewrites: Array<Rewrite>,
/**
 * The other ends. One that was not read in time is missing, and `isStillReading` says so.
 */
others: Array<TicketTitled>, hasOlder: boolean,
/**
 * Tickets Git is still asked about, of `tickets` and, on an older page, of the 300 next later ones: ask
 * again soon. 0 where `isGitUnread`, though their `lines` stay `reading`.
 */
reading: Count,
/**
 * Git could not be asked about some of them; it is tried again after a while.
 */
isGitUnread: boolean,
/**
 * On an older page, tickets later than those 300 of which nobody knows yet whose lines they rewrote: a
 * rewrite by one of them is missing in `rewrites`, and no question about this page has it read.
 */
laterNotAsked: Count,
/**
 * One for each of `dayStarts`.
 */
days: Array<TicketsOfDay>,
/**
 * What tickets closed in the last 30 days left for a person, still open.
 */
forPerson: LeftForPerson,
/**
 * Not every ticket is in memory yet: ask again soon.
 */
isStillReading: boolean, } | { "kind": "unread", why: TicketsUnread, };

export type TicketsReadSoFar = { read: Count,
/**
 * While it equals `read`, Git still tells what each ticket changed. 0 until the tickets are listed.
 */
of: Count, };

export type TicketsRuleAddInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * As `tickets_rule` gave it with the text the person was shown.
 */
seen: string, };

export type TicketsRuleInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, };

export type TicketsRuleOutput = { "kind": "read",
/**
 * The files adding the rule writes, from the top of the repository: `AGENTS.md`, also where it is
 * still to be made, and a `CLAUDE.md` that does not import it, for Claude Code reads that one
 * instead. A link is named by the file it leads to. Empty where every agent meets the rule already.
 */
files: Array<string>,
/**
 * Those that have the rule already.
 */
havingIt: Array<string>,
/**
 * Those that `tickets_rule_take_back` takes the rule out of again: the last press since Atlas opened
 * added it there, and it stands there still.
 */
takesBackFrom: Array<string>,
/**
 * The part of the first of them that tells the rule, as it stands there, twelve lines at most.
 */
linesThere: string | null,
/**
 * `files` is one file that is not there yet. Where it is two, `AGENTS.md` may still have to be made.
 */
isNew: boolean,
/**
 * The lines that are added at the end of each, word for word.
 */
text: string,
/**
 * Given back to `tickets_rule_add`, which refuses once one of the files is another.
 */
seen: string, } | { "kind": "file-unread", file: string, } | { "kind": "unread", why: TicketsUnread, };

export type TicketsRuleTakeBackInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, };

export type TicketsRuleTakenBack = {
/**
 * The files the rule is out of again.
 */
from: Array<string>,
/**
 * Those it was added to as well and that have other words by now. Nothing was written there.
 */
left: Array<string>, };

export type TicketsSearchInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * Every word of it stands in a found ticket: in its number, words, branch or places.
 */
text: string,
/**
 * How many rows the page has already.
 */
skip: number,
/**
 * The open folder that says what a concept is called now; without one it is as the ticket wrote it.
 */
map?: AskedMap | null,
/**
 * Only the tickets about this part of the code: whose scope names the concept, or a path that is, lies in or
 * holds a path of its code. A folder at the top of the repository counts only where it is or lies in that code.
 */
part?: PartNamed | null,
/**
 * Only these; without it every ticket.
 */
among?: SearchedAmong | null, };

export type TicketsSearchOutput = { "kind": "read",
/**
 * The highest number first, at most 50. None of them says `outside` or `sharesWith`.
 */
rows: Array<RowRead>, hasMore: boolean,
/**
 * Not every old ticket was read in time, so there may be more.
 */
isStillReading: boolean, } | { "kind": "map-moved" } | { "kind": "unread", why: TicketsUnread, };

/**
 * Changes whenever something the list shows may have changed. The page only compares it.
 */
export type TicketsStamp = string;

export type TicketsStampInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, };

export type TicketsStampOutput = {
/**
 * `null` where `tickets_list` would answer `unread`.
 */
stamp: TicketsStamp | null, };

/**
 * Why no ticket is told of. The files are as they were.
 */
export type TicketsUnread = "not-granted" | "no-repository" | "unreadable";

export type TookUp = {
/**
 * The ticket that left it.
 */
from: string, text: string, };

/**
 * Who can settle it, by the agent's word.
 */
export type WhoSettles = "agent" | "person" | "another-computer";

export type WhyNoTicket = "too-few-since" | "calmer" | "not-nameable" | "needs-map";

export type WhyNotSettled = "gone" | "already-settled" | "newer" | "damaged" | "not-saved";

/**
 * What an agent wrote as it widened the scope of its ticket.
 */
export type WidenedFor = {
/**
 * `T-214`.
 */
ticket: string, widenedAt: Moment, why: string, };

export type WorkOfBranch = { of: BranchWithoutTicket,
/**
 * At most 2,000 of its committed files, by where they stand, the place with the most first; `null` where Git did
 * not tell in time.
 */
places: Array<PlaceOfWork> | null, };

export type WorkWithoutTicketInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * The open folder that says what each file belongs to; without one there are folders alone.
 */
map?: AskedMap | null, };

export type WorkWithoutTicketOutput = { "kind": "read",
/**
 * The one with the newest commit first, as in `tickets_list`.
 */
work: Array<WorkOfBranch>, map: MapRead, } | { "kind": "unread", why: TicketsUnread, };

export type WrittenBy = "agent" | "person" | "start";

export type WrittenFrom = { ticket: string, line: string,
/**
 * `null` where that ticket is gone, damaged or of a newer Atlas, or has no such line any more.
 */
text: string | null, };
