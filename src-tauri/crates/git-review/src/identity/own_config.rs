//! The one settings file that Atlas writes for a repository: which it is, and writing it whole.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use act_door::Turn;

use super::super::repo::read_plain_file;
use super::super::runner::{LocalRun, run_git};
use super::settings::{Entry, Settings, Source, Surroundings, as_printed};
use super::{SettingsElsewhere, Why};
use crate::classify::refused_by_git;
use atlas_contract::coded_error::coded;

/// Where the settings of a repository stand.
pub(crate) enum Place {
    /// In a plain file of the repository's own Git folder.
    Own(PathBuf),
    /// In a file that is not the listed repository's to write.
    Elsewhere(SettingsElsewhere),
}

impl Place {
    /// A `.git` that names a folder is trusted only where that folder names this one back: a file
    /// received with the documents could name any repository of the person.
    pub(crate) fn of(repo_root: &Path, settings: &Settings<'_>) -> Result<Self, String> {
        let asked = run_git(repo_root, &["rev-parse", "--git-dir", "--git-common-dir"])?;
        let printed: Vec<&str> = asked.stdout.lines().collect();
        let &[git_dir, common] = printed.as_slice() else {
            return Err(refused_by_git(&asked.stderr));
        };
        let real = |path: &Path| {
            confined_files::real_path(path).map_err(|error| coded("git-command-failed", error))
        };
        let git_dir = real(&repo_root.join(git_dir))?;
        let common = real(&repo_root.join(common))?;
        let top = real(repo_root)?;
        let link = top.join(".git");
        let link_type = fs::symlink_metadata(&link)
            .map_err(|error| coded("git-command-failed", error))?
            .file_type();
        let answers = if link_type.is_dir() {
            git_dir == link && common == link
        } else if !link_type.is_file() {
            false
        } else if git_dir == common {
            // A submodule: its own settings say where it is checked out, and Git put the top there.
            settings
                .last("core.worktree")
                .is_some_and(|entry| [Source::Repository, Source::Worktree].contains(&entry.source))
        } else {
            git_dir.parent() == Some(&common.join("worktrees")) && names_back(&git_dir, &link)
        };
        let config = common.join("config");
        let is_plain = fs::symlink_metadata(&config).is_ok_and(|file| file.is_file());
        Ok(if answers && is_plain {
            Self::Own(config)
        } else {
            let file = confined_files::real_path(&config).unwrap_or(config);
            Self::Elsewhere(SettingsElsewhere {
                file: file.to_string_lossy().into_owned(),
                why: Why::Outside,
            })
        })
    }

    pub(crate) fn own(&self) -> Option<&Path> {
        match self {
            Self::Own(config) => Some(config),
            Self::Elsewhere(_) => None,
        }
    }
}

/// Whether the worktree whose settings `git_dir` holds is the one with this `.git`.
fn names_back(git_dir: &Path, link: &Path) -> bool {
    let named = read_plain_file(&git_dir.join("gitdir")).ok();
    let Some(named) = named.and_then(|named| String::from_utf8(named).ok()) else {
        return false;
    };
    let named = git_dir.join(named.trim_end_matches(['\r', '\n']));
    confined_files::real_path(&named).is_ok_and(|named| named == link)
}

/// A repository's settings file, held as Git itself holds it: the new text is written to
/// `config.lock`, which keeps every other Git from changing the file, and then takes its place.
/// Dropped before that, the file is as it was.
pub(crate) struct LockedConfig<'a> {
    turn: &'a Turn,
    repo_root: &'a Path,
    surroundings: &'a Surroundings,
    pub(crate) config: PathBuf,
    lock: PathBuf,
    /// The settings as they stood.
    pub(crate) before: Vec<u8>,
    is_placed: bool,
}

impl<'a> LockedConfig<'a> {
    pub(crate) fn of(
        turn: &'a Turn,
        repo_root: &'a Path,
        surroundings: &'a Surroundings,
        config: PathBuf,
    ) -> Result<Self, String> {
        let lock = config.with_file_name("config.lock");
        let settings = fs::metadata(&config).map_err(|error| not_written(&error))?;
        let mut file = create_with(&lock, &settings.permissions()).map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                coded("git-settings-busy", lock.display())
            } else {
                not_written(&error)
            }
        })?;
        // From here the lock is this value's to take away.
        let mut locked = Self {
            turn,
            repo_root,
            surroundings,
            config,
            lock,
            before: Vec::new(),
            is_placed: false,
        };
        locked.before = fs::read(&locked.config).map_err(|error| not_written(&error))?;
        file.write_all(&locked.before)
            .and_then(|()| file.set_permissions(settings.permissions()))
            .map_err(|error| not_written(&error))?;
        Ok(locked)
    }

    fn git_config(&self, args: &[&str]) -> Result<(), String> {
        let file = self.lock_for_git()?;
        let run = [&["config", "--file", file], args].concat();
        let output = self
            .surroundings
            .git(self.repo_root, LocalRun::Write(self.turn), &run)?;
        if output.success() {
            Ok(())
        } else {
            Err(refused_by_git(&output.stderr_text()))
        }
    }

    fn lock_for_git(&self) -> Result<&str, String> {
        let spelled = self.lock.to_str();
        spelled.ok_or_else(|| coded("git-command-failed", self.lock.display()))
    }

    /// What the new text says, with the files it includes or alone. Its own lines are told as of the
    /// file it takes the place of.
    pub(crate) fn entries(&self, with_includes: bool) -> Result<Vec<Entry>, String> {
        let includes = if with_includes {
            "--includes"
        } else {
            "--no-includes"
        };
        let options = ["--file", self.lock_for_git()?, includes, "--show-origin"];
        let fields = self.surroundings.config(self.repo_root, &options)?;
        let entries = fields.as_chunks().0.iter().map(|[origin, line]| {
            let mut entry = Entry::new(self.repo_root, Source::Repository, origin, line);
            if entry.is_in(&self.lock) {
                entry.place.clone_from(&self.config);
            }
            entry
        });
        Ok(entries.collect())
    }

    /// The values that `key` has in this file alone.
    pub(crate) fn values(&self, key: &str) -> Result<Vec<Option<Vec<u8>>>, String> {
        let key = as_printed(key);
        let entries = self.entries(false)?.into_iter();
        let same = entries.filter(|entry| entry.key == key);
        Ok(same.map(|entry| entry.value).collect())
    }

    /// `value` alone, wherever the file had others.
    pub(crate) fn set(&mut self, key: &str, value: &str) -> Result<(), String> {
        self.git_config(&["--replace-all", key, value])
    }

    /// `values` in their order in place of what stands there now, or no such setting.
    pub(crate) fn replace(&mut self, key: &str, values: &[&str]) -> Result<(), String> {
        let Some((first, others)) = values.split_first() else {
            return if self.values(key)?.is_empty() {
                Ok(())
            } else {
                self.git_config(&["--unset-all", key])
            };
        };
        self.set(key, first)?;
        for value in others {
            self.git_config(&["--add", key, value])?;
        }
        Ok(())
    }

    pub(crate) fn text(&self) -> Result<Vec<u8>, String> {
        fs::read(&self.lock).map_err(|error| not_written(&error))
    }

    pub(crate) fn write_whole(&mut self, text: &[u8]) -> Result<(), String> {
        fs::write(&self.lock, text).map_err(|error| not_written(&error))
    }

    pub(crate) fn take_place(mut self) -> Result<(), String> {
        fs::rename(&self.lock, &self.config).map_err(|error| not_written(&error))?;
        self.is_placed = true;
        Ok(())
    }
}

impl Drop for LockedConfig<'_> {
    fn drop(&mut self) {
        if !self.is_placed {
            let _ = fs::remove_file(&self.lock);
        }
    }
}

/// A new file that nobody can read, from its first moment, whom `permissions` keep out.
pub(crate) fn create_with(
    place: &Path,
    permissions: &fs::Permissions,
) -> std::io::Result<fs::File> {
    let mut options = fs::File::options();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        options.mode(permissions.mode() & 0o777);
    }
    #[cfg(not(unix))]
    let _ = permissions;
    options.open(place)
}

fn not_written(error: &std::io::Error) -> String {
    coded("git-command-failed", format!("config: {error}"))
}
