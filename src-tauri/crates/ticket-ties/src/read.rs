use std::collections::HashMap;
use std::io;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use atlas_contract::Moment;
use confined_files::ProbeFolder;
use hardened_git::{CommitId, GitRunError};
use work_tickets::{
    Found, Landed, LeftLine, Mention, NotWritten, Ticket, TicketNumber, TicketStore,
};

use crate::changes::{Between, Pair, between};
use crate::git::GitFailed;
use crate::kept::{Book, Entry, Stamp};
use crate::kind::{FileKind, file_kind};
use crate::place::{Meant, kept_as_read, mended, whole_scope};
use crate::shelf::Shelf;

/// A file of the repository, by its name at the time of the change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct FileId(pub(crate) u32);

impl FileId {
    /// Below [`Ties::file_count`].
    pub fn index(self) -> usize {
        usize::try_from(self.0).unwrap_or(usize::MAX)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Changed {
    /// The ticket names no two commits yet, or Git was not asked to the end.
    NotKnown,
    /// Git has one of its two commits no more. It is asked again at each look.
    NotInGit,
    /// Of a moved file both names.
    Files(Vec<FileId>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wider {
    pub at: Moment,
    pub places: Vec<Meant>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tie {
    pub number: TicketNumber,
    /// Where it was meant to change the repository, as it was first written. Empty where a place of it cannot
    /// be read: what lies there would seem to lie outside.
    pub first_scope: Vec<Meant>,
    /// What was added to that later.
    pub wider: Vec<Wider>,
    pub from: Vec<LeftLine>,
    /// The parts the line it settles leads from and to.
    pub mends: Option<[Meant; 2]>,
    pub began: Option<Moment>,
    pub landed: Option<Landed>,
    /// When its agent closed it last.
    pub closed: Option<Moment>,
    /// The commit its worktree stood at when it began.
    pub start: Option<String>,
    pub base: Option<String>,
    pub commit: Option<String>,
    pub changed: Changed,
}

/// Every ticket of a repository that this build reads, the lowest number first.
#[derive(Debug)]
pub struct Ties {
    pub tickets: Vec<Tie>,
    /// Those a newer Atlas wrote, and damaged ones.
    pub unread: Vec<TicketNumber>,
    /// Why the next look has to read them all again.
    pub not_kept: Option<io::Error>,
    /// Why Git told nothing of some tickets whose commits are named.
    pub git_failed: Option<GitFailed>,
    files: Vec<(String, FileKind)>,
}

impl Ties {
    pub fn tie(&self, number: TicketNumber) -> Option<&Tie> {
        let at = self.tickets.binary_search_by_key(&number, |tie| tie.number);
        self.tickets.get(at.ok()?)
    }

    pub fn file_count(&self) -> usize {
        self.files.len()
    }

    /// From the top of the repository.
    pub fn path(&self, file: FileId) -> &str {
        self.file(file).map_or("", |(path, _)| path)
    }

    pub fn kind(&self, file: FileId) -> FileKind {
        self.file(file).map_or(FileKind::Code, |(_, kind)| *kind)
    }

    fn file(&self, file: FileId) -> Option<&(String, FileKind)> {
        self.files.get(file.index())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    pub read: usize,
    pub of: usize,
}

/// Who waits for the first read of many tickets.
pub struct Watch<'a> {
    /// Asked often; what was read until then is kept for the next look.
    pub stop: &'a dyn Fn() -> bool,
    pub progress: &'a dyn Fn(Progress),
}

#[derive(Debug, thiserror::Error)]
pub enum NotRead {
    #[error("the reader was stopped")]
    Stopped,
    #[error("the tickets cannot be listed: {0}")]
    NotListed(#[from] io::Error),
}

/// The tickets of `store`, of which only the files that are others than last time are read. `cache` is the
/// app's cache folder.
pub fn read(store: &TicketStore, cache: &Path, watch: &Watch<'_>) -> Result<Ties, NotRead> {
    let (shelf, book) = match Shelf::<Book>::open(cache, store.shared()) {
        Ok((shelf, book)) => (Ok(shelf), book),
        Err(error) => (Err(error), Book::default()),
    };
    let mut reading = Reading {
        store,
        watch,
        ids: HashMap::new(),
        is_new: false,
        git_failed: None,
        book,
    };
    let read = reading.catch_up();
    let not_kept = match shelf {
        Ok(mut shelf) if reading.is_new => {
            reading.book.drop_unnamed_paths();
            shelf.keep(&reading.book).err()
        }
        Ok(_) => None,
        Err(error) => Some(error),
    };
    read.map(|()| ties_of(reading.book, not_kept, reading.git_failed))
}

fn now_ms() -> i64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.map_or(0, |since| {
        i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
    })
}

struct Reading<'a> {
    store: &'a TicketStore,
    watch: &'a Watch<'a>,
    book: Book,
    /// Of the book's paths; empty until a new one comes.
    ids: HashMap<String, FileId>,
    is_new: bool,
    git_failed: Option<GitFailed>,
}

impl Reading<'_> {
    fn catch_up(&mut self) -> Result<(), NotRead> {
        let looked_at_ms = now_ms();
        let stamps = self.stamps()?;
        let known = self.book.tickets.len();
        self.book
            .tickets
            .retain(|number, _| stamps.contains_key(number));
        self.is_new |= self.book.tickets.len() != known;
        let moved: Vec<(TicketNumber, Stamp)> = stamps
            .iter()
            .filter(|(number, stamp)| {
                let kept = self.book.tickets.get(number);
                // One this build could not read may be one the next build can.
                kept.is_none_or(|entry| entry.stamp != **stamp || entry.tie.is_none())
            })
            .map(|(number, stamp)| (*number, *stamp))
            .collect();
        let mut progress = Progress {
            read: stamps.len() - moved.len(),
            of: stamps.len(),
        };
        for (number, stamp) in moved {
            if (self.watch.stop)() {
                return Err(NotRead::Stopped);
            }
            self.read_one(number, stamp.to_keep(looked_at_ms));
            progress.read += 1;
            (self.watch.progress)(progress);
        }
        self.ask_git()
    }

    /// Every ticket's stamp, taken before its file is read: a write in between shows at the next look.
    fn stamps(&self) -> io::Result<HashMap<TicketNumber, Stamp>> {
        let numbers = self.store.numbers()?;
        if numbers.is_empty() {
            return Ok(HashMap::new());
        }
        let folder = ProbeFolder::open(self.store.folder())?;
        let mut stamps = HashMap::with_capacity(numbers.len());
        for number in numbers {
            let file = self.store.file_of(number);
            let name = file.file_name().unwrap_or_default().to_string_lossy();
            // One removed since it was listed has none.
            if let Some(facts) = folder.facts(&name)? {
                let stamp = Stamp {
                    modified_ms: facts.modified_ms,
                    size: facts.size,
                };
                stamps.insert(number, stamp);
            }
        }
        Ok(stamps)
    }

    fn read_one(&mut self, number: TicketNumber, stamp: Stamp) {
        let before = self.book.tickets.remove(&number);
        let was_unread = |entry: &Entry| entry.stamp == stamp && entry.tie.is_none();
        let was_unread = before.as_ref().is_some_and(was_unread);
        let tie = match self.store.read(number) {
            Ok(Found::Ticket(ticket)) => Some(tie_of(*ticket, before.and_then(|entry| entry.tie))),
            Err(NotWritten::NoSuchTicket) => {
                self.is_new = true;
                return;
            }
            Ok(Found::Newer | Found::Damaged) | Err(_) => None,
        };
        self.is_new |= !(was_unread && tie.is_none());
        self.book.tickets.insert(number, Entry { stamp, tie });
    }

    fn ask_git(&mut self) -> Result<(), NotRead> {
        let mut asked: HashMap<Pair, Vec<TicketNumber>> = HashMap::new();
        let mut pairs = Vec::new();
        let mut not_ids = Vec::new();
        let asked_up_to = self.book.asked_up_to;
        let is_behind = |(number, _): &(&TicketNumber, &Entry)| Some(**number) > asked_up_to;
        let tickets = self.book.tickets.iter();
        let (behind, up_to) = (tickets.clone().filter(is_behind), tickets);
        for (number, entry) in behind.chain(up_to.filter(|one| !is_behind(one))) {
            let Some(tie) = entry
                .tie
                .as_ref()
                .filter(|tie| tie.changed == Changed::NotKnown)
            else {
                continue;
            };
            let (Some(base), Some(commit)) = (&tie.base, &tie.commit) else {
                continue;
            };
            let (Some(base), Some(commit)) = (CommitId::new(base), CommitId::new(commit)) else {
                not_ids.push(*number);
                continue;
            };
            let pair = Pair { base, commit };
            let of_the_pair = asked.entry(pair.clone()).or_insert_with(|| {
                pairs.push(pair);
                Vec::new()
            });
            of_the_pair.push(*number);
        }
        for number in not_ids {
            self.set_changed(number, &Changed::NotInGit);
        }
        if pairs.is_empty() {
            return Ok(());
        }
        let (top, watch) = (self.store.top().to_path_buf(), self.watch);
        let mut last_broken = None;
        let ended = between(&top, &pairs, watch.stop, &mut |pair, told| {
            let changed = match told {
                Between::Broken => {
                    let of_the_pair = asked.get(pair).and_then(|numbers| numbers.first());
                    last_broken = of_the_pair.copied();
                    return;
                }
                Between::NotInGit => Changed::NotInGit,
                Between::Files(files) => {
                    Changed::Files(files.into_iter().map(|path| self.id_of(path)).collect())
                }
            };
            for number in asked.get(pair).into_iter().flatten() {
                self.set_changed(*number, &changed);
            }
        });
        match ended {
            Err(GitFailed::Run(GitRunError::Stopped)) => Err(NotRead::Stopped),
            // What Git did not tell is not known, and asked for next time.
            told => {
                let is_cut_short = matches!(told, Err(GitFailed::Compare(broken)) if broken >= GitFailed::MOST_BROKEN);
                let asked_up_to = last_broken.filter(|_| is_cut_short);
                self.is_new |= self.book.asked_up_to != asked_up_to;
                self.book.asked_up_to = asked_up_to;
                self.git_failed = told.err();
                Ok(())
            }
        }
    }

    fn set_changed(&mut self, number: TicketNumber, changed: &Changed) {
        let entry = self.book.tickets.get_mut(&number);
        if let Some(tie) = entry.and_then(|entry| entry.tie.as_mut()) {
            tie.changed = changed.clone();
            self.is_new |= matches!(changed, Changed::Files(_));
        }
    }

    fn id_of(&mut self, path: String) -> FileId {
        if self.ids.is_empty() {
            let known = self.book.paths.iter().cloned();
            self.ids = known.zip((0..).map(FileId)).collect();
        }
        let next = u32::try_from(self.book.paths.len()).unwrap_or(u32::MAX);
        *self.ids.entry(path).or_insert_with_key(|path| {
            self.book.paths.push(path.clone());
            FileId(next)
        })
    }
}

impl Book {
    /// The names that only a ticket that is gone, or was read again, had.
    fn drop_unnamed_paths(&mut self) {
        let mut kept: HashMap<FileId, FileId> = HashMap::new();
        let mut paths = Vec::new();
        let ties = self
            .tickets
            .values_mut()
            .filter_map(|entry| entry.tie.as_mut());
        for tie in ties {
            let Changed::Files(files) = &mut tie.changed else {
                continue;
            };
            for file in files {
                let next = u32::try_from(kept.len()).unwrap_or(u32::MAX);
                *file = *kept.entry(*file).or_insert_with_key(|old| {
                    let old = usize::try_from(old.0).ok();
                    let path = old.and_then(|old| self.paths.get_mut(old));
                    paths.push(path.map_or_default(std::mem::take));
                    FileId(next)
                });
            }
        }
        self.paths = paths;
    }
}

fn tie_of(ticket: Ticket, before: Option<Tie>) -> Tie {
    let is_same = |before: &Tie| before.base == ticket.base && before.commit == ticket.commit;
    let known = before
        .filter(is_same)
        .map(|before| before.changed)
        .filter(|changed| matches!(changed, Changed::Files(_)));
    let wider = ticket.widened.iter().map(|more| Wider {
        at: more.at,
        places: kept_as_read(&ticket, Mention::Widened(more.at), &more.may_change),
    });
    Tie {
        number: ticket.number,
        first_scope: whole_scope(&ticket),
        wider: wider.collect(),
        mends: mended(&ticket),
        from: ticket.from,
        began: ticket.began,
        landed: ticket.landed,
        closed: ticket.closed,
        start: ticket.start,
        base: ticket.base,
        commit: ticket.commit,
        changed: known.unwrap_or(Changed::NotKnown),
    }
}

fn ties_of(book: Book, not_kept: Option<io::Error>, git_failed: Option<GitFailed>) -> Ties {
    let mut tickets = Vec::with_capacity(book.tickets.len());
    let mut unread = Vec::new();
    for (number, entry) in book.tickets {
        match entry.tie {
            Some(tie) => tickets.push(tie),
            None => unread.push(number),
        }
    }
    let with_its_kind = |path: String| {
        let kind = file_kind(&path);
        (path, kind)
    };
    Ties {
        tickets,
        unread,
        not_kept,
        git_failed,
        files: book.paths.into_iter().map(with_its_kind).collect(),
    }
}
