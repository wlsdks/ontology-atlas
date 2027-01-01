use std::convert::Infallible;
use std::io::Read as _;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Moment, Operation, Subject, Text, wire};
use confined_files::is_same_folder;
use folder_answers::evidence::Belonging;
use task_changes::{Limits, Lines, PlaceOf, Request, Worktree, read};
use work_tickets::{Left, Scope, SettledAs, Ticket, TicketNumber};

use super::tickets_outside_scope::PartPlace;
use crate::compositions::tickets::agents::TalkNow;
use crate::compositions::tickets::belongs::{asks_the_map, count_outside, grouped, kept, place_of};
use crate::compositions::tickets::git_reads::{Changed, committed_at};
use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::keeps_left::also_left_by;
use crate::compositions::tickets::outside_scope::compared::{Compared, MapGone};
use crate::compositions::tickets::outside_scope::ties_read::NotYet;
use crate::compositions::tickets::reads::{Asked, Reads, Tops, now_ms};
use crate::compositions::tickets::repository::{Present, Stands, base_at, base_of, locked};
use crate::compositions::tickets::row::{
    LONGEST_NUMBER, LONGEST_PATH, TicketPlace, TicketRow, TicketsUnread,
};
use crate::compositions::tickets::rows::{Open, count, row_of, sharing_with};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};
use crate::{resolve_as_far_as_it_exists, worktree_folders};

pub(crate) struct TicketOpen;

#[wire(input)]
pub(crate) struct TicketOpenInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// `T-214`.
    number: Text<LONGEST_NUMBER>,
    /// The open folder that says what each file belongs to; without one there are folders alone.
    map: Option<AskedMap>,
}

#[wire(output)]
pub(crate) enum TicketOpenOutput {
    Open {
        ticket: Box<OpenedTicket>,
    },
    /// A newer Atlas wrote it.
    Newer {
        /// Its file on this computer.
        path: String,
    },
    Damaged {
        path: String,
        /// The file as it stands, up to 64 KiB.
        text: String,
        /// The file is longer than `text`.
        is_cut: bool,
    },
    /// There is no such ticket, or not any more.
    Gone,
    Unread {
        why: TicketsUnread,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LineEnds {
    pub(crate) from: PartPlace,
    pub(crate) to: PartPlace,
    /// The newest tickets that changed both, at the time it was written.
    pub(crate) seen_in: Vec<TicketNamed>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketNamed {
    /// `T-214`.
    pub(crate) number: String,
    /// `false` once it is deleted.
    pub(crate) is_there: bool,
}

/// How Work's session list is asked for the agents of a ticket. The list tells no worktree of a repository
/// it is asked for by another folder than its top, such as the one that has the map.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SessionPlace {
    pub(crate) repository_path: String,
    /// The id a session names the ticket's worktree by.
    pub(crate) worktree: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct OpenedTicket {
    pub(crate) row: TicketRow,
    pub(crate) written_by: WrittenBy,
    pub(crate) asked: String,
    pub(crate) asked_is: AskedIs,
    /// The left lines of other tickets that it was written from.
    pub(crate) from: Vec<WrittenFrom>,
    /// The line between two parts of the code it was written to settle, as Relations tells it now; `null` too
    /// where the map does not have one of them any more.
    pub(crate) settles: Option<LineEnds>,
    /// `settles` cannot be told yet, as the tickets are still read or the map moved: ask again soon.
    pub(crate) is_line_awaited: bool,
    /// The worktree it is done in; `null` until it is taken.
    pub(crate) folder: Option<String>,
    /// Where the sessions of its agent are told; `null` where Git lists its worktree no more.
    pub(crate) session_place: Option<SessionPlace>,
    /// As it was set at the start; `row.places` has what was added too.
    pub(crate) may_change: Vec<TicketPlace>,
    pub(crate) widened: Vec<PlacesAdded>,
    /// The other branches it went on in, the first one first. `row.branch` is the last of them.
    pub(crate) went_on: Vec<BranchMove>,
    pub(crate) must_not: Vec<MustNot>,
    pub(crate) done_when: Vec<DoneWhen>,
    pub(crate) found: Vec<FoundLine>,
    pub(crate) did: Vec<Said>,
    pub(crate) decided: Vec<Said>,
    /// First what was left out, then what was not checked.
    pub(crate) left: Vec<LeftInTicket>,
    pub(crate) commits: TicketCommits,
    pub(crate) changes: TicketChanges,
    pub(crate) map: MapRead,
    /// The whole file, up to 256 KiB, to copy or to save elsewhere.
    pub(crate) markdown: String,
    /// The ticket's file on this computer.
    pub(crate) path: String,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WrittenBy {
    Agent,
    Person,
    /// A task that was started in Atlas.
    Start,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WrittenFrom {
    pub(crate) ticket: String,
    pub(crate) line: String,
    /// `null` where that ticket is gone, damaged or of a newer Atlas, or has no such line any more.
    pub(crate) text: Option<String>,
}

/// Whose words `asked` holds.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AskedIs {
    TheirWords,
    /// The agent's summary.
    MySummary,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PlacesAdded {
    pub(crate) widened_at: Moment,
    /// Another agent than the ticket's, where one did.
    pub(crate) by: Option<String>,
    pub(crate) places: Vec<TicketPlace>,
    pub(crate) why: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BranchMove {
    pub(crate) went_on_at: Moment,
    pub(crate) branch: String,
    /// The branch it was on before; `null` where none was checked out.
    pub(crate) from: Option<String>,
}

/// A commit of the work.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CommitMade {
    pub(crate) commit: String,
    pub(crate) made_at: Moment,
    pub(crate) subject: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum MustNot {
    /// Git can check it.
    Place {
        place: TicketPlace,
        /// The changed files that lie in it and in no place added later; `null` where it is a concept the map did not tell of, or the
        /// changes were not read.
        changed: Option<Count>,
        /// When the scope was widened into it or a part of it after all; `null` while it stands as it was set.
        widened_at: Option<Moment>,
    },
    /// Only a reader can check it.
    Words { words: String },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DoneWhen {
    pub(crate) text: String,
    /// The agent's word. While `checkedAt` is `null` nothing was said of it yet.
    pub(crate) met: PointStands,
    /// How that was seen, in the agent's words.
    pub(crate) how: Option<String>,
    /// Another agent than the ticket's, where one said it.
    pub(crate) by: Option<String>,
    pub(crate) checked_at: Option<Moment>,
    /// The files of the work that changed on the disk since it was last said to be met, there or in the close; `null` of one that
    /// is not met, and where the files are not on the disk any more.
    pub(crate) changed_since: Option<Count>,
    /// The looks at it before the last one, the first one first.
    pub(crate) earlier: Vec<PointLook>,
}

/// What an agent wrote when it looked at a condition.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PointLook {
    pub(crate) looked_at: Moment,
    pub(crate) how: Option<String>,
    pub(crate) by: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PointStands {
    Met,
    NotMet,
    NotChecked,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FoundLine {
    /// `null` of a line written by hand without its time.
    pub(crate) found_at: Option<Moment>,
    /// Another agent than the ticket's, where one wrote it.
    pub(crate) by: Option<String>,
    pub(crate) text: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Said {
    /// Another agent than the ticket's, where one said it.
    pub(crate) by: Option<String>,
    pub(crate) text: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeftInTicket {
    /// `L1`: names the line to `ticket_settle` and `ticket_write`.
    pub(crate) line: String,
    pub(crate) heading: LeftHeading,
    /// Another agent than the ticket's, where one left it.
    pub(crate) by: Option<String>,
    pub(crate) about: String,
    pub(crate) text: String,
    pub(crate) settled_by: Option<WhoSettles>,
    /// `null` while it is open.
    pub(crate) settled: Option<Settled>,
    /// The other tickets of the last 30 days that left the same label open.
    pub(crate) also_left_by: Count,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LeftHeading {
    LeftOut,
    NotChecked,
}

/// Who can settle it, by the agent's word.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WhoSettles {
    Agent,
    Person,
    AnotherComputer,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Settled {
    ByTicket { settled_at: Moment, ticket: String },
    NotNeeded { settled_at: Moment },
}

/// Full hashes, `null` while nothing was seen.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct TicketCommits {
    /// What its changes are counted from.
    pub(crate) base: Option<String>,
    /// The newest commit seen in the work, also once its branch is gone.
    pub(crate) newest: Option<String>,
    /// When that was made; `null` also where Git has cleared the commit away.
    pub(crate) newest_at: Option<Moment>,
    /// The commit of main that has it.
    pub(crate) landed: Option<String>,
    /// The newest first, at most 200, without merges.
    pub(crate) made: Vec<CommitMade>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TicketChanges {
    Read {
        total: Count,
        /// `null` where that cannot be told: the ticket names no place, or a concept the map does not have.
        outside: Option<Count>,
        /// First each place of the ticket in its own order, also one without a file, and then what lies
        /// in none of them. A file stands in one, and at most 2,000 are told.
        places: Vec<PlaceChanged>,
    },
    /// Nobody took it yet.
    NotTaken,
    NotRead {
        why: ChangesNotRead,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ChangesNotRead {
    /// It names concepts, and the map that knows their files was not read.
    NeedsMap,
    /// Its worktree and its commits are not there any more.
    Gone,
    /// Git gave no answer in time.
    Unreadable,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PlaceChanged {
    pub(crate) of: ChangedIn,
    /// The one with the most changed lines first.
    pub(crate) files: Vec<TicketFile>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ChangedIn {
    /// One of `row.places`.
    Scope { place: TicketPlace },
    /// The concept that has the files, or else their folder.
    Outside { place: PlaceOf },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketFile {
    /// From the top of the repository.
    pub(crate) path: String,
    /// `null` where they are not counted, as of a picture.
    pub(crate) lines: Option<LinesChanged>,
    /// Whether a commit of the work changes it. One that is `false` waits for its first commit.
    pub(crate) is_committed: bool,
    /// When it last changed on the disk; `null` once the work has left its worktree, and of a file that is gone.
    pub(crate) changed_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct LinesChanged {
    pub(crate) added: Count,
    pub(crate) removed: Count,
}

impl Operation for TicketOpen {
    const NAME: &'static str = "ticket_open";
    const SUMMARY: &'static str = "One ticket whole: what was set at its start beside the files that changed, and what was left.";
}

impl Fetch for TicketOpen {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TicketOpenInput;
    type Output = TicketOpenOutput;
    type Failure = Infallible;

    fn subject(input: &TicketOpenInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketOpen> for Reads {
    fn fetch(
        &self,
        input: TicketOpenInput,
        budget: &Budget,
    ) -> Result<TicketOpenOutput, Halt<Infallible>> {
        let Some(number) = TicketNumber::parse(input.number.as_str()) else {
            return Ok(TicketOpenOutput::Gone);
        };
        let folder = input.repository_path.as_str();
        let told = self.with_present(folder, budget, |asked, present, talks| {
            let path = asked.store.file_of(number);
            let read = present.read_of(&asked.store, number);
            let written = path.to_string_lossy().into_owned();
            match read {
                None => Err(TicketOpenOutput::Gone),
                Some(Read::Newer) => Err(TicketOpenOutput::Newer { path: written }),
                Some(Read::Damaged) => {
                    let (text, is_cut) = text_of(&path, DAMAGED_TOLD).unwrap_or_default();
                    Err(TicketOpenOutput::Damaged {
                        path: written,
                        text,
                        is_cut,
                    })
                }
                Some(Read::Ticket(ticket)) => {
                    let (markdown, _) = text_of(&path, LONGEST_TICKET).unwrap_or_default();
                    let draft = self.draft_of(asked, present, talks, &ticket);
                    Ok((ticket, draft, markdown, written))
                }
            }
        })?;
        Ok(match told {
            Err(why) => TicketOpenOutput::Unread { why },
            Ok(Err(told)) => told,
            Ok(Ok((mut ticket, mut draft, markdown, path))) => {
                let map = input.map.as_ref();
                let others = draft.others.iter().map(|(other, _)| other);
                let names = self.names_for(map, std::iter::once(&ticket).chain(others));
                let others = draft.others.iter_mut().map(|(other, _)| other);
                for ticket in std::iter::once(&mut ticket).chain(others) {
                    names.follow(ticket);
                }
                let settles = ticket.mends.as_ref();
                let settles =
                    settles.map(|mends| self.line_of(number, &mends.seen_in, folder, map, budget));
                let opened = draft.told(self, map, &ticket, settles, markdown, path);
                TicketOpenOutput::Open {
                    ticket: Box::new(opened),
                }
            }
        })
    }
}

/// What is shown of a damaged file.
const DAMAGED_TOLD: u64 = 64 * 1024;
/// A person may write on in one by hand.
const LONGEST_TICKET: u64 = 256 * 1024;

fn text_of(path: &Path, most: u64) -> Option<(String, bool)> {
    let file = confined_files::open_the_only_name(path).ok()?;
    let mut bytes = Vec::new();
    file.take(most + 1).read_to_end(&mut bytes).ok()?;
    let is_cut = bytes.len() as u64 > most;
    bytes.truncate(usize::try_from(most).unwrap_or(usize::MAX));
    Some((String::from_utf8_lossy(&bytes).into_owned(), is_cut))
}

/// The tickets are still read, or the map moved on.
struct LineAwaited;

/// An opened ticket before the map was asked.
struct Draft {
    session_place: Option<SessionPlace>,
    tops: Tops,
    stands: Stands,
    /// The open ones it may meet, itself not among them.
    others: Vec<Open>,
    also_left_by: Vec<usize>,
    from: Vec<WrittenFrom>,
    commits: TicketCommits,
    files: Result<Vec<(TicketFile, Changed)>, TicketChanges>,
}

impl Reads {
    /// The line that the ticket is to settle, as Relations tells it.
    fn line_of(
        &self,
        number: TicketNumber,
        seen_in: &[TicketNumber],
        folder: &str,
        map: Option<&AskedMap>,
        budget: &Budget,
    ) -> Result<Option<LineEnds>, LineAwaited> {
        let ground = match self.ground(folder, budget).map_err(|_late| LineAwaited)? {
            Ok(ground) => ground,
            Err(NotYet::Reading(_)) => return Err(LineAwaited),
            Err(NotYet::Unread(_)) => return Ok(None),
        };
        let (ties, files_now) = (&ground.ties, &ground.files_now);
        let compared = Compared::of(
            ties,
            self,
            map,
            &ground.tops,
            files_now,
            ground.git_ends,
            now_ms(),
        );
        let compared = compared.map_err(|MapGone| LineAwaited)?;
        let Some((from, to)) = compared.settled_by(number) else {
            return Ok(None);
        };
        let seen_in = seen_in.iter().map(|number| TicketNamed {
            number: number.to_string(),
            is_there: ground.store.file_of(*number).exists(),
        });
        Ok(Some(LineEnds {
            from,
            to,
            seen_in: seen_in.collect(),
        }))
    }

    fn draft_of(
        &self,
        asked: &Asked,
        present: &Present,
        talks: &[TalkNow],
        ticket: &Ticket,
    ) -> Draft {
        let top = asked.store.top();
        let tickets = present.that_may_have_left();
        let stands = present.stands(ticket, talks);
        let others = present.read.iter().filter_map(|(_, read)| read.ticket());
        let others = others.filter(|one| {
            let is_open = one.is_taken() && present.stands(one, talks).state.is_open();
            is_open && one.number != ticket.number
        });
        let others = others.map(|one| (Arc::clone(one), present.git_says(one)));
        // Work that ended meets nobody any more.
        let meets = ticket.is_taken() && stands.state.is_open();
        let others = if meets { others.collect() } else { Vec::new() };
        let now_ms = now_ms();
        let also = |left: &Left| also_left_by(&tickets, ticket, &left.about, now_ms);
        let base = ticket.base.clone().or_else(|| {
            let now = &present.git.as_ref()?.now;
            base_of(top, ticket, ticket.landed.as_ref(), now)
        });
        let newest = ticket.commit.clone();
        let between = base.as_deref().zip(newest.as_deref());
        let made =
            between.and_then(|(base, commit)| asked.repository.made_between(top, base, commit));
        let made = made
            .iter()
            .flat_map(|made| made.iter())
            .map(|one| CommitMade {
                commit: one.commit.clone(),
                made_at: one.at,
                subject: one.subject.clone(),
            });
        let commits = TicketCommits {
            made: made.collect(),
            newest_at: newest.as_ref().and_then(|commit| committed_at(top, commit)),
            landed: ticket.landed.as_ref().map(|landed| landed.commit.clone()),
            base,
            newest,
        };
        let own = present.own_worktree_of(ticket);
        Draft {
            session_place: own.and_then(|place| session_place(top, &place.folder)),
            files: self.files_of(asked, present, ticket, &stands, &commits),
            tops: present.tops(&asked.store),
            others,
            also_left_by: ticket.left().map(also).collect(),
            from: written_from(asked, present, ticket),
            commits,
            stands,
        }
    }

    /// What the commits changed, and over it what the worktree has now as long as the work goes on there.
    fn files_of(
        &self,
        asked: &Asked,
        present: &Present,
        ticket: &Ticket,
        stands: &Stands,
        commits: &TicketCommits,
    ) -> Result<Vec<(TicketFile, Changed)>, TicketChanges> {
        if !ticket.is_taken() {
            return Err(TicketChanges::NotTaken);
        }
        let not_read = |why| Err(TicketChanges::NotRead { why });
        let between = commits.base.as_deref().zip(commits.newest.as_deref());
        let committed = between.and_then(|(base, commit)| {
            let repository = &asked.repository;
            repository.committed_between(asked.store.top(), base, commit)
        });
        let worktree = present.goes_on_in(ticket, stands);
        let on_disk = worktree.map(|place| {
            // Before its first commit too, what main got meanwhile is none of the work.
            let base = commits.base.clone().or_else(|| {
                let now = &present.git.as_ref()?.now;
                base_at(asked.store.top(), ticket, place.start.as_deref()?, now)
            });
            let base = base.or_else(|| ticket.start.clone());
            self.on_disk(asked, present, &place.folder, base)
        });
        let on_disk = match (on_disk, &committed) {
            (Some(Some(files)), _) => files,
            (Some(None), None) => return not_read(ChangesNotRead::Unreadable),
            (None, None) if commits.newest_at.is_some() => {
                return not_read(ChangesNotRead::Unreadable);
            }
            (None, None) => return not_read(ChangesNotRead::Gone),
            // In the middle of a rebase the files on the disk are not the work's own alone.
            (Some(None) | None, Some(_)) => Vec::new(),
        };
        let committed = committed.map_or_default(|files| files.to_vec());
        let has = |file: &Changed| committed.iter().any(|one| one.path() == file.path());
        // The commits of a ticket are not known before the first look at it, and the disk tells its files at once.
        let on_disk: Vec<(Changed, bool)> = on_disk
            .into_iter()
            .map(|(file, is_as_committed)| {
                let is_committed = is_as_committed || has(&file);
                (file, is_committed)
            })
            .collect();
        let only_committed = committed
            .iter()
            .filter(|file| !on_disk.iter().any(|(one, _)| one.path() == file.path()));
        let only_committed: Vec<_> = only_committed.map(|file| (file.clone(), true)).collect();
        let files = on_disk.into_iter().chain(only_committed);
        let told = files.map(|(file, is_committed)| {
            let told = TicketFile {
                path: file.path().to_string(),
                lines: file.lines,
                is_committed,
                changed_at: file.on_disk_at,
            };
            (told, file)
        });
        Ok(told.collect())
    }

    /// Every file that differs from `base`, and whether the last commit has it as it is on the disk. `None` where
    /// that was not read.
    fn on_disk(
        &self,
        asked: &Asked,
        present: &Present,
        folder: &Path,
        base: Option<String>,
    ) -> Option<Vec<(Changed, bool)>> {
        let left = hardened_git::last_moment()?.saturating_duration_since(Instant::now());
        let of_this = task_changes::Asked {
            task: folder.to_string_lossy().into_owned(),
            worktree: Ok(Worktree {
                folder: folder.to_path_buf(),
                began_at: None,
                counted_from: base,
            }),
        };
        let git = present.git.as_ref()?;
        let request = Request {
            environment: (self.needs.environment)(),
            shared: asked.store.shared(),
            main_line: git.now.main_line(),
            tasks: std::slice::from_ref(&of_this),
            holds_secret: self.needs.holds_secret,
            limits: Limits {
                whole_question: left,
                ..Limits::default()
            },
        };
        let mut kept = locked(&asked.repository.uncommitted);
        let (_, changes) = read(&request, &mut kept).tasks.pop()?;
        let files = changes.ok()?;
        let told = files.files.iter().map(|file| {
            let of_ticket = Changed {
                names: file.names().map(str::to_string).collect(),
                lines: match file.lines {
                    Lines::Counted { added, removed } => Some(LinesChanged { added, removed }),
                    Lines::Binary | Lines::NotCounted { .. } => None,
                },
                on_disk_at: file.changed_at.and_then(Moment::at_epoch_ms),
            };
            (of_ticket, file.is_committed)
        });
        Some(told.collect())
    }
}

impl Draft {
    fn told(
        self,
        reads: &Reads,
        map: Option<&AskedMap>,
        ticket: &Ticket,
        settles: Option<Result<Option<LineEnds>, LineAwaited>>,
        markdown: String,
        path: String,
    ) -> OpenedTicket {
        let scopes = ticket.scope();
        let read = self.files.as_ref().map_or_default(Vec::as_slice);
        let names: Vec<&[String]> = read.iter().map(|(_, file)| file.names.as_slice()).collect();
        let places = scopes.iter().chain(&ticket.must_not_change);
        let of_others: Vec<Scope> = self.others.iter().flat_map(|it| it.0.scope()).collect();
        let places = places.chain(&of_others);
        let mut map = reads.on_the_map(map, &self.tops, &names, places);
        let shares = sharing_with(ticket, &self.others, &map);
        let shares = shares.iter().map(ToString::to_string).collect();
        let belongs = std::mem::take(&mut map.files).into_iter().map(Some);
        let mut belongs = belongs.chain(std::iter::repeat(None));
        let files = self.files.map(|files| {
            let files = files.into_iter();
            files
                .map(|(told, file)| (told, file, belongs.next().flatten()))
                .collect::<Vec<_>>()
        });
        let needs_map = |files: &Vec<(TicketFile, Changed, Option<Belonging>)>| {
            let mut unplaced = files.iter().filter(|(_, _, belongs)| belongs.is_none());
            unplaced.any(|(_, file, _)| asks_the_map(&scopes, file))
        };
        let files = match files {
            Ok(files) if needs_map(&files) => Err(TicketChanges::NotRead {
                why: ChangesNotRead::NeedsMap,
            }),
            files => files,
        };
        let missing = map.missing;
        let must_not = ticket.must_not_change.iter().map(|scope| {
            let files = files.as_ref().ok();
            let kept = files.and_then(|files| kept(scope, &ticket.widened, &missing, files));
            let taken_in = kept.as_ref().and_then(|kept| kept.taken_in);
            MustNot::Place {
                place: place_of(scope),
                changed: kept.map(|kept| count(kept.changed)),
                widened_at: taken_in.or_else(|| ticket.widened_into(scope)),
            }
        });
        let words = ticket.must_not.iter().cloned();
        let must_not = must_not.chain(words.map(|words| MustNot::Words { words }));
        let must_not = must_not.collect();
        // Before the files are given away.
        let on_disk: Vec<Moment> = files.as_ref().map_or_default(|files| {
            let on_disk = files.iter().filter_map(|(_, file, _)| file.on_disk_at);
            on_disk.collect()
        });
        let done_when = ticket.done_when.iter();
        let done_when = done_when.map(|point| DoneWhen::of(point, ticket.closed, &on_disk));
        let done_when = done_when.collect();
        let (outside, changes) = match files {
            Err(changes) => (None, changes),
            Ok(files) => {
                let each = files
                    .iter()
                    .map(|(_, file, belongs)| (file, belongs.as_ref()));
                let outside = count_outside(&scopes, &missing, each);
                let changes = TicketChanges::Read {
                    total: count(files.len()),
                    outside: outside.map(count),
                    places: grouped(&scopes, files),
                };
                (outside, changes)
            }
        };
        OpenedTicket {
            row: row_of(ticket, self.stands, outside, shares),
            written_by: ticket.written_by.into(),
            asked: ticket.asked.clone(),
            asked_is: ticket.asked_is.into(),
            from: self.from,
            is_line_awaited: matches!(settles, Some(Err(LineAwaited))),
            settles: settles.and_then(Result::ok).flatten(),
            session_place: self.session_place,
            folder: ticket
                .folder
                .as_ref()
                .map(|folder| folder.to_string_lossy().into_owned()),
            may_change: ticket.may_change.iter().map(place_of).collect(),
            widened: ticket.widened.iter().map(PlacesAdded::of).collect(),
            went_on: ticket.went_on.iter().map(BranchMove::of).collect(),
            must_not,
            done_when,
            found: ticket.found.iter().map(FoundLine::of).collect(),
            did: ticket.did.iter().map(Said::of).collect(),
            decided: ticket.decided.iter().map(Said::of).collect(),
            left: left_in(ticket, &self.also_left_by),
            commits: self.commits,
            changes,
            map: map.read,
            markdown,
            path,
        }
    }
}

/// It reads Git's small files and starts no program.
fn session_place(top: &Path, folder: &Path) -> Option<SessionPlace> {
    let top = resolve_as_far_as_it_exists(&top.to_string_lossy());
    let mut listed = worktree_folders(&top).into_iter();
    listed.find_map(|(at, worktree)| {
        is_same_folder(&at, folder).then(|| SessionPlace {
            repository_path: top.to_string_lossy().into_owned(),
            worktree,
        })
    })
}

/// Without the lines that the tickets which left them took back since.
fn written_from(asked: &Asked, present: &Present, ticket: &Ticket) -> Vec<WrittenFrom> {
    let told = ticket.from.iter().filter_map(|from| {
        let read = present.read_of(&asked.store, from.ticket);
        let earlier = read.as_ref().and_then(Read::ticket);
        if earlier.is_some_and(|earlier| !earlier.lets(from.line, ticket.number)) {
            return None;
        }
        let left = earlier.and_then(|earlier| earlier.left().find(|left| left.line == from.line));
        Some(WrittenFrom {
            ticket: from.ticket.to_string(),
            line: from.line.to_string(),
            text: left.map(|left| left.text.clone()),
        })
    });
    told.collect()
}

fn left_in(ticket: &Ticket, also_left_by: &[usize]) -> Vec<LeftInTicket> {
    let headings = std::iter::repeat_n(LeftHeading::LeftOut, ticket.left_out.len())
        .chain(std::iter::repeat(LeftHeading::NotChecked));
    let left = ticket.left().zip(headings).zip(also_left_by);
    let told = left.map(|((left, heading), also)| {
        let last = ticket.settled.iter().rfind(|one| one.line == left.line);
        LeftInTicket {
            line: left.line.to_string(),
            heading,
            by: left.by.clone(),
            about: left.about.clone(),
            text: left.text.clone(),
            settled_by: left.settled_by.map(Into::into),
            settled: last.and_then(|last| match last.how {
                SettledAs::Ticket(ticket) => Some(Settled::ByTicket {
                    settled_at: last.at,
                    ticket: ticket.to_string(),
                }),
                SettledAs::NotNeeded => Some(Settled::NotNeeded {
                    settled_at: last.at,
                }),
                SettledAs::OpenAgain => None,
            }),
            also_left_by: count(*also),
        }
    });
    told.collect()
}

impl PlacesAdded {
    fn of(more: &work_tickets::Widened) -> Self {
        Self {
            widened_at: more.at,
            by: more.by.clone(),
            places: more.may_change.iter().map(place_of).collect(),
            why: more.why.clone(),
        }
    }
}

impl BranchMove {
    fn of(moved: &work_tickets::WentOn) -> Self {
        Self {
            went_on_at: moved.at,
            branch: moved.branch.clone(),
            from: moved.from.clone(),
        }
    }
}

impl DoneWhen {
    /// `on_disk`: when each file of the work last changed there; none once the work is off the disk.
    fn of(point: &work_tickets::DoneWhen, closed: Option<Moment>, on_disk: &[Moment]) -> Self {
        let check = point.last_check();
        let earlier = point
            .checks
            .split_last()
            .map_or_default(|(_, before)| before);
        // A close says it of each point once more, also where the same words are not written again.
        let said = check.map(|check| check.at).max(closed);
        let is_met = point.met == work_tickets::Met::Met;
        let said = said.filter(|_| is_met && !on_disk.is_empty());
        Self {
            text: point.text.clone(),
            met: match point.met {
                work_tickets::Met::Met => PointStands::Met,
                work_tickets::Met::NotMet => PointStands::NotMet,
                work_tickets::Met::NotChecked => PointStands::NotChecked,
            },
            how: check.and_then(|check| check.how.clone()),
            by: check.and_then(|check| check.by.clone()),
            checked_at: check.map(|check| check.at),
            changed_since: said.map(|said| {
                let later = on_disk.iter().filter(|at| is_after(**at, said));
                count(later.count())
            }),
            earlier: earlier.iter().map(PointLook::of).collect(),
        }
    }
}

/// A ticket keeps whole seconds, so what was written within the same one came before.
fn is_after(changed: Moment, said: Moment) -> bool {
    changed.epoch_ms().div_euclid(1000) > said.epoch_ms().div_euclid(1000)
}

impl PointLook {
    fn of(check: &work_tickets::Check) -> Self {
        Self {
            looked_at: check.at,
            how: check.how.clone(),
            by: check.by.clone(),
        }
    }
}

impl Said {
    fn of(line: &work_tickets::Said) -> Self {
        Self {
            by: line.by.clone(),
            text: line.text.clone(),
        }
    }
}

impl FoundLine {
    fn of(line: &work_tickets::Finding) -> Self {
        Self {
            found_at: line.at,
            by: line.by.clone(),
            text: line.text.clone(),
        }
    }
}

impl From<work_tickets::WrittenBy> for WrittenBy {
    fn from(by: work_tickets::WrittenBy) -> Self {
        match by {
            work_tickets::WrittenBy::Agent => Self::Agent,
            work_tickets::WrittenBy::Person => Self::Person,
            work_tickets::WrittenBy::Start => Self::Start,
        }
    }
}

impl From<work_tickets::AskedIs> for AskedIs {
    fn from(words: work_tickets::AskedIs) -> Self {
        match words {
            work_tickets::AskedIs::TheirWords => Self::TheirWords,
            work_tickets::AskedIs::MySummary => Self::MySummary,
        }
    }
}

impl From<work_tickets::SettledBy> for WhoSettles {
    fn from(by: work_tickets::SettledBy) -> Self {
        match by {
            work_tickets::SettledBy::Agent => Self::Agent,
            work_tickets::SettledBy::Person => Self::Person,
            work_tickets::SettledBy::AnotherComputer => Self::AnotherComputer,
        }
    }
}

#[cfg(test)]
#[path = "ticket_open_tests.rs"]
mod tests;
