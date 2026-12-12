//! A pull writes files, and the repository's own config may be read from one of them: through an
//! include, through a link, or because the repository's folder lies among its files. What reads the
//! config after that finds names no pre-read saw.
//!
//! `git` itself reads its config once, before it writes, and the clean-up and the stash that follow
//! are turned off (`crate::argv`). Two readers are left, and where one may start the pull is refused.

use std::collections::{BTreeSet, VecDeque};
use std::ffi::OsString;
use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::named_programs::{NamedPrograms, CONFIG_OUTPUT_LIMIT, REPOSITORY_SCOPES};
use crate::pre_read::{printed_path, read_config, Environment, Place};
use crate::repository_files::{rev_parse_path, RepositoryFiles};
use crate::HardeningError;

/// The setting through which a pull in `cwd` could change the config for a program that starts
/// after it wrote its files.
pub(crate) fn setting_read_late(
    cwd: &Path,
    files: &RepositoryFiles,
    programs: &NamedPrograms,
    environment: &Environment,
) -> Result<Option<String>, HardeningError> {
    let place = Place::Around(cwd.to_path_buf());
    let Some(top) = rev_parse_path(&place, environment, &["--show-toplevel"])? else {
        // Without a working tree there is nothing to pull into.
        return Ok(None);
    };
    let top = fs::canonicalize(&top).unwrap_or(top);
    let mut setting = files
        .config_files()
        .iter()
        .any(|file| leads_through(&top, file))
        .then(|| ".git/config".to_string());
    if setting.is_none() && programs.include_other_files() {
        setting = include_below(&top, &place, environment)?;
    }
    match setting {
        Some(setting) if something_reads_late(&place, environment)? => Ok(Some(setting)),
        _ => Ok(None),
    }
}

/// Whether a program starts after a pull wrote its files and reads the config: a filter program of
/// the person's, as `git-lfs` does, or a merge strategy that is a script of `git` commands.
fn something_reads_late(place: &Place, environment: &Environment) -> Result<bool, HardeningError> {
    const KEYS: &str = "^(filter\\..*\\.(clean|smudge|process)|pull\\.(twohead|octopus)|\
         branch\\..*\\.(merge|mergeoptions))$";
    let mut found = false;
    let mut merged = BTreeSet::new();
    read_config(place, environment, KEYS, CONFIG_OUTPUT_LIMIT, |entry| {
        found |= if entry.key.starts_with(b"filter.") {
            // The repository's own filters are replaced by name.
            !REPOSITORY_SCOPES.contains(&entry.scope)
        } else if entry.key.ends_with(b".merge") {
            // Two branches at once are merged by such a script.
            !merged.insert(entry.key.to_vec())
        } else {
            true
        };
        Ok(())
    })?;
    Ok(found)
}

/// The first include of the repository's own config that leads to a file of the working tree.
fn include_below(
    top: &Path,
    place: &Place,
    environment: &Environment,
) -> Result<Option<String>, HardeningError> {
    const KEYS: &str = "^(include|includeif\\..*)\\.path$";
    let mut found = None;
    read_config(place, environment, KEYS, CONFIG_OUTPUT_LIMIT, |entry| {
        if found.is_none() && REPOSITORY_SCOPES.contains(&entry.scope) {
            let inside = match included_path(top, entry.origin, entry.value, environment) {
                Some(path) => leads_through(top, &path),
                None => true,
            };
            if inside {
                found = Some(String::from_utf8_lossy(entry.key).into_owned());
            }
        }
        Ok(())
    })?;
    Ok(found)
}

/// The file an include in `origin` names, as git-config(1) finds it. `None` where that is not
/// known here.
fn included_path(
    top: &Path,
    origin: &[u8],
    value: &[u8],
    environment: &Environment,
) -> Option<PathBuf> {
    if let Some(below_home) = value.strip_prefix(b"~/") {
        let (_, home) = environment.iter().find(|(name, _)| name == "HOME")?;
        return Some(Path::new(home).join(printed_path(below_home)?));
    }
    if value.starts_with(b"~") || value.starts_with(b"%") {
        return None;
    }
    // `git` prints the file it read from the top of the working tree.
    let including = top.join(printed_path(origin.strip_prefix(b"file:")?)?);
    Some(including.parent()?.join(printed_path(value)?))
}

/// More links than this and `git` gives up too.
const LINK_LIMIT: usize = 40;

/// Whether the way to `path`, link by link, touches a file or folder of the working tree `top` that
/// a pull may write. It never writes below `.git`.
fn leads_through(top: &Path, path: &Path) -> bool {
    let parts = |path: &Path| -> Vec<OsString> {
        path.components()
            .map(|part| part.as_os_str().to_os_string())
            .collect()
    };
    let mut at = PathBuf::new();
    let mut ahead: VecDeque<OsString> = parts(path).into();
    let mut links = 0;
    while let Some(part) = ahead.pop_front() {
        match Path::new(&part).components().next() {
            Some(Component::ParentDir) => {
                at.pop();
                continue;
            }
            Some(Component::Normal(_)) => at.push(&part),
            Some(Component::RootDir | Component::Prefix(_)) => {
                at.push(&part);
                continue;
            }
            _ => continue,
        }
        if is_tracked_ground(top, &at) {
            return true;
        }
        if let Ok(target) = fs::read_link(&at) {
            links += 1;
            if links > LINK_LIMIT {
                return true;
            }
            at.pop();
            for part in parts(&target).into_iter().rev() {
                ahead.push_front(part);
            }
        }
    }
    false
}

/// Whether `path`, in which every folder is a real one, lies below `top` and not in its `.git`.
fn is_tracked_ground(top: &Path, path: &Path) -> bool {
    // The file system may tell no upper case from lower, and says how a name is really spelled.
    let spelled = |path: &Path| fs::canonicalize(path).ok();
    let repository = spelled(&top.join(".git"));
    for above in path.ancestors() {
        let above = spelled(above);
        if above.is_some() && above == repository {
            return false;
        }
        if above.as_deref() == Some(top) {
            return path != top && spelled(path).as_deref() != Some(top);
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_way_through_the_working_tree_counts() {
        let folder = tempfile::tempdir().expect("folder");
        let base = fs::canonicalize(folder.path()).expect("real folder");
        let top = base.join("top");
        for made in ["top/.git", "top/dir", "outside"] {
            fs::create_dir_all(base.join(made)).expect("folder");
        }
        for (path, through) in [
            ("top/.git/config", false),
            ("top/.git/local.cfg", false),
            ("top/.git/../settings.conf", true),
            ("top/settings.conf", true),
            ("top/dir/not/there", true),
            ("top", false),
            ("top-also/settings.conf", false),
            ("outside/settings.conf", false),
            ("outside/../top/dir/x", true),
        ] {
            assert_eq!(leads_through(&top, &base.join(path)), through, "{path}");
        }
        // A file system that tells no case apart finds the same file by another spelling.
        let shouted = base.join("TOP/settings.conf");
        assert_eq!(leads_through(&top, &shouted), base.join("TOP").exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_followed_step_by_step() {
        use std::os::unix::fs::symlink;
        let folder = tempfile::tempdir().expect("folder");
        let base = fs::canonicalize(folder.path()).expect("real folder");
        let top = base.join("top");
        fs::create_dir_all(top.join(".git")).expect("folder");
        fs::create_dir_all(base.join("outside")).expect("folder");
        fs::write(top.join("settings.conf"), "").expect("file");
        // Both ends lie outside; only the link between them can be changed by a pull.
        symlink("../top/link", base.join("outside/first")).expect("link");
        symlink("../outside/last", top.join("link")).expect("link");
        symlink("../settings.conf", top.join(".git/config")).expect("link");
        symlink("round", base.join("outside/round")).expect("link");
        for (path, through) in [
            ("outside/first", true),
            ("top/.git/config", true),
            ("outside/last", false),
            ("outside/round", true),
        ] {
            assert_eq!(leads_through(&top, &base.join(path)), through, "{path}");
        }
    }
}
