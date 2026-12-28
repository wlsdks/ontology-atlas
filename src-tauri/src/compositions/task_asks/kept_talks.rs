//! The one line Atlas keeps of each conversation of a panel, so that it is found again after Atlas was closed. What
//! was said stays with the program: the line says where, and how the conversation began.

use std::io;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use agent_accounts::Account;
use agent_talk::{KeptSession, SessionName};
use confined_files::{
    ProbeFolder, StoredError, StoredRecord, prune_set_aside, read_stored, remove_left_temporaries,
    remove_stored, replace_stored, sha256_hex,
};
use serde::de::Error as _;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

use super::panels::{LinesFor, RunKind};
use super::program_of_talk::ProgramOfTalk;
use crate::vault::store_of;

/// A build that means something else by a field writes a larger one.
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";
const ENDING: &str = ".json";
/// Of one folder. The one that was longest at rest goes first.
pub(crate) const MOST_KEPT: usize = 500;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptTalk {
    /// That of its first opening, which names its file and its undo.
    #[serde(skip)]
    pub(crate) id: Uuid,
    format: u32,
    #[serde(default)]
    pub(crate) program: ProgramOfTalk,
    /// The account of the list it began on, for good. Without one it is the terminal's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) account: Option<Account>,
    /// The program's own name of the conversation.
    session: String,
    /// Where the program said that it keeps it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    file: Option<PathBuf>,
    /// As it began, in short and with secrets masked.
    pub(crate) words: String,
    pub(crate) panel: KeptPanel,
    /// The name of Atlas's server in it, by which its agent knows the tools.
    pub(crate) atlas_server: String,
    /// It asks before each write whatever the settings say.
    #[serde(default)]
    pub(crate) keeps_asking: bool,
    /// Whether it planned when its agent last said in which mode it is. `None` where none said.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) plans: Option<bool>,
    pub(crate) started_at: i64,
    pub(crate) last_at: i64,
    /// Fields of a later build, written back as they were found.
    #[serde(flatten)]
    later: Map<String, Value>,
}

/// Which panel it belongs to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub(crate) enum KeptPanel {
    /// Any of those that share the folder's conversations.
    OfTheFolder,
    OfAJob {
        job: String,
    },
}

impl KeptPanel {
    /// One of a job is nobody else's.
    pub(crate) fn is_for(&self, panel: &Self) -> bool {
        *self == Self::OfTheFolder || self == panel
    }
}

impl KeptTalk {
    pub(crate) fn new(id: Uuid, words: String, panel: KeptPanel, atlas_server: String) -> Self {
        let now = now_ms();
        Self {
            id,
            format: FORMAT,
            program: ProgramOfTalk::ClaudeCode,
            account: None,
            session: String::new(),
            file: None,
            words,
            panel,
            atlas_server,
            keeps_asking: false,
            plans: None,
            started_at: now,
            last_at: now,
            later: Map::new(),
        }
    }

    pub(crate) fn on(self, program: ProgramOfTalk, account: Option<Account>) -> Self {
        Self {
            program,
            account,
            ..self
        }
    }

    /// Takes over what is known of its account by now. Where that has another folder, as after it was moved and
    /// chosen again, the file of the conversation went with it.
    pub(crate) fn follows_its_account(&mut self, now: Account) {
        if let (Some(was), Some(file)) = (&self.account, &mut self.file)
            && let Ok(below) = file.strip_prefix(&was.folder)
        {
            *file = Path::new(&now.folder).join(below);
        }
        self.account = Some(now);
    }

    /// The line of what is said in the same panel and agent after this conversation was left there.
    pub(crate) fn next(&self) -> Self {
        let (panel, server) = (self.panel.clone(), self.atlas_server.clone());
        Self {
            program: self.program,
            account: self.account.clone(),
            keeps_asking: self.keeps_asking,
            plans: self.plans,
            ..Self::new(Uuid::new_v4(), String::new(), panel, server)
        }
    }

    /// `None` where nothing was said that another agent could go on with.
    pub(crate) fn session(&self) -> Option<KeptSession> {
        Some(KeptSession {
            name: SessionName::read(&self.session)?,
            file: self.file.clone(),
        })
    }

    pub(crate) fn goes_on_as(&mut self, session: &KeptSession) {
        session.name.as_str().clone_into(&mut self.session);
        self.file.clone_from(&session.file);
    }

    pub(crate) fn rests(&mut self) {
        self.last_at = now_ms();
    }
}

pub(crate) fn now_ms() -> i64 {
    epoch_ms(SystemTime::now())
}

pub(crate) fn epoch_ms(time: SystemTime) -> i64 {
    let since = time
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
}

/// What stands in a folder of lines.
#[derive(Default)]
pub(crate) struct Lines {
    pub(crate) read: Vec<KeptTalk>,
    /// Damaged, or written by a newer Atlas.
    pub(crate) unreadable: usize,
}

/// Below the app's data: with the undo of a folder, which goes when the folder leaves the list, or apart for a fix,
/// whose worktree is no opened folder.
pub(crate) fn folder_of_lines(
    app_data: &Path,
    run: &RunKind,
    folder: &Path,
    lines_for: LinesFor,
) -> Option<PathBuf> {
    let made = match run {
        RunKind::OnNoList => return None,
        RunKind::OnAFix(fix) => {
            let folder = app_data.join("fix-talks").join(sha256_hex(fix.as_bytes()));
            match lines_for {
                LinesFor::Reading => Ok(folder),
                LinesFor::Writing => std::fs::create_dir_all(&folder).map(|()| folder),
            }
        }
        RunKind::InTheFolder => {
            let (store, _) = store_of(folder.to_str()?).ok()?;
            match lines_for {
                LinesFor::Reading => Ok(store.talks_folder()),
                LinesFor::Writing => store.make_talks_folder().map_err(io::Error::other),
            }
        }
    };
    made.inspect_err(|why| log::warn!("no place for the lines of a folder's conversations: {why}"))
        .ok()
}

fn file_of(folder: &Path, id: Uuid) -> PathBuf {
    folder.join(format!("{id}{ENDING}"))
}

fn stored(folder: &Path, id: Uuid) -> io::Result<StoredRecord<KeptTalk>> {
    read_stored(&file_of(folder, id), FORMAT_FIELD, FORMAT, |bytes| {
        let mut line: KeptTalk = serde_json::from_slice(bytes)?;
        line.id = id;
        line.session()
            .is_some()
            .then_some(line)
            .ok_or_else(|| serde_json::Error::custom("no conversation that its program could find"))
    })
}

pub(crate) fn read(folder: &Path, id: Uuid) -> Option<KeptTalk> {
    match stored(folder, id) {
        Ok(StoredRecord::Own(line)) => Some(line.into_inner()),
        _ => None,
    }
}

/// The newest first.
pub(crate) fn all(folder: &Path) -> Lines {
    let now = SystemTime::now();
    prune_set_aside(folder, now);
    remove_left_temporaries(folder, now);
    let names = match ProbeFolder::open(folder).and_then(|folder| folder.list("")) {
        Ok(names) => names,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Lines::default(),
        Err(_) => {
            return Lines {
                read: Vec::new(),
                unreadable: 1,
            };
        }
    };
    let ids = names
        .iter()
        .filter_map(|entry| entry.name.strip_suffix(ENDING)?.parse::<Uuid>().ok());
    let mut lines = Lines::default();
    for id in ids {
        match stored(folder, id) {
            Ok(StoredRecord::Own(line)) => lines.read.push(line.into_inner()),
            Ok(StoredRecord::Absent) => {}
            _ => lines.unreadable += 1,
        }
    }
    lines
        .read
        .sort_by_key(|line| std::cmp::Reverse(line.last_at));
    lines
}

/// The first line of a conversation. Past [`MOST_KEPT`] of a folder the oldest go.
pub(crate) fn begin(folder: &Path, line: &KeptTalk) -> Result<(), StoredError> {
    begin_beside(MOST_KEPT, folder, line)
}

fn begin_beside(most: usize, folder: &Path, line: &KeptTalk) -> Result<(), StoredError> {
    write(folder, line, stored(folder, line.id)?)?;
    for old in all(folder).read.iter().skip(most) {
        remove_stored(&file_of(folder, old.id), stored(folder, old.id)?)?;
    }
    Ok(())
}

/// Over the line that stands. One that is gone was taken off with its folder, and does not come back.
pub(crate) fn go_on(folder: &Path, line: &KeptTalk) -> Result<(), StoredError> {
    match stored(folder, line.id)? {
        StoredRecord::Absent => Ok(()),
        standing => write(folder, line, standing),
    }
}

fn write(
    folder: &Path,
    line: &KeptTalk,
    standing: StoredRecord<KeptTalk>,
) -> Result<(), StoredError> {
    let mut kept = match standing {
        StoredRecord::Own(mut kept) => {
            let later = std::mem::take(&mut kept.later);
            *kept = line.clone();
            kept.later = later;
            kept
        }
        other => other.with(line.clone())?,
    };
    let text = serde_json::to_vec(&*kept).map_err(io::Error::from)?;
    replace_stored(&file_of(folder, line.id), &mut kept, &text).map(drop)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::test_folder::TestFolder;

    fn line(words: &str, last_at: i64) -> KeptTalk {
        let panel = KeptPanel::OfTheFolder;
        let mut line = KeptTalk::new(Uuid::new_v4(), words.into(), panel, "atlas-vault-1".into());
        line.goes_on_as(&KeptSession {
            name: SessionName::read("s1").unwrap(),
            file: Some("/c/s1.jsonl".into()),
        });
        line.last_at = last_at;
        line
    }

    #[test]
    fn a_line_is_read_as_it_was_written_and_the_newest_stands_first() {
        let folder = TestFolder::new("kept-talks");
        let (old, new) = (line("old", 1), line("new", 2));
        begin(&folder, &old).unwrap();
        begin(&folder, &new).unwrap();
        assert_eq!(all(&folder).read, [new.clone(), old.clone()]);
        let mut later = old;
        later.last_at = 3;
        go_on(&folder, &later).unwrap();
        assert_eq!(all(&folder).read, [later, new]);
        assert_eq!(all(&folder).unreadable, 0);
    }

    #[test]
    fn what_a_later_build_wrote_beside_it_stays_and_a_damaged_line_is_counted() {
        let folder = TestFolder::new("kept-talks-later");
        let one = line("one", 1);
        begin(&folder, &one).unwrap();
        let file = file_of(&folder, one.id);
        let mut text: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        text["pinned"] = true.into();
        std::fs::write(&file, text.to_string()).unwrap();
        go_on(&folder, &one).unwrap();
        let text: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        assert_eq!(text["pinned"], true);
        std::fs::write(file_of(&folder, Uuid::new_v4()), "{").unwrap();
        let lines = all(&folder);
        assert_eq!((lines.read.len(), lines.unreadable), (1, 1));
    }

    #[test]
    fn a_line_that_was_taken_off_with_its_folder_does_not_come_back() {
        let folder = TestFolder::new("kept-talks-gone");
        let one = line("one", 1);
        begin(&folder, &one).unwrap();
        std::fs::remove_file(file_of(&folder, one.id)).unwrap();
        go_on(&folder, &one).unwrap();
        assert!(all(&folder).read.is_empty());
    }

    #[test]
    fn a_newer_line_of_a_conversation_is_kept_as_it_is() {
        let folder = TestFolder::new("kept-talks-newer");
        let one = line("one", 1);
        begin(&folder, &one).unwrap();
        let file = file_of(&folder, one.id);
        let newer =
            json!({ "format": FORMAT + 1, "session": { "of": "another kind" } }).to_string();
        std::fs::write(&file, &newer).unwrap();
        for write in [begin, go_on] {
            let refused = write(&folder, &one);
            assert!(matches!(refused, Err(StoredError::WrittenByNewerAtlas)));
        }
        assert_eq!(std::fs::read_to_string(&file).unwrap(), newer);
        assert_eq!(all(&folder).unreadable, 1);
    }

    #[test]
    fn only_so_many_are_kept_and_the_longest_at_rest_goes() {
        let folder = TestFolder::new("kept-talks-many");
        for at in 0..=3 {
            begin_beside(3, &folder, &line("one", at)).unwrap();
        }
        let kept = all(&folder).read;
        let times: Vec<_> = kept.iter().map(|line| line.last_at).collect();
        assert_eq!(times, [3, 2, 1]);
    }
}
