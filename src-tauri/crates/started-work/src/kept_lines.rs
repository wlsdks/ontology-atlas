//! The one line Atlas keeps of each started work, to go on with it after a restart: a small file named by
//! the work's first conversation. A file each, so a crash, a damaged file or another Atlas costs no
//! other work its line. What it may hold is the thirteenth exception's "Kept" row.

use std::io;
use std::path::PathBuf;
use std::time::SystemTime;

use agent_accounts::Account;
use agent_talk::{KeptSession, SessionName};
use confined_files::{
    ProbeFolder, StoredError, StoredRecord, prune_set_aside, read_stored, remove_copies_of,
    remove_left_temporaries, remove_stored, replace_stored,
};
use rule_versions::VersionNumber;
use serde::de::Error as _;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

use crate::answers::{LostLine, WhyLost};
use crate::branch_name::short_line;
use crate::checks_seen::KeptChecks;
use crate::project::is_something_at;
use crate::tidied::Tidied;
use crate::what_came::{AsKept, KeptEnd, KeptTurn};

/// What a save does where no line stands: the first writes one, and any later one leaves it gone, since
/// somebody took the work off the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WithoutALine {
    Write,
    Leave,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Saved {
    Written,
    NoLine,
}

/// A conversation as the agent that began it told of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NamedByAgent {
    pub(crate) id: Uuid,
    /// Where the agent said that it keeps it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) file: Option<PathBuf>,
}

impl NamedByAgent {
    pub(crate) fn of(session: &KeptSession) -> Option<Self> {
        Some(Self {
            id: session.name.as_str().parse().ok()?,
            file: session.file.clone(),
        })
    }

    /// A report may name a conversation without its file, which an earlier one told.
    pub(crate) fn tells_more_than(&self, known: Option<&Self>) -> bool {
        known.is_none_or(|known| {
            known.id != self.id || (self.file.is_some() && known.file != self.file)
        })
    }

    pub(crate) fn session(&self) -> Option<KeptSession> {
        Some(KeptSession {
            name: SessionName::read(&self.id.to_string())?,
            file: self.file.clone(),
        })
    }
}

/// A build that means something else by a field writes a larger one than the last of these.
const FORMAT: u32 = 1;
/// Of a line whose folder was cleared away: a build before it would forget the line, since folder and Git's
/// record are gone, and with it what is held. It leaves a larger format alone.
const CLEARED_AWAY: u32 = 2;
/// Of a line whose tool is not [`CLAUDE_CODE`]: a build before it would call the line damaged and offer to remove it.
const OF_ANOTHER_TOOL: u32 = 3;
const FORMAT_FIELD: &str = "format";
const CLAUDE_CODE: &str = "claude";
const ENDING: &str = ".json";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is one field of a file, absent where it is not known"
)]
pub(crate) struct KeptLine {
    /// The work's first conversation, which names its file.
    #[serde(skip)]
    pub(crate) first: Uuid,
    /// The id the task went by, so that what is kept for it finds it again. A build before this field wrote none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) id: Option<Uuid>,
    format: u32,
    pub(crate) repository: PathBuf,
    pub(crate) worktree: PathBuf,
    pub(crate) branch: String,
    /// What the work was in, as `branch_name::kept_words` makes it.
    pub(crate) work: String,
    /// The name the person typed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) name: Option<String>,
    /// The word that starts its agent.
    pub(crate) tool: String,
    /// The account of the tool it runs on for good. Without one it is the terminal's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) account: Option<Account>,
    /// The model it is started with each time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) model: Option<String>,
    /// The version of the rules it reads. Without one it reads its folder's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) rules: Option<KeptRules>,
    /// The first one, and the spare where there is one. None until an agent is opened: a start that
    /// Atlas died in left it so. With one an agent was opened, which does not say that its conversation
    /// began: the person may have left the question whether to trust the folder.
    pub(crate) conversations: Vec<Uuid>,
    /// What its agent named its conversation, where it names them itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) named: Option<NamedByAgent>,
    pub(crate) started_at: i64,
    /// Claude Code's own file of a conversation was seen. Absent it is not known, as in a line of a build
    /// without this field: it does not say that none began, and nothing is refused for it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) has_begun: bool,
    /// The first message asked for a report at the end.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) report_asked: bool,
    /// The person asked for a terminal alone, and no agent was opened since.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) without_agent: bool,
    /// An agent of the task was open. One that left, or that the person ended, while Atlas ran takes it away, so
    /// in the line of an Atlas that ended it says whose agent ended with that.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) agent_open: bool,
    /// Atlas made the branch for it. Absent it is the person's own, or a line of a build without this field.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) made_branch: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) last_turn: Option<AsKept<KeptTurn>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) what_came: Option<AsKept<KeptEnd>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) checks_seen: Option<AsKept<KeptChecks>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) tidied: Option<Tidied>,
    /// The name of what this run gave back, which no older line brings back.
    #[serde(skip)]
    pub(crate) let_go: Option<String>,
    /// Fields of a later build, written back as they were found.
    #[serde(flatten)]
    later: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct KeptRules {
    /// What all worktrees of its repository share, which the versions are kept by.
    pub(crate) project: PathBuf,
    pub(crate) version: VersionNumber,
}

impl KeptLine {
    pub(crate) fn new(
        first: Uuid,
        tool: &str,
        repository: PathBuf,
        worktree: PathBuf,
        branch: String,
    ) -> Self {
        Self {
            first,
            id: None,
            format: FORMAT,
            repository,
            worktree,
            branch,
            work: String::new(),
            name: None,
            tool: tool.into(),
            account: None,
            model: None,
            rules: None,
            conversations: Vec::new(),
            named: None,
            started_at: 0,
            has_begun: false,
            report_asked: false,
            without_agent: false,
            agent_open: false,
            made_branch: false,
            last_turn: None,
            what_came: None,
            checks_seen: None,
            tidied: None,
            let_go: None,
            later: Map::new(),
        }
    }

    /// The number of the newest turn the line tells of, in a form of a later build as well.
    pub(crate) fn turns(&self) -> u64 {
        let turn = self.last_turn.as_ref().and_then(AsKept::turn);
        let end = self.what_came.as_ref().and_then(AsKept::turn);
        turn.max(end).unwrap_or(0)
    }

    /// `self` over what stands in the file: a later build's fields and a conversation another Atlas
    /// began, or saw begin, stay, and so does an end it heard later, and a folder it cleared away.
    pub(crate) fn over(mut self, standing: Self) -> Self {
        self.later = standing.later;
        self.has_begun |= standing.has_begun;
        self.named = self.named.or_else(|| standing.named.clone());
        self.report_asked |= standing.report_asked;
        self.last_turn = AsKept::newer(self.last_turn, standing.last_turn);
        self.what_came = AsKept::newer(self.what_came, standing.what_came);
        self.checks_seen = AsKept::newer(self.checks_seen, standing.checks_seen);
        let let_go = self.let_go.take();
        self.tidied = self.tidied.or_else(|| {
            standing
                .tidied
                .filter(|one| let_go.as_ref() != Some(&one.name))
        });
        for conversation in standing.conversations {
            if !self.conversations.contains(&conversation) {
                self.conversations.push(conversation);
            }
        }
        self.of_its_format()
    }
}

impl KeptLine {
    fn of_its_format(mut self) -> Self {
        self.format = if self.tool != CLAUDE_CODE {
            OF_ANOTHER_TOOL
        } else if self.tidied.is_some() {
            CLEARED_AWAY
        } else {
            FORMAT
        };
        self
    }
}

pub(crate) struct KeptLines {
    folder: PathBuf,
    /// The tools whose works this build can go on with.
    tools: Vec<&'static str>,
}

impl KeptLines {
    pub(crate) fn in_folder(folder: PathBuf, tools: Vec<&'static str>) -> Self {
        Self { folder, tools }
    }

    fn file(&self, first: Uuid) -> PathBuf {
        self.folder.join(format!("{first}{ENDING}"))
    }

    /// A line of a tool this build does not know is left alone, as one of a newer Atlas.
    fn read(&self, first: Uuid) -> io::Result<StoredRecord<KeptLine>> {
        let read = read_stored(&self.file(first), FORMAT_FIELD, OF_ANOTHER_TOOL, |bytes| {
            let mut line: KeptLine = serde_json::from_slice(bytes)?;
            line.work = short_line(&line.work);
            line.name = line.name.as_deref().map(short_line);
            line.first = first;
            let is_whole = (line.tool == CLAUDE_CODE || line.format == OF_ANOTHER_TOOL)
                && line.conversations.first().is_none_or(|one| *one == first)
                && line.repository.is_absolute()
                && line.worktree.is_absolute();
            is_whole
                .then_some(line)
                .ok_or_else(|| serde_json::Error::custom("no line of this work"))
        })?;
        Ok(match read {
            StoredRecord::Own(line) if !self.tools.contains(&line.tool.as_str()) => {
                StoredRecord::Newer
            }
            read => read,
        })
    }

    /// Every line there is, and each that cannot be read.
    pub(crate) fn all(&self) -> (Vec<KeptLine>, Vec<LostLine>) {
        let now = SystemTime::now();
        prune_set_aside(&self.folder, now);
        remove_left_temporaries(&self.folder, now);
        let names = match ProbeFolder::open(&self.folder).and_then(|folder| folder.list("")) {
            Ok(entries) => entries,
            Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
            Err(_) => {
                let every = LostLine {
                    id: None,
                    why: WhyLost::Unreadable,
                };
                return (Vec::new(), vec![every]);
            }
        };
        let ids = names
            .iter()
            .filter_map(|entry| entry.name.strip_suffix(ENDING)?.parse::<Uuid>().ok());
        let (mut lines, mut lost) = (Vec::new(), Vec::new());
        for id in ids {
            let why = match self.read(id) {
                Ok(StoredRecord::Own(line)) => {
                    lines.push(line.into_inner());
                    continue;
                }
                Ok(StoredRecord::Absent) => continue,
                Ok(StoredRecord::Newer) => WhyLost::WrittenByNewerAtlas,
                Ok(StoredRecord::Damaged(_)) => WhyLost::Damaged,
                Err(_) => WhyLost::Unreadable,
            };
            lost.push(LostLine { id: Some(id), why });
        }
        lines.sort_by_key(|line| line.started_at);
        (lines, lost)
    }

    /// The line as it stands. `None` only where nothing does.
    pub(crate) fn standing(&self, first: Uuid) -> Result<Option<KeptLine>, StoredError> {
        match self.read(first)? {
            StoredRecord::Own(line) => Ok(Some(line.into_inner())),
            StoredRecord::Absent => Ok(None),
            StoredRecord::Newer => Err(StoredError::WrittenByNewerAtlas),
            StoredRecord::Damaged(_) => Err(StoredError::Changed),
        }
    }

    /// Writes the line whole or leaves what stands there.
    pub(crate) fn save(
        &self,
        line: &KeptLine,
        without_a_line: WithoutALine,
    ) -> Result<Saved, StoredError> {
        const TRIES: usize = 3;
        let first = line.first;
        let mut saved = Err(StoredError::Changed);
        for _ in 0..TRIES {
            let mut kept = match self.read(first)? {
                StoredRecord::Absent if without_a_line == WithoutALine::Leave => {
                    return Ok(Saved::NoLine);
                }
                StoredRecord::Own(mut kept) => {
                    *kept = line.clone().over(kept.clone());
                    kept
                }
                other => other.with(line.clone().of_its_format())?,
            };
            let text = serde_json::to_vec(&*kept).map_err(io::Error::from)?;
            saved = replace_stored(&self.file(first), &mut kept, &text).map(|_| Saved::Written);
            if !matches!(saved, Err(StoredError::Changed)) {
                break;
            }
        }
        saved
    }

    pub(crate) fn has(&self, first: Uuid) -> bool {
        is_something_at(&self.file(first))
    }

    /// Removes the line and answers with what stood in it.
    pub(crate) fn take_out(&self, first: Uuid) -> Result<Option<KeptLine>, StoredError> {
        let standing = match self.read(first)? {
            StoredRecord::Own(line) => Some(line.into_inner()),
            _ => None,
        };
        self.remove(first)?;
        Ok(standing)
    }

    /// With what was set aside of the line and what a write cut short left of it.
    pub(crate) fn remove(&self, first: Uuid) -> Result<(), StoredError> {
        remove_stored(&self.file(first), self.read(first)?)?;
        remove_copies_of(&self.file(first));
        Ok(())
    }
}
