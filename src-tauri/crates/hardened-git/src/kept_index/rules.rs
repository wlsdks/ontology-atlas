//! What besides the index decides which files `git` calls changed or new.

use std::path::{Path, PathBuf};

use crate::named_programs::CONFIG_OUTPUT_LIMIT;
use crate::pre_read::{
    ConfigEntry, Environment, Place, pre_read, printed_path, read_config, read_up_to,
};
use crate::program::git_program;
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
    /// Every file that holds one, but those inside the working tree. One that is not there yet may
    /// be made, so it is among them.
    pub(super) files: Vec<PathBuf>,
    pub(super) may_remember: bool,
}

impl Rules {
    /// `None` where a setting is one of [`LEFT_ALONE`], may be another on another branch, or names a
    /// file that only `git` finds.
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
        files.extend(of_the_computer(place, environment)?);
        files.extend(variable("GIT_CONFIG_GLOBAL").filter(|at| at.is_absolute()));
        let home = variable("HOME").filter(|home| home.is_absolute());
        let settings = variable("XDG_CONFIG_HOME").filter(|at| at.is_absolute());
        let settings = settings.or_else(|| Some(home.as_ref()?.join(".config")));
        files.extend(home.as_ref().map(|home| home.join(".gitconfig")));
        for name in ["config", "attributes", "ignore"] {
            files.extend(settings.as_ref().map(|at| at.join("git").join(name)));
        }

        let mut is_left_alone = false;
        let mut may_remember = true;
        let mut named = Vec::new();
        let is_answered = read_config(place, environment, ".", CONFIG_OUTPUT_LIMIT, |entry| {
            may_remember &= entry.key != b"core.untrackedcache";
            let setting = setting_of(entry.key);
            is_left_alone |= LEFT_ALONE.contains(&entry.key)
                || entry.key.starts_with(b"includeif.onbranch:")
                // `git` names one that is not there to nobody.
                || (setting.is_some() && entry.value.starts_with(b":(optional)"));
            named.extend(setting.filter(|setting| !named.contains(setting)));
            let holder = entry.origin.strip_prefix(b"file:").and_then(printed_path);
            let holder = holder.map(|file| place.path().join(file));
            if is_include(entry.key) {
                let file = included(&entry, holder.as_deref(), home.as_deref());
                is_left_alone |= file.is_none();
                files.extend(file);
            }
            files.extend(holder.filter(|holder| !files.contains(holder)));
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

/// Where `git` looks for what is said for the whole computer.
fn of_the_computer(place: &Place, environment: &Environment) -> Option<Vec<PathBuf>> {
    let program = PathBuf::from(git_program(environment, false));
    let shipped = program
        .ancestors()
        .nth(2)
        .map(|at| at.join("share/git-core"));
    let mut files = Vec::new();
    for (variable, name) in [
        ("GIT_ATTR_SYSTEM", "gitattributes"),
        ("GIT_CONFIG_SYSTEM", "gitconfig"),
    ] {
        let read = pre_read(place, environment, &["var", variable], |stdout| {
            read_up_to(stdout, 64 * 1024)
        });
        let said = read.ok()?.filter(|read| read.code == 0);
        let said = said.and_then(|read| printed_path(read.output.strip_suffix(b"\n")?));
        // One from before 2023 does not say, and Apple's of that time looks there.
        files.push(said.unwrap_or_else(|| Path::new("/etc").join(name)));
        // Apple's reads one of its own as well, and does not say so.
        files.extend(shipped.as_ref().map(|at| at.join(name)));
    }
    Some(files)
}

fn is_include(key: &[u8]) -> bool {
    key == b"include.path" || (key.starts_with(b"includeif.") && key.ends_with(b".path"))
}

/// The file `entry` includes in `holder`. `None` where it takes `git` to find it.
fn included(
    entry: &ConfigEntry<'_>,
    holder: Option<&Path>,
    home: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(at_home) = entry.value.strip_prefix(b"~/") {
        return Some(home?.join(printed_path(at_home)?));
    }
    let is_spelled_by_git = [&b"~"[..], b"%(", b":("];
    if is_spelled_by_git
        .iter()
        .any(|mark| entry.value.starts_with(mark))
    {
        return None;
    }
    let path = printed_path(entry.value)?;
    if path.is_absolute() {
        return Some(path);
    }
    Some(holder?.parent()?.join(path))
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

#[cfg(test)]
mod tests {
    use std::process::Command;

    use super::*;
    use crate::named_programs::ReadRepository;

    /// No test may write them, so this looks at the list.
    #[test]
    fn the_attributes_of_the_whole_computer_are_among_them() {
        let base = tempfile::tempdir().expect("a folder");
        let repo = base.path().join("repo");
        test_git_settings::repository(&repo, &test_git_settings::TESTER);
        let environment: Vec<_> = std::env::vars_os().collect();
        let place = Place::of(&repo, &["status"]);
        let repository = ReadRepository::at(&place, &environment).expect("a repository");
        let files = repository.files.expect("a repository");
        let rules = Rules::read(&place, &files, &environment).expect("the rules");

        let git = Command::new("git")
            .args(["var", "GIT_ATTR_SYSTEM"])
            .output();
        let git = git.expect("git runs");
        let said = String::from_utf8(git.stdout).expect("a path");
        let said = Path::new(if git.status.success() {
            said.trim_end()
        } else {
            "/etc/gitattributes"
        });
        assert!(rules.files.iter().any(|file| file == said), "{said:?}");
        #[cfg(target_os = "macos")]
        {
            let is_apples = |file: &PathBuf| file.ends_with("share/git-core/gitattributes");
            assert!(rules.files.iter().any(is_apples), "Apple's own");
        }
    }
}
