use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use machine_calls::program_search::{Disk, find_program, program_folders};

use crate::acp::registry::registry;

type LoginProbe<'a> = dyn Fn(&str, &Path, &[&str], &str) -> Option<bool> + 'a;

/// Injected so tests judge without a real disk.
pub(crate) struct FsProbe<'a> {
    pub is_executable: &'a dyn Fn(&Path) -> bool,
    /// Empty when absent.
    pub list_dir: &'a dyn Fn(&Path) -> Vec<String>,
    /// Used only for nvm's default-version file.
    pub read_text: &'a dyn Fn(&Path) -> Option<String>,
    /// `None` means not asked (unknown). Production reads the exit code only.
    pub login_ok: &'a LoginProbe<'a>,
}

impl FsProbe<'_> {
    pub(crate) fn disk(&self) -> Disk<'_> {
        Disk {
            is_executable: self.is_executable,
            list_dir: self.list_dir,
            read_text: self.read_text,
        }
    }
}

/// The folders every search on this computer takes ([`program_folders`]), then the app's own.
pub(crate) fn candidate_bin_dirs(
    home: Option<&Path>,
    path_env: Option<&OsStr>,
    probe: &FsProbe<'_>,
    // App-installed tools come last so the user's own installs win.
    managed_bin: Option<&Path>,
    // Last for the same reason.
    managed_node_bin: Option<&Path>,
) -> Vec<PathBuf> {
    let mut dirs = program_folders(home, path_env, &probe.disk());
    let push = |dir: PathBuf, dirs: &mut Vec<PathBuf>| {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    };

    // App installs last, or the app would behave differently from the terminal.
    if let Some(bin) = managed_bin {
        push(bin.to_path_buf(), &mut dirs);
    }
    if let Some(bin) = managed_node_bin {
        push(bin.to_path_buf(), &mut dirs);
        lead_with_a_usable_node(&mut dirs, probe);
    }

    dirs
}

/// npm, npx and what they start run the first `node` of the search path. When that one does not
/// count, a Node.js older than the agents run on say, the folder of the first one that does moves
/// in front of it, and nothing else moves. A whole folder moves, so one that would put another
/// `claude` or `codex` before the person's own stays where it is.
fn lead_with_a_usable_node(dirs: &mut Vec<PathBuf>, probe: &FsProbe<'_>) {
    let node = crate::acp::install::node::NODE_FILE;
    let counts = |dir: &PathBuf| (probe.is_executable)(&dir.join(node));
    let Some(first_usable) = dirs.iter().position(counts) else {
        return;
    };
    let Some(refused) = dirs
        .iter()
        .take(first_usable)
        .position(|dir| (probe.list_dir)(dir).iter().any(|name| name == node))
    else {
        return;
    };
    let moves = (first_usable..dirs.len()).find(|&usable| {
        let (Some(dir), Some(passed)) = (dirs.get(usable), dirs.get(refused..usable)) else {
            return false;
        };
        counts(dir) && !hides_an_agent(dir, passed, probe)
    });
    if let Some(usable) = moves {
        let dir = dirs.remove(usable);
        dirs.insert(refused, dir);
    }
}

/// Whether `dir`, put before `passed`, would answer for an agent program that is found there now.
fn hides_an_agent(dir: &PathBuf, passed: &[PathBuf], probe: &FsProbe<'_>) -> bool {
    registry().iter().any(|agent| {
        agent.cli.as_deref().is_some_and(|cli| {
            resolve_command(cli, std::slice::from_ref(dir), probe).is_some()
                && resolve_command(cli, passed, probe).is_some()
        })
    })
}

/// Where `probe` finds the program `name` ([`find_program`]).
pub(crate) fn resolve_command(
    name: &str,
    dirs: &[PathBuf],
    probe: &FsProbe<'_>,
) -> Option<PathBuf> {
    find_program(name, dirs, &probe.disk())
}

#[cfg(test)]
mod tests;
