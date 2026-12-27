//! The file a program keeps of its conversation, read as it grows, for what none of its hooks tells.

use std::fs::File;
use std::io::{Read as _, Seek as _, SeekFrom};
use std::time::{Duration, Instant};

use agent_talk::program::{FollowsRecord, NamedSession, Report, TalkProgram};
use agent_talk::{KeptSession, SaidAt};

use super::coming::{Come, LONGEST_REPORT};
use super::{End, Held, Listening};
use crate::talk::earlier::opened;

const LOOKS_EACH: Duration = Duration::from_millis(400);
/// After the last hook of a turn: its last lines may be written behind it.
const LOOKS_ON_FOR: Duration = Duration::from_secs(2);
/// Beside `LOOKS_EACH`, while no turn runs and only a command that one left may end.
const LOOKS_LATER: Duration = Duration::from_millis(1_600);
const READ_AT_ONCE: u64 = 1024 * 1024;
/// Of a file that was there before this run. It is read from the first report on, and little stands behind that.
const FIRST_LOOK: u64 = 4 * 1024 * 1024;

pub(super) struct Followed {
    session: KeptSession,
    file: Option<File>,
    reads: Box<dyn FollowsRecord>,
    /// Of a line that has not ended. `None` while one goes by that is too long, or that began before the look.
    rest: Option<Vec<u8>>,
    /// What stands there from before is of another run.
    since: SaidAt,
    looks_at: Instant,
    heard_at: Instant,
}

impl Followed {
    /// `None` of a program whose hooks tell all that it keeps.
    fn new(program: &dyn TalkProgram, session: &KeptSession, first: SaidAt) -> Option<Self> {
        let now = Instant::now();
        Some(Self {
            session: session.clone(),
            file: None,
            reads: program.follows_record()?,
            rest: Some(Vec::new()),
            since: first,
            looks_at: now,
            heard_at: now,
        })
    }

    fn is_read(&self) -> bool {
        self.file.is_some()
    }

    fn open(&mut self, program: &dyn TalkProgram) -> Option<()> {
        if self.file.is_none() {
            let mut file = opened(program, self.session.file.as_deref()?, &self.session.name)?;
            let from = file.metadata().ok()?.len().saturating_sub(FIRST_LOOK);
            if from > 0 {
                file.seek(SeekFrom::Start(from)).ok()?;
                self.rest = None;
            }
            self.file = Some(file);
        }
        Some(())
    }

    /// What was written since, or a part of it that is long enough for one look.
    fn read_on(&mut self, program: &dyn TalkProgram) -> Vec<(SaidAt, Report)> {
        let mut bytes = Vec::new();
        self.looks_at = Instant::now() + LOOKS_EACH;
        if self.open(program).is_none() {
            return Vec::new();
        }
        let file = self.file.as_mut();
        let read = file.map(|file| file.take(READ_AT_ONCE).read_to_end(&mut bytes));
        if !matches!(read, Some(Ok(_))) {
            return Vec::new();
        }
        if bytes.len() as u64 == READ_AT_ONCE {
            self.looks_at = Instant::now();
        }
        self.told_by(&bytes)
    }

    fn told_by(&mut self, bytes: &[u8]) -> Vec<(SaidAt, Report)> {
        let mut told = Vec::new();
        for piece in bytes.split_inclusive(|byte| *byte == b'\n') {
            let fits = |rest: &Vec<u8>| rest.len() + piece.len() <= LONGEST_REPORT;
            self.rest = self.rest.take().filter(fits);
            if let Some(rest) = &mut self.rest {
                rest.extend_from_slice(piece);
            }
            if piece.ends_with(b"\n") {
                let line = self.rest.replace(Vec::new());
                let report = line.and_then(|line| self.reads.told_by(&line));
                let report = report.map(|(at, report)| (end_of_its_millisecond(at), report));
                told.extend(report.filter(|(at, _)| *at >= self.since));
            }
        }
        told
    }
}

/// A line is timed no closer. One stands behind the hook that ended in the same one: no hook starts as fast.
const fn end_of_its_millisecond(at: SaidAt) -> SaidAt {
    SaidAt::epoch_micros(at.as_epoch_micros() / 1_000 * 1_000 + 999)
}

pub(super) const fn bytes(report: &Report) -> usize {
    match report {
        Report::Words { text, .. }
        | Report::CallOver {
            returned: Some(text),
            ..
        } => text.len(),
        _ => 0,
    }
}

impl Listening {
    /// Another one goes on in its place, as after `/new`.
    pub(super) fn follow(&mut self, at: SaidAt, named: Option<&NamedSession>) {
        let Some(session) = named.map(|named| &named.kept) else {
            return;
        };
        let is_followed = |followed: &Followed| followed.session == *session;
        if !self.record.as_ref().is_some_and(is_followed) {
            self.record = Followed::new(self.program, session, at);
        }
        if let Some(followed) = &mut self.record {
            followed.heard_at = Instant::now();
        }
    }

    /// Before a report is told, as what was said before it stands in the file by then.
    pub(super) fn read_the_record(&mut self, end: Option<End>) {
        let clock = Instant::now();
        let first_coming = self.first_coming();
        let is_due = |held: &Held| held.due_at(first_coming) <= clock;
        let looks = end.is_some()
            || self.held.iter().any(is_due)
            || self.looks_at_the_record().is_some_and(|at| at <= clock);
        let Some(followed) = self.record.as_mut().filter(|_| looks) else {
            return;
        };
        loop {
            let told = followed.read_on(self.program);
            self.held.extend(told.into_iter().map(|(at, report)| Held {
                at,
                since: clock,
                what: Come::Recorded(Box::new(report)),
            }));
            // Nobody comes back for the rest.
            if end.is_none() || followed.looks_at > Instant::now() {
                return;
            }
        }
    }

    pub(super) fn looks_at_the_record(&self) -> Option<Instant> {
        let followed = self.record.as_ref()?;
        let goes_on =
            self.runner.last_is_open() || followed.looks_at < followed.heard_at + LOOKS_ON_FOR;
        if goes_on {
            return Some(followed.looks_at);
        }
        let left_running = self.runner.has_left_running();
        left_running.then(|| followed.looks_at + LOOKS_LATER)
    }

    /// The program ends. Its file says of a turn that it ended, so one of which it does not was cut off.
    pub(super) fn leaves(&mut self, at: SaidAt) {
        if self.record.as_ref().is_some_and(Followed::is_read) {
            self.runner.cut_off(at);
        }
    }
}
