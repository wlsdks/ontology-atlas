//! What besides the index decides which files `git` calls changed or new.

use std::path::{Path, PathBuf};

use crate::named_programs::CONFIG_OUTPUT_LIMIT;
use crate::pre_read::{Environment, Place, printed_path, read_config};
use crate::repository_files::RepositoryFiles;
use crate::text_files::{named_by, setting_of};

/// With one of these `git` tells in a way of its own where the files are or whether one changed.
const LEFT_ALONE: [&[u8]; 6] = [
    b"attr.tree",
    b"core.checkstat",
    b"core.ignorestat",
    b"core.trustctime",
    b"core.worktree",
    b"extensions.objectformat",
];

pub(super) struct Rules {
    /// Every file that holds one, but those inside the working tree.
    pub(super) files: Vec<PathBuf>,
    pub(super) may_remember: bool,
}

impl Rules {
    /// `None` where a setting is one of [`LEFT_ALONE`], or may be another on another branch.
    pub(super) fn read(
        place: &Place,
        repository: &RepositoryFiles,
        environment: &Environment,
    ) -> Option<Self> {
        let variable = |name: &str| {
            let mut set = environment.iter().filter(|(set, _)| set == name);
            set.next_back().map(|(_, value)| PathBuf::from(value))
        };
        if variable("GIT_ATTR_SOURCE").is_some() {
            return None;
        }
        let mut files = vec![
            repository.shared_file("info/attributes"),
            repository.shared_file("info/exclude"),
        ];
        // One that is not there yet may be made.
        let home = variable("HOME").filter(|home| home.is_absolute());
        let settings = variable("XDG_CONFIG_HOME").filter(|at| at.is_absolute());
        let settings = settings.or_else(|| Some(home.as_ref()?.join(".config")));
        files.extend(home.map(|home| home.join(".gitconfig")));
        for name in ["config", "attributes", "ignore"] {
            files.extend(settings.as_ref().map(|at| at.join("git").join(name)));
        }

        let mut is_left_alone = false;
        let mut may_remember = true;
        let mut named = Vec::new();
        let is_answered = read_config(place, environment, ".", CONFIG_OUTPUT_LIMIT, |entry| {
            is_left_alone |=
                LEFT_ALONE.contains(&entry.key) || entry.key.starts_with(b"includeif.onbranch:");
            may_remember &= entry.key != b"core.untrackedcache";
            named.extend(setting_of(entry.key).filter(|setting| !named.contains(setting)));
            let file = entry.origin.strip_prefix(b"file:").and_then(printed_path);
            if let Some(file) = file.map(|file| place.path().join(file))
                && !files.contains(&file)
            {
                files.push(file);
            }
            Ok(())
        })
        .ok()?;
        if is_left_alone || !is_answered {
            return None;
        }
        for setting in named {
            files.extend(named_by(setting, place, environment).ok()?.path);
        }
        Some(Self {
            files,
            may_remember,
        })
    }
}

/// Whether the file system at `path` moves the times of a file and of a folder with every change.
/// That was tried on this one alone.
#[cfg(target_os = "macos")]
pub(super) fn keeps_every_change(path: &Path) -> bool {
    const LOCAL: u32 = 0x1000;
    rustix::fs::statfs(path).is_ok_and(|found| {
        let name = found.f_fstypename.iter().take_while(|letter| **letter != 0);
        found.f_flags & LOCAL != 0 && name.map(|letter| letter.cast_unsigned()).eq(*b"apfs")
    })
}

#[cfg(not(target_os = "macos"))]
pub(super) fn keeps_every_change(_: &Path) -> bool {
    false
}
