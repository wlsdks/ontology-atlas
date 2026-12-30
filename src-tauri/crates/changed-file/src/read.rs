use std::ffi::OsString;
use std::path::Path;
use std::time::{Duration, Instant};

use atlas_contract::Moment;
use confined_files::FileStamp;
use task_changes::{
    Asked, Changes, FileChange, Filters, Git, How, Kept, Limits, Lines, NotCounted, NotRead,
    Worktree,
};

use crate::answer::{Change, FileRead, FileText, Shows, Withheld};
use crate::patch::Patch;
use crate::rows::{changes, shown};
use crate::sides::{NoRows, Side};

/// Looks at a file that is being written.
const LOOKS: usize = 3;

pub struct Request<'a> {
    /// What Git starts from.
    pub environment: &'a [(OsString, OsString)],
    /// The Git folder that all worktrees of the repository share.
    pub shared: &'a Path,
    /// The full names the main branch has.
    pub main_line: &'a [String],
    /// Where the task stands, found by the caller and never by the page.
    pub worktree: &'a Worktree,
    /// As the list of changed files gave it.
    pub path: &'a str,
    pub secret: SecretRules<'a>,
    /// Whether a name is that of a picture.
    pub is_picture: &'a dyn Fn(&str) -> bool,
    pub lines_by: LinesBy,
    pub time: Duration,
}

/// How Git tells which lines changed.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum LinesBy {
    /// As `git diff` does, and so the counts of the list.
    Diff,
    /// As `git merge` does, so that two changes meet where a merge would stop.
    Merge,
}

#[derive(Clone, Copy)]
pub struct SecretRules<'a> {
    /// The rule of the list of changed files.
    pub of_the_list: &'a (dyn Fn(&str) -> bool + Sync),
    /// What a name says. Asked before anything is read.
    pub of_name: &'a (dyn Fn(&str) -> Option<Withheld> + Sync),
    /// What Git says of where the text came from. Asked of the text that was read.
    pub of_origin: &'a (dyn Fn(&Changed<'_>) -> Option<Withheld> + Sync),
}

/// One changed file with the text it has now.
pub struct Changed<'a> {
    pub folder: &'a Path,
    pub since: &'a str,
    /// The name it has, then the one it had.
    pub names: &'a [&'a str],
    /// `None` for one that is gone.
    pub text: Option<&'a [u8]>,
    /// What keeps every filter of a setting from starting, before the verb of a run of Git.
    pub filters_off: &'a [String],
}

impl SecretRules<'_> {
    fn of_any_name(&self, name: &str) -> Option<Withheld> {
        let is_secret = || (self.of_the_list)(name).then_some(Withheld::SecretName);
        // Bytes that are no text are read as this sign, so two files can have the one name.
        let is_unclear = || {
            let holds = name.contains(char::REPLACEMENT_CHARACTER);
            holds.then_some(Withheld::UnclearName)
        };
        (self.of_name)(name).or_else(is_secret).or_else(is_unclear)
    }
}

pub fn read(request: &Request<'_>) -> FileRead {
    let until = Instant::now() + request.time;
    let mut why = NoRows::Moved;
    for _ in 0..LOOKS {
        let list = match list(request, until) {
            Ok(list) => list,
            Err(why) => return FileRead::NotRead { why },
        };
        let mut files = list.files.iter();
        let Some(file) = files.find(|file| file.path == request.path) else {
            return FileRead::NoLongerChanged;
        };
        let look = Look {
            request,
            git: Git::new(request.environment.to_vec(), limits(until)),
            since: &list.since,
            file,
        };
        why = match look.shows() {
            Ok((shows, changed_at)) => return look.answer(shows, changed_at),
            Err(NoRows::Shown(shows)) => return look.answer(shows, file.changed_at),
            Err(why) => why,
        };
        if matches!(why, NoRows::Late) {
            break;
        }
    }
    why.not_read()
        .map_or(FileRead::KeepsChanging, |why| FileRead::NotRead { why })
}

/// Whether the file `path` was the same text where the two reads count from, so that their old line
/// numbers name the same lines. `false` too where Git does not say.
pub fn had_one_text(request: &Request<'_>, one: &FileText, other: &FileText) -> bool {
    let before = |file: &FileText| match &file.how {
        How::New => None,
        How::Renamed { before } => Some(format!("{}:{before}", file.since)),
        How::Edited | How::Deleted => Some(format!("{}:{}", file.since, request.path)),
    };
    match (before(one), before(other)) {
        (None, None) => true,
        (Some(one), Some(other)) if one == other => true,
        (Some(one), Some(other)) => {
            let git = Git::new(
                request.environment.to_vec(),
                limits(Instant::now() + request.time),
            );
            let folder = &request.worktree.folder;
            let printed = git.printed(folder, &["rev-parse", &one, &other], None);
            printed.is_ok_and(|blobs| {
                let mut blobs = blobs.split(|byte| *byte == b'\n');
                blobs.next() == blobs.next()
            })
        }
        _ => false,
    }
}

fn limits(until: Instant) -> Limits {
    Limits {
        whole_question: until.saturating_duration_since(Instant::now()),
        ..Limits::default()
    }
}

/// The list of the one task, with nothing kept from an earlier question.
fn list(request: &Request<'_>, until: Instant) -> Result<std::sync::Arc<Changes>, NotRead> {
    let asked = [Asked {
        task: String::new(),
        worktree: Ok(request.worktree.clone()),
    }];
    let question = task_changes::Request {
        environment: request.environment.to_vec(),
        shared: request.shared,
        main_line: request.main_line,
        tasks: &asked,
        holds_secret: request.secret.of_the_list,
        limits: limits(until),
    };
    let outcome = task_changes::read(&question, &mut Kept::default());
    let task = outcome.tasks.into_iter().next();
    task.map_or(Err(NotRead::Unreadable), |(_, changes)| changes)
}

struct Look<'a> {
    request: &'a Request<'a>,
    git: Git,
    since: &'a str,
    file: &'a FileChange,
}

impl Look<'_> {
    fn answer(&self, shows: Shows, changed_at: Option<i64>) -> FileRead {
        FileRead::Read {
            file: FileText {
                since: self.since.to_string(),
                how: self.file.how.clone(),
                changed_at: changed_at.and_then(Moment::at_epoch_ms),
                shows,
            },
        }
    }

    /// What is shown, and when the file it is shown from was written.
    fn shows(&self) -> Result<(Shows, Option<i64>), NoRows> {
        let folder = self.request.worktree.folder.as_path();
        let secret = &self.request.secret;
        let names: Vec<&str> = self.file.names().collect();
        if let Some(why) = names.iter().find_map(|name| secret.of_any_name(name)) {
            return Err(why.into());
        }
        if self.is_not_counted(NotCounted::Filter) {
            return Err(Withheld::Filter.into());
        }
        if self.is_converted()? {
            return Err(Withheld::Converted.into());
        }
        let name_before = names.last().copied().unwrap_or(&self.file.path);
        let before = match self.file.how {
            How::New => None,
            _ => Some(Side::before(&self.git, folder, self.since, name_before)?),
        };
        let name_withheld = |name: &str| secret.of_any_name(name).is_some();
        let now = match self.file.how {
            How::Deleted => None,
            _ => Some(Side::now(folder, &self.file.path, &name_withheld)?),
        };
        let filters = Filters::named_in(&self.git, folder)?;
        let shows = self.compared(name_before, before.as_ref(), now.as_ref(), &filters)?;
        let changed = Changed {
            folder,
            since: self.since,
            names: &names,
            text: now.as_ref().map(|(text, _)| text.bytes()),
            filters_off: &filters.off(),
        };
        if let Some(why) = (secret.of_origin)(&changed) {
            return Err(why.into());
        }
        if self.git.is_out_of_time() {
            return Err(NoRows::Late);
        }
        // What was judged is what was read: the file did not change on the way.
        let stamp = now.map(|(_, stamp)| stamp);
        if let Some(stamp) = &stamp
            && FileStamp::of_name(&folder.join(&self.file.path))
                .ok()
                .as_ref()
                != Some(stamp)
        {
            return Err(NoRows::Moved);
        }
        Ok((shows, stamp.map(FileStamp::modified_whole_milliseconds)))
    }

    fn compared(
        &self,
        name_before: &str,
        before: Option<&Side>,
        now: Option<&(Side, FileStamp)>,
        filters: &Filters,
    ) -> Result<Shows, NoRows> {
        let nothing = Side::default();
        let is_binary = |side: &Side| self.file.lines == Lines::Binary || side.is_binary();
        let all = |side: &Side, change: Change| {
            (!is_binary(side)).then(|| side.lines().map(|_| change).collect::<Vec<_>>())
        };
        let after = now.map(|(text, _)| text);
        let (told, before, after) = match (before, after) {
            (Some(before), Some(after)) => {
                let told = match self.patch(name_before, filters)? {
                    Patch::Binary => None,
                    Patch::Runs(runs) => {
                        Some(changes(before, after, &runs).map_err(|_| NoRows::Moved)?)
                    }
                };
                (told, before, after)
            }
            (Some(before), None) => (all(before, Change::Removed), before, &nothing),
            (None, Some(after)) => (all(after, Change::Added), &nothing, after),
            (None, None) => return Err(NoRows::Moved),
        };
        let Some(told) = told else {
            return Ok(if (self.request.is_picture)(&self.file.path) {
                Shows::Image
            } else {
                Shows::Binary
            });
        };
        let shown = shown(before, after, &told).map_err(|_| NoRows::Moved)?;
        if told.iter().any(|change| *change != Change::Same) {
            return Ok(shown);
        }
        match self.file.how {
            How::Renamed { .. } => Ok(Shows::OnlyName),
            How::New | How::Deleted => Ok(Shows::Empty),
            How::Edited if self.is_counted_alike() => Ok(Shows::OnlyMode),
            // It has its old text back since it was listed.
            How::Edited => Err(NoRows::Moved),
        }
    }

    /// Git lists a file whose text is the same only for its mode.
    fn is_counted_alike(&self) -> bool {
        match self.file.lines {
            Lines::Counted { added, removed } => added.get() == 0 && removed.get() == 0,
            Lines::Binary => true,
            Lines::NotCounted { .. } => false,
        }
    }

    fn patch(&self, name_before: &str, filters: &Filters) -> Result<Patch, NoRows> {
        let before = format!("{}:{name_before}", self.since);
        let folder = &self.request.worktree.folder;
        let mut asked = vec!["diff", "-p", "--no-color"];
        let algorithm = match self.request.lines_by {
            LinesBy::Diff => None,
            LinesBy::Merge => Some(self.algorithm_of_a_merge()?),
        };
        asked.extend(algorithm.as_deref());
        asked.extend([&before, "--", &self.file.path]);
        let printed = self.git.printed(folder, &filters.kept_off(&asked), None)?;
        Patch::parsed(&printed).ok_or(NoRows::Refused)
    }

    /// The person's own where they set one, which a merge follows too.
    fn algorithm_of_a_merge(&self) -> Result<String, NoRows> {
        let asked = [
            "config",
            "--default",
            "histogram",
            "--get",
            "diff.algorithm",
        ];
        let folder = &self.request.worktree.folder;
        let printed = self.git.printed(folder, &asked, None)?;
        let named = String::from_utf8_lossy(&printed);
        Ok(format!("--diff-algorithm={}", named.trim()))
    }

    fn is_not_counted(&self, why: NotCounted) -> bool {
        self.file.lines == Lines::NotCounted { why }
    }

    fn is_converted(&self) -> Result<bool, NoRows> {
        const NO_VALUE: [&[u8]; 2] = [b"unspecified", b"unset"];
        let asked = [
            "check-attr",
            "-z",
            "--stdin",
            "ident",
            "working-tree-encoding",
        ];
        let name = [self.file.path.as_bytes(), b"\0"].concat();
        let folder = &self.request.worktree.folder;
        let printed = self.git.printed(folder, &asked, Some(&name))?;
        let mut values = printed.split(|byte| *byte == 0).skip(2).step_by(3);
        Ok(values.any(|value| !NO_VALUE.contains(&value)))
    }
}
