//! Harness Conflicts: which branches open in the chosen repository's worktrees collide, and what
//! each side changed. The comparing is `worktree-conflicts`; this module asks for the grant, says
//! which agent works where, and gives each read a folder for its trial merges. Nothing is written
//! to the repository, nothing leaves the machine, and what is kept between reads is in memory.

mod agents;
mod trial_folder;

#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager, State};
use worktree_conflicts::{read, Base, Conflicts, Kept, Limits, Request, TextRead};

use crate::acp::session::AcpSessions;
use agents::AgentsAtWork;
use trial_folder::TrialFolder;

/// The last repository read. Held for a whole read, so the tab and Workshop asking at once cost
/// one read, and the second answers from what the first kept.
static REMEMBERED: Mutex<Option<Remembered>> = Mutex::new(None);

struct Remembered {
    root: PathBuf,
    kept: Kept,
    agents: AgentsAtWork,
}

impl Remembered {
    fn new(root: PathBuf) -> Self {
        Self {
            root,
            kept: Kept::default(),
            agents: AgentsAtWork::default(),
        }
    }
}

/// Compares the branches. `again` drops what was kept, so every pair is tried anew.
#[tauri::command(async)]
pub fn harness_conflicts_read(
    app: AppHandle,
    sessions: State<'_, AcpSessions>,
    repository_path: String,
    again: bool,
) -> Conflicts {
    let failed = || Conflicts::Failed {
        repository: folder_name(Path::new(&repository_path)),
    };
    let Ok(folder_for_trials) = app.path().app_cache_dir() else {
        return failed();
    };
    let Some(repository) = Opened::granted(&repository_path) else {
        return failed();
    };
    let Ok(mut remembered) = REMEMBERED.lock() else {
        return failed();
    };
    if again
        || remembered
            .as_ref()
            .is_some_and(|last| last.root != repository.root)
    {
        *remembered = None;
    }
    let remembered = remembered.get_or_insert_with(|| Remembered::new(repository.root.clone()));
    remembered.agents.refresh(sessions, &repository.root);
    repository
        .read(remembered, &folder_for_trials)
        .unwrap_or_else(failed)
}

/// A repository whose top folder the person granted.
struct Opened {
    root: PathBuf,
    environment: Vec<(std::ffi::OsString, std::ffi::OsString)>,
}

impl Opened {
    /// The repository `path` lies in, or `None` when the folder or the repository's top is not
    /// granted, or no repository is there.
    fn granted(path: &str) -> Option<Self> {
        let chosen = crate::canonical_source_root(path).ok()?;
        let search_path = app_search_path(&chosen)?;
        let top = hardened_git::Repository::at(&chosen)
            .with_search_path(search_path.clone())
            .top_level()
            .ok()??;
        Some(Self {
            root: crate::canonical_source_root(&top.to_string_lossy()).ok()?,
            environment: hardened_git::environment_with_search_path(search_path),
        })
    }

    fn read(&self, remembered: &mut Remembered, folder_for_trials: &Path) -> Option<Conflicts> {
        let trial_folder = TrialFolder::new(folder_for_trials).ok()?;
        let request = Request {
            root: &self.root,
            environment: self.environment.clone(),
            trial_folder: trial_folder.path(),
            find_base: &find_base,
            agents: remembered.agents.list(),
            holds_secrets: &holds_secrets,
            now_ms: now_ms(),
            limits: Limits::default(),
        };
        Some(read(&request, &mut remembered.kept).conflicts)
    }
}

/// The base branch every other screen measures against.
fn find_base(run: &TextRead<'_>) -> Option<Base> {
    crate::git::base_line::base_line(&|args: &[&str]| run(args)).map(|line| Base {
        branch: line.branch,
        reference: line.reference,
    })
}

/// Whether a file of this path, or a folder on the way to it, is named like a secret.
fn holds_secrets(path: &str) -> bool {
    path.split('/').any(|part| {
        crate::harness_source::scope::is_denied_name(part)
            || confined_files::is_credential_name(part)
    })
}

/// The `PATH` every `git` of the app starts with, which a Dock launch does not inherit.
fn app_search_path(folder: &Path) -> Option<std::ffi::OsString> {
    let command = crate::git::git_command(folder, &["--version"]).ok()?;
    command
        .get_envs()
        .find(|(name, _)| name.eq_ignore_ascii_case("PATH"))
        .and_then(|(_, value)| value.map(std::ffi::OsStr::to_os_string))
}

fn folder_name(folder: &Path) -> String {
    let name = folder.file_name().unwrap_or_default();
    name.to_string_lossy().into_owned()
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as i64)
}
