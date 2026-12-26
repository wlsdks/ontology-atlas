//! A report on its way: what a hook writes over its connection, until all of it is here.

use std::io::{self, Read as _};
use std::os::unix::net::UnixStream;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::program::{Report, TalkProgram, ToolCall};
use agent_talk::{SaidAt, WhyMissed};

use super::Told;

/// A hook has its report as it connects, so one that is silent has none.
const SILENT_FOR: Duration = Duration::from_secs(1);
const REPORTED_BY: Duration = Duration::from_secs(5);
/// A file that is written whole stands in its report.
pub(super) const LONGEST_REPORT: usize = 8 * 1024 * 1024;
/// Of every terminal together, until they are told. One more is let go, and shows as a gap or, where its
/// hook waits, as a call that nobody saw.
pub(super) const REPORTS_BYTES: usize = 32 * 1024 * 1024;
/// Of a report that is too long, what may name the call it is of.
const HEAD_OF_A_LONG_ONE: usize = 64 * 1024;
const TAIL_OF_A_LONG_ONE: usize = 4 * 1024;
/// What a report takes beside its text.
pub(super) const HELD_FOR_ONE: usize = 256;

/// A report that is on its way.
pub(super) struct Coming {
    program: &'static dyn TalkProgram,
    pub(super) connection: UnixStream,
    since: Instant,
    /// When a byte of it last came.
    spoke: Instant,
    pub(super) head: Option<Head>,
    /// What came after the head.
    written: Vec<u8>,
    /// How one began whose hook waits for an answer, though it is too long to be held.
    too_long: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Head {
    pub(super) way: Way,
    pub(super) at: SaidAt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Way {
    Says,
    Asks,
    /// Of a call that waits until it is judged.
    Judges,
}

/// As it was written, and read only as it is told: what is read can take many times the room.
pub(super) enum Come {
    Report(Vec<u8>),
    /// With the connection its answer goes to.
    Ask(Vec<u8>, UnixStream),
    /// A question that did not come whole, or in a form that can be read.
    AskNotSeen,
    /// Of a call that was to be judged, and whose report cannot be read.
    NotSeen(Option<Box<ToolCall>>),
    Told(Told),
    /// Not of a hook: it stands in the program's own file.
    Recorded(Box<Report>),
    Missed(WhyMissed),
}

/// What the thread reads with, and how much of all reports is held as it does.
pub(super) struct Reading {
    pub(super) room: Vec<u8>,
    pub(super) held: usize,
}

pub(super) enum Progress {
    More,
    Whole(Come),
}

impl Coming {
    pub(super) fn new(
        program: &'static dyn TalkProgram,
        connection: UnixStream,
    ) -> io::Result<Self> {
        connection.set_nonblocking(true)?;
        let since = Instant::now();
        Ok(Self {
            program,
            connection,
            since,
            spoke: since,
            head: None,
            written: Vec::new(),
            too_long: None,
        })
    }

    pub(super) fn read_on(&mut self, reading: &mut Reading) -> Progress {
        loop {
            match (&self.connection).read(&mut reading.room) {
                Ok(0) => return Progress::Whole(Come::Missed(WhyMissed::Lost)),
                Ok(many) => {
                    self.spoke = Instant::now();
                    reading.held += many;
                    self.written.extend(reading.room.iter().take(many));
                }
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => return Progress::More,
                Err(_) => return Progress::Whole(Come::Missed(WhyMissed::Lost)),
            }
            if self.head.is_none()
                && let Some(end) = self.written.iter().position(|byte| *byte == b'\n')
            {
                let head: Vec<u8> = self.written.drain(..=end).collect();
                self.head = Head::read(&head);
            }
            // Before its end is looked for, or one read would make a report short that two make too long.
            let is_too_long = self.written.len() > LONGEST_REPORT || reading.held > REPORTS_BYTES;
            if is_too_long || self.too_long.is_some() {
                let before = self.written.len();
                if !self.waits_for_an_answer() {
                    reading.held -= before.min(reading.held);
                    return Progress::Whole(Come::Missed(WhyMissed::Lost));
                }
                self.keep_the_ends();
                reading.held -= (before - self.written.len()).min(reading.held);
            }
            if self.written.last() == Some(&0) {
                self.written.pop();
                return Progress::Whole(self.come());
            }
        }
    }

    fn waits_for_an_answer(&self) -> bool {
        self.head.is_some_and(|head| head.way == Way::Judges)
    }

    /// Its hook reads the answer only once it wrote all.
    fn keep_the_ends(&mut self) {
        if self.too_long.is_none() {
            let head = self.written.iter().take(HEAD_OF_A_LONG_ONE);
            self.too_long = Some(head.copied().collect());
        }
        let over = self.written.len().saturating_sub(TAIL_OF_A_LONG_ONE);
        self.written.drain(..over);
        self.written.shrink_to(TAIL_OF_A_LONG_ONE);
    }

    fn come(&mut self) -> Come {
        let written = std::mem::take(&mut self.written);
        if let Some(head) = self.too_long.take() {
            return Come::NotSeen(self.program.call_cut_off(&head, &written).map(Box::new));
        }
        let is_asked = self.head.is_some_and(|head| head.way == Way::Asks);
        match self.connection.try_clone() {
            Ok(connection) if is_asked => Come::Ask(written, connection),
            _ => Come::Report(written),
        }
    }

    pub(super) fn is_over(&self, now: Instant) -> bool {
        self.over_at() <= now
    }

    pub(super) fn over_at(&self) -> Instant {
        (self.spoke + SILENT_FOR).min(self.since + REPORTED_BY)
    }

    pub(super) fn bytes(&self) -> usize {
        HELD_FOR_ONE + self.written.len() + self.too_long.as_ref().map_or(0, Vec::len)
    }

    pub(super) fn at(&self) -> SaidAt {
        self.head
            .map_or_else(|| SaidAt::from(SystemTime::now()), |head| head.at)
    }
}

impl Head {
    fn read(line: &[u8]) -> Option<Self> {
        let line = str::from_utf8(line).ok()?.trim_end();
        let (way, at) = line.split_once(' ')?;
        let way = match way {
            "says" => Way::Says,
            "asks" => Way::Asks,
            "judges" => Way::Judges,
            _ => return None,
        };
        let at = read_time(at)?;
        Some(Self { way, at })
    }
}

/// Seconds since 1970 with a fraction, behind a point or, in some languages, a comma.
pub(super) fn read_time(text: &str) -> Option<SaidAt> {
    let (seconds, fraction) = text.split_once(['.', ','])?;
    let seconds: u64 = seconds.parse().ok()?;
    let micros: u64 = format!("{fraction:0<6}").get(..6)?.parse().ok()?;
    let all = seconds.checked_mul(1_000_000)?.checked_add(micros)?;
    Some(SaidAt::epoch_micros(all))
}
