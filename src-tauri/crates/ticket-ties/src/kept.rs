//! The file one repository's tickets are kept in. It holds the repository's folder and, of each ticket, its
//! number, places, commits, times, the left lines it came from and the names of files: no other word of the
//! ticket, and no text of any file.

use std::collections::BTreeMap;

use atlas_contract::Moment;
use serde::de::Error as _;
use serde::{Deserialize, Serialize};
use work_tickets::{Landed, LeftLine, TicketNumber};

use crate::place::{kept_places, places};
use crate::read::{Changed, FileId, Tie, Wider};
use crate::shelf::Shelved;

/// When a ticket's file was written, and how long it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Stamp {
    pub modified_ms: i64,
    pub size: u64,
}

/// Windows gives every write within about 16 ms the same time.
const SAME_TICK_MS: i64 = 50;
/// How far ahead of this computer another one's clock may be.
const CLOCK_AHEAD_MS: i64 = 60_000;

impl Stamp {
    /// The stamp no file has, so that the next look reads the file again.
    const OF_NO_FILE: Stamp = Stamp {
        modified_ms: i64::MIN,
        size: 0,
    };

    /// What to keep of a file looked at `looked_at_ms`: one written just before can be written again and look the same.
    pub fn to_keep(self, looked_at_ms: i64) -> Self {
        let just_now =
            looked_at_ms.saturating_sub(SAME_TICK_MS)..=looked_at_ms.saturating_add(CLOCK_AHEAD_MS);
        if just_now.contains(&self.modified_ms) {
            return Self::OF_NO_FILE;
        }
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Entry {
    pub stamp: Stamp,
    /// `None` of a file that is no ticket this build reads.
    pub tie: Option<Tie>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Book {
    pub paths: Vec<String>,
    pub tickets: BTreeMap<TicketNumber, Entry>,
    /// The ticket Git was asked of last, where it could not compare too many to be asked of all.
    pub asked_up_to: Option<TicketNumber>,
}

impl Shelved for Book {
    const BUILD: &str = "5";
    const FORMAT: u32 = 5;
    /// Some twenty-five times what 30,000 tickets take.
    const MOST_BYTES: u64 = 512 * 1024 * 1024;

    fn read(bytes: &[u8], repository: &str) -> serde_json::Result<Self> {
        book_in(bytes, repository)
    }

    fn text(&self, repository: &str) -> serde_json::Result<Vec<u8>> {
        serde_json::to_vec(&File {
            format: Self::FORMAT,
            repository: repository.to_string(),
            paths: self.paths.clone(),
            tickets: self.tickets.iter().map(row_of).collect(),
            asked_up_to: self.asked_up_to.map(TicketNumber::get),
        })
    }
}

#[derive(Serialize, Deserialize)]
struct File {
    format: u32,
    /// Two repositories never share a file; this says so of the one that is read.
    repository: String,
    paths: Vec<String>,
    tickets: Vec<Row>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    asked_up_to: Option<u32>,
}

#[derive(Serialize, Deserialize)]
struct Row {
    n: u32,
    at: i64,
    size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tie: Option<TieRow>,
}

#[derive(Serialize, Deserialize)]
struct TieRow {
    may: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    wider: Vec<(i64, Vec<String>)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    from: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mends: Option<Vec<String>>,
    began: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    start: Option<String>,
    landed: Option<(String, Option<i64>)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    closed: Option<i64>,
    base: Option<String>,
    commit: Option<String>,
    files: FilesRow,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum FilesRow {
    NotKnown,
    Are(Vec<u32>),
}

fn row_of((number, entry): (&TicketNumber, &Entry)) -> Row {
    let wider = |more: &Wider| (more.at.epoch_ms(), kept_places(&more.places));
    let landed = |landed: &Landed| (landed.commit.clone(), landed.at.map(Moment::epoch_ms));
    let tie = |tie: &Tie| TieRow {
        may: kept_places(&tie.first_scope),
        wider: tie.wider.iter().map(wider).collect(),
        from: tie.from.iter().map(ToString::to_string).collect(),
        mends: tie.mends.as_ref().map(|ends| kept_places(ends)),
        began: tie.began.map(Moment::epoch_ms),
        landed: tie.landed.as_ref().map(landed),
        closed: tie.closed.map(Moment::epoch_ms),
        start: tie.start.clone(),
        base: tie.base.clone(),
        commit: tie.commit.clone(),
        files: match &tie.changed {
            // A fetch may bring a commit, so Git is asked again.
            Changed::NotKnown | Changed::NotInGit => FilesRow::NotKnown,
            Changed::Files(files) => FilesRow::Are(files.iter().map(|file| file.0).collect()),
        },
    };
    Row {
        n: number.get(),
        at: entry.stamp.modified_ms,
        size: entry.stamp.size,
        tie: entry.tie.as_ref().map(tie),
    }
}

fn book_in(bytes: &[u8], repository: &str) -> serde_json::Result<Book> {
    let file: File = serde_json::from_slice(bytes)?;
    if file.repository != repository {
        return Err(serde_json::Error::custom("of another repository"));
    }
    let known = file.paths.len();
    let tickets: Option<BTreeMap<_, _>> = file
        .tickets
        .into_iter()
        .map(|row| entry_of(row, known))
        .collect();
    Ok(Book {
        paths: file.paths,
        asked_up_to: file.asked_up_to.and_then(TicketNumber::new),
        tickets: tickets.ok_or_else(|| serde_json::Error::custom("a value no ticket has"))?,
    })
}

fn entry_of(row: Row, known: usize) -> Option<(TicketNumber, Entry)> {
    let number = TicketNumber::new(row.n)?;
    let tie = match row.tie {
        Some(tie) => Some(tie_of(number, tie, known)?),
        None => None,
    };
    let stamp = Stamp {
        modified_ms: row.at,
        size: row.size,
    };
    Some((number, Entry { stamp, tie }))
}

fn tie_of(number: TicketNumber, row: TieRow, known: usize) -> Option<Tie> {
    let is_known = |id: &u32| usize::try_from(*id).is_ok_and(|id| id < known);
    let changed = match row.files {
        FilesRow::NotKnown => Changed::NotKnown,
        FilesRow::Are(ids) if ids.iter().all(is_known) => {
            Changed::Files(ids.into_iter().map(FileId).collect())
        }
        FilesRow::Are(_) => return None,
    };
    let wider = |(at, kept): (i64, Vec<String>)| {
        Some(Wider {
            at: Moment::at_epoch_ms(at)?,
            places: places(&kept)?,
        })
    };
    let mends = match row.mends {
        Some(ends) => Some(places(&ends)?.try_into().ok()?),
        None => None,
    };
    let landed = |(commit, at): (String, Option<i64>)| Landed {
        commit,
        at: at.and_then(Moment::at_epoch_ms),
    };
    Some(Tie {
        number,
        first_scope: places(&row.may)?,
        wider: row.wider.into_iter().map(wider).collect::<Option<_>>()?,
        from: row
            .from
            .iter()
            .map(|line| LeftLine::parse(line))
            .collect::<Option<_>>()?,
        mends,
        began: row.began.and_then(Moment::at_epoch_ms),
        landed: row.landed.map(landed),
        closed: row.closed.and_then(Moment::at_epoch_ms),
        start: row.start,
        base: row.base,
        commit: row.commit,
        changed,
    })
}
