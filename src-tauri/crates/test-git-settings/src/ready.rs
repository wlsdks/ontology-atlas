//! Folders built once and cloned for every test that starts from the same one. On APFS a clone is
//! one change of the disk however many files it holds, where Git writes each of them anew.

use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io;
use std::panic::Location;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[cfg(test)]
mod tests;

const UNFINISHED: &str = "unfinished-";
const HOUR: Duration = Duration::from_hours(1);

/// The ready folders of this very program. Set before `main`: a program built anew while an old one
/// still runs would otherwise lend the old one its name.
static OF_THIS_PROGRAM: OnceLock<PathBuf> = OnceLock::new();

pub(crate) fn name_this_program() {
    if let Ok(program) = std::env::current_exe()
        && let Some(of_this) = folders_of(&program, SystemTime::now())
    {
        let _ = OF_THIS_PROGRAM.set(of_this);
    }
}

/// `<the program's file>.ready/<its size, its time, today>` beside the program in Cargo's target
/// folder, or `None` where there is no such program. The day keeps "this week" of a test true of a
/// commit it did not make itself.
fn folders_of(program: &Path, now: SystemTime) -> Option<PathBuf> {
    let found = fs::metadata(program).ok()?;
    let built = found.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    let day = now.duration_since(UNIX_EPOCH).ok()?.as_secs() / 86_400;
    let identity = format!("{}-{}-{day}", found.len(), built.as_nanos());
    Some(program.with_added_extension("ready").join(identity))
}

/// Makes `folder` a clone of the folder that `build` makes. The first caller of any process of this
/// test program runs `build`; a program built anew runs it again. `recipe` tells apart what one
/// line of a test builds: it names every value that `build` takes from outside itself.
///
/// The clones have the same commits, with the same times. What is in one must not name its place.
///
/// # Panics
///
/// When `build` does, or `folder` holds something already.
#[track_caller]
pub fn ready(recipe: &str, folder: &Path, build: impl FnOnce(&Path)) {
    let of_this = OF_THIS_PROGRAM.get().expect("this program's own file");
    ready_in(of_this, (Location::caller(), recipe), folder, build);
}

fn ready_in(of_this: &Path, recipe: impl Hash, folder: &Path, build: impl FnOnce(&Path)) {
    let mut name = DefaultHasher::new();
    recipe.hash(&mut name);
    let kept = of_this.join(format!("{:016x}", name.finish()));
    // A sweep moves a folder away before it empties it, so one still here was whole all the while.
    if kept.is_dir() && try_clone(&kept, folder).is_ok() && kept.is_dir() {
        return;
    }
    let _ = fs::remove_dir_all(folder);
    let home = of_this.parent().expect("a home");
    fs::create_dir_all(home).expect("the home of this program's folders");
    if fs::create_dir(of_this).is_ok() {
        sweep_older(home, of_this);
    }
    let unfinished = place_in(home).expect("a place to build in");
    let built = unfinished.path().join("folder");
    build(&built);
    clone_folder(&built, folder);
    // Refused where another process was first; its folder is as good.
    let _ = fs::rename(&built, &kept);
}

/// A new folder that is removed when it is dropped.
fn place_in(home: &Path) -> io::Result<tempfile::TempDir> {
    tempfile::Builder::new().prefix(UNFINISHED).tempdir_in(home)
}

/// Removes the folders of the same program as it was built before or ran on another day, and what a
/// process that was killed left unfinished: none builds for an hour.
fn sweep_older(home: &Path, of_this: &Path) {
    for old in folders_in(home) {
        let name = old.file_name().expect("a name").to_string_lossy();
        let changed = fs::metadata(&old).and_then(|found| found.modified());
        let is_at_work = name.starts_with(UNFINISHED)
            && changed.is_ok_and(|at| at.elapsed().is_ok_and(|age| age < HOUR));
        if old == of_this || is_at_work {
            continue;
        }
        if let Ok(away) = place_in(home) {
            let _ = fs::rename(&old, away.path().join("old"));
        }
    }
}

fn folders_in(folder: &Path) -> Vec<PathBuf> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    entries.map(|entry| entry.path()).collect()
}

/// Makes `to`, which holds nothing yet, a copy of the folder `from`, with the times of its files.
///
/// # Panics
///
/// When `to` holds something, or a file cannot be copied.
pub fn clone_folder(from: &Path, to: &Path) {
    try_clone(from, to).unwrap_or_else(|refused| {
        panic!(
            "no clone of {} at {}: {refused}",
            from.display(),
            to.display()
        )
    });
}

fn try_clone(from: &Path, to: &Path) -> io::Result<()> {
    match fs::remove_dir(to) {
        Err(refused) if refused.kind() != io::ErrorKind::NotFound => return Err(refused),
        _ => {}
    }
    #[cfg(target_os = "macos")]
    if clone_whole(from, to).is_ok() {
        return Ok(());
    }
    copy_folder(from, to)
}

/// The whole folder in one call of the system, on the disk it is on.
#[cfg(target_os = "macos")]
fn clone_whole(from: &Path, to: &Path) -> io::Result<()> {
    let from = fs::File::open(from)?;
    rustix::fs::fclonefileat(&from, rustix::fs::CWD, to, rustix::fs::CloneFlags::empty())?;
    Ok(())
}

fn copy_folder(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let (file, copy) = (entry.path(), to.join(entry.file_name()));
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy_folder(&file, &copy)?;
            continue;
        }
        #[cfg(unix)]
        if kind.is_symlink() {
            std::os::unix::fs::symlink(fs::read_link(&file)?, &copy)?;
            continue;
        }
        fs::copy(&file, &copy)?;
        // Windows copies the time by itself, and refuses to set that of a read-only file.
        #[cfg(unix)]
        fs::File::open(&copy)?.set_modified(entry.metadata()?.modified()?)?;
    }
    Ok(())
}
