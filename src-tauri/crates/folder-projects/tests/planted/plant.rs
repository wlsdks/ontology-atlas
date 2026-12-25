//! Builds a folder by hand, with Git's files written as Git writes them.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use atlas_contract::Moment;
use folder_projects::{Ended, Facts, Found, Look, Looking, Project, Stage, Worked, look_in};

pub const NOW_MS: i64 = 1_800_000_000_000;
const DAY_S: i64 = 24 * 60 * 60;

pub struct Planted {
    folder: tempfile::TempDir,
}

impl Planted {
    pub fn new() -> Self {
        let folder = tempfile::tempdir().expect("a temporary folder");
        Self { folder }
    }

    /// Its real path, as an answer spells it.
    pub fn top(&self) -> PathBuf {
        dunce_real(self.folder.path())
    }

    pub fn at(&self, path: &str) -> PathBuf {
        path.split('/')
            .fold(self.top(), |folder, part| folder.join(part))
    }

    pub fn file(&self, path: &str, text: &str) {
        let file = self.at(path);
        std::fs::create_dir_all(file.parent().expect("a folder")).expect("folders");
        std::fs::write(file, text).expect("a file");
    }

    pub fn folder(&self, path: &str) {
        std::fs::create_dir_all(self.at(path)).expect("a folder");
    }

    /// A checkout with `log` and, when it is not empty, the address of its `origin`.
    pub fn repository(&self, path: &str, address: &str, log: &[String]) {
        self.file(&format!("{path}/.git/HEAD"), "ref: refs/heads/main\n");
        let remote = format!("[remote \"origin\"]\n\turl = {address}\n");
        let settings = if address.is_empty() { "" } else { &remote };
        self.file(
            &format!("{path}/.git/config"),
            &format!("[core]\n\tbare = false\n{settings}"),
        );
        if !log.is_empty() {
            self.file(&format!("{path}/.git/logs/HEAD"), &log.concat());
        }
    }

    pub fn look(&self) -> Look {
        self.look_at("")
    }

    pub fn look_at(&self, below: &str) -> Look {
        let folder = if below.is_empty() {
            self.top()
        } else {
            self.at(below)
        };
        look_in(&looking(&folder), &mut |_| {}).look
    }

    /// What a look says that found no project.
    pub fn found_nothing(&self, below: &str) -> Found {
        match self.look_at(below) {
            Look::Nothing { found } => found,
            other => panic!("something was found: {other:?}"),
        }
    }

    pub fn found(&self) -> Found {
        match self.look() {
            Look::Several { found } => {
                let ended = Ended::Whole;
                assert_eq!(found.stage, Stage::Done { ended });
                found
            }
            other => panic!("not several projects: {other:?}"),
        }
    }
}

pub fn looking(folder: &Path) -> Looking {
    Looking {
        folder: folder.to_path_buf(),
        // The temporary folder may lie in one that is a repository on the computer of a test.
        home: folder.parent().map(Path::to_path_buf),
        now_ms: NOW_MS,
        is_stopped: Arc::new(AtomicBool::new(false)),
        is_chosen_before: false,
    }
}

fn dunce_real(path: &Path) -> PathBuf {
    confined_files::ProbeFolder::open(path)
        .expect("opens")
        .path()
        .to_path_buf()
}

/// A line of a log, `days` ago. `who` makes the first line of two repositories differ.
pub fn line(who: &str, days: i64, said: &str) -> String {
    let seconds = NOW_MS / 1000 - days * DAY_S;
    let hash = "a".repeat(40);
    format!("{hash} {hash} {who} <{who}@example.com> {seconds} +0900\t{said}\n")
}

pub fn cloned(who: &str, days: i64) -> String {
    line(who, days, "clone: from an address")
}

pub fn days_ago(days: i64) -> Worked {
    Worked::At {
        at: Moment::at_epoch_ms(NOW_MS - days * DAY_S * 1000).expect("a moment"),
    }
}

pub fn project<'a>(found: &'a Found, name: &str) -> &'a Project {
    found
        .projects
        .iter()
        .find(|project| project.name == name)
        .unwrap_or_else(|| panic!("{name} is not in {found:?}"))
}

pub fn worked(found: &Found, name: &str) -> Worked {
    let facts = &project(found, name).facts;
    assert_ne!(*facts, Facts::NotRead, "{name}");
    facts.worked()
}

pub fn ticked(found: &Found) -> Vec<&str> {
    let mut names: Vec<&str> = found
        .projects
        .iter()
        .filter(|project| project.is_ticked)
        .map(|project| project.name.as_str())
        .collect();
    names.sort_unstable();
    names
}

/// The name of the project this one is a copy of.
pub fn copied<'a>(found: &'a Found, path: &Path) -> Option<&'a str> {
    let path = path.to_string_lossy();
    let of = |path: &str| found.projects.iter().find(|one| one.path == path);
    let leader = of(&path)?.facts.copy_of()?;
    Some(
        of(leader)?
            .path
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or_default(),
    )
}
