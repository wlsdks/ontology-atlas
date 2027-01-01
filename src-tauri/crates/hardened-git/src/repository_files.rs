//! Which files decide what a pre-read found, and whether they are still the ones it read.
//!
//! A pre-read costs a process, and one screen of the app starts about twenty runs, so what it found
//! is kept for the next run. What a config names is kept with the config's text, and a run that
//! finds another text asks again, however lately either was written. What an index records is kept
//! with a stamp of each file, since an index may be large. Most configs name no program, which their
//! own text shows, so those cost no process at all (`crate::direct_read`).

use std::ffi::OsStr;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::HardeningError;
use crate::checkout_folders::CheckoutFolders;
use crate::direct_read::{is_surely_a_repository, read_index, read_whole};
use crate::git_folder::git_folder;
use crate::pre_read::{Environment, Place, pre_read, printed_path, read_up_to};
use crate::program_keys::may_hold_one;
use crate::text_files::{NamedTexts, refuse_unbounded};

/// A file written this lately may be written again without its stamp moving: file systems keep
/// times as coarse as two seconds.
const SETTLES_AFTER: Duration = Duration::from_secs(2);

/// What tells one state of a file from another without reading it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Stamp {
    /// `git` takes some files only where they are no link, whatever that leads to.
    is_link: bool,
    /// A folder's times move with every file made in it, so only its identity counts, and who may
    /// look inside.
    identity: Option<(u64, u64, u32)>,
    file: Option<(u64, SystemTime, (i64, i64))>,
}

impl Stamp {
    /// `None` when nothing is there, or nothing that can be looked at.
    fn of(path: &Path) -> Option<Self> {
        let itself = fs::symlink_metadata(path).ok()?;
        let is_link = itself.is_symlink();
        let metadata = if is_link {
            let Ok(led_to) = fs::metadata(path) else {
                return Some(Self {
                    is_link,
                    ..Self::default()
                });
            };
            led_to
        } else {
            itself
        };
        #[cfg(unix)]
        let (identity, changed) = {
            use std::os::unix::fs::MetadataExt;
            (
                Some((metadata.dev(), metadata.ino(), metadata.mode())),
                (metadata.ctime(), metadata.ctime_nsec()),
            )
        };
        #[cfg(not(unix))]
        let (identity, changed) = {
            let made = metadata
                .created()
                .ok()
                .and_then(|time| time.duration_since(SystemTime::UNIX_EPOCH).ok());
            (
                made.map(|time| (time.as_secs(), u64::from(time.subsec_nanos()), 0)),
                (0, 0),
            )
        };
        let file = if metadata.is_dir() {
            None
        } else {
            Some((metadata.len(), metadata.modified().ok()?, changed))
        };
        Some(Self {
            is_link,
            identity,
            file,
        })
    }

    fn is_settled(&self, now: SystemTime) -> bool {
        self.file.as_ref().is_none_or(|(_, modified, _)| {
            now.duration_since(*modified)
                .is_ok_and(|age| age > SETTLES_AFTER)
        })
    }
}

/// Files as they were before a pre-read.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Watched(Vec<(PathBuf, Option<Stamp>)>);

impl Watched {
    pub(crate) fn now(paths: impl IntoIterator<Item = PathBuf>) -> Self {
        Self(
            paths
                .into_iter()
                .map(|path| {
                    let stamp = Stamp::of(&path);
                    (path, stamp)
                })
                .collect(),
        )
    }

    pub(crate) fn is_unchanged(&self) -> bool {
        self.0.iter().all(|(path, stamp)| Stamp::of(path) == *stamp)
    }

    pub(crate) fn is_settled(&self) -> bool {
        let now = SystemTime::now();
        self.0
            .iter()
            .all(|(_, stamp)| stamp.as_ref().is_none_or(|stamp| stamp.is_settled(now)))
    }
}

/// What the files of [`RepositoryFiles::config_files`] say, whole.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ConfigTexts([Vec<u8>; 2]);

impl ConfigTexts {
    /// False says nothing.
    pub(crate) fn name_no_program(&self) -> bool {
        self.0.iter().all(|text| !may_hold_one(text))
    }

    /// Whether every object here has a SHA-1 name. False says nothing.
    pub(crate) fn name_sha1(&self) -> bool {
        self.0.iter().all(|text| {
            let text = text.to_ascii_lowercase();
            !text.windows(12).any(|window| window == b"objectformat")
        })
    }
}

/// Where `git` finds the repository of a place, and the files that answer depends on.
#[derive(Debug)]
pub(crate) struct RepositoryFiles {
    git_dir: PathBuf,
    common_dir: PathBuf,
    /// The `.git` this crate found them by.
    dot_git: Option<PathBuf>,
    /// The folder of the place, and where it led.
    asked_from: (PathBuf, Option<PathBuf>),
    /// Every `.git` from there up to the one `git` uses and every `HEAD` on the way, where a nearer
    /// one would be another repository, and what makes a folder a repository to `git`.
    found_by: Watched,
    /// False where `git` finds other folders than this crate does, for a reason only `git` knows:
    /// nothing read there is kept.
    explained: bool,
}

/// A config this long is left to `git`, and so is an index.
const CONFIG_LIMIT: u64 = 1024 * 1024;
pub(crate) const INDEX_LIMIT: u64 = 256 * 1024 * 1024;

/// `.git` files and `commondir` hold one path.
const POINTER_LIMIT: u64 = 64 * 1024;

/// The path a one-line file holds after `prefix`, read from `folder`.
pub(crate) fn pointed_path(file: &Path, prefix: &str, folder: &Path) -> Option<PathBuf> {
    let text = read_whole(file, POINTER_LIMIT)?;
    let text = text.strip_prefix(prefix.as_bytes())?;
    // `git` drops every line end here, and reads no further than a zero.
    let last = text
        .iter()
        .rposition(|byte| !matches!(byte, b'\n' | b'\r'))?;
    let path = text.get(..=last).filter(|path| !path.contains(&0))?;
    Some(folder.join(printed_path(path)?))
}

/// One path `git rev-parse` prints about `place`; `None` when `git` has none to print.
pub(crate) fn rev_parse_path(
    place: &Place,
    environment: &Environment,
    options: &[impl AsRef<OsStr>],
) -> Result<Option<PathBuf>, HardeningError> {
    let collect = |stdout| read_up_to(stdout, POINTER_LIMIT);
    let mut args = vec![OsStr::new("rev-parse")];
    args.extend(options.iter().map(AsRef::as_ref));
    let read = pre_read(place, environment, &args, collect)?;
    Ok(read
        .filter(|read| read.code == 0)
        .and_then(|read| printed_path(read.output.strip_suffix(b"\n")?))
        .map(|path| place.path().join(path)))
}

/// The nearest `.git` at or above a folder.
struct NearestDotGit {
    git_dir: PathBuf,
    /// Every path looked at on the way.
    consulted: Vec<PathBuf>,
    /// `git` takes this one or refuses to run at all: it is a repository in a folder of its own, and
    /// no folder on the way holds the `HEAD` that could make it a repository itself.
    is_the_only_one: bool,
}

/// `folder` is a real path, so that what lies above it is what `git` looks through.
fn nearest_dot_git(folder: &Path) -> Option<NearestDotGit> {
    let mut consulted = Vec::new();
    let mut may_be_another = false;
    for above in folder.ancestors() {
        let dot_git = above.join(".git");
        consulted.push(dot_git.clone());
        let (git_dir, is_folder) = match fs::metadata(&dot_git) {
            Ok(found) if found.is_dir() => (dot_git, true),
            Ok(_) => (pointed_path(&dot_git, "gitdir: ", above)?, false),
            Err(error) => {
                let head = above.join("HEAD");
                may_be_another |= error.kind() != std::io::ErrorKind::NotFound
                    || [&dot_git, &head]
                        .map(fs::symlink_metadata)
                        .iter()
                        .any(Result::is_ok);
                consulted.push(head);
                continue;
            }
        };
        return Some(NearestDotGit {
            is_the_only_one: is_folder && !may_be_another && is_surely_a_repository(&git_dir),
            git_dir,
            consulted,
        });
    }
    None
}

/// Whether nothing at or above `folder` could make `git` find a repository from there: no `.git`, and
/// no `HEAD`, which every repository in a folder of its own holds. False says nothing.
pub(crate) fn is_surely_in_none(folder: &Path) -> bool {
    let is_absent = |path: PathBuf| {
        fs::symlink_metadata(path).is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound)
    };
    let holds_none = |folder: PathBuf| {
        folder
            .ancestors()
            .all(|above| is_absent(above.join(".git")) && is_absent(above.join("HEAD")))
    };
    // Windows trims a name such as `notes.` where a program does not ask it not to, so `git` may
    // look in the folder `notes` beside it.
    let is_kept_long = |folder: &Path| {
        let given = git_folder(folder);
        matches!(given.components().next(), Some(Component::Prefix(prefix)) if prefix.kind().is_verbatim())
    };
    // `git` looks above the real folder; the one named is looked at as well, to be sure.
    [fs::canonicalize(folder), std::path::absolute(folder)]
        .into_iter()
        .all(|folder| folder.is_ok_and(|folder| !is_kept_long(&folder) && holds_none(folder)))
}

fn is_same_folder(one: &Path, other: &Path) -> bool {
    matches!((fs::canonicalize(one), fs::canonicalize(other)), (Ok(one), Ok(other)) if one == other)
}

impl RepositoryFiles {
    /// `None` where `git` finds no repository.
    pub(crate) fn locate(
        place: &Place,
        environment: &Environment,
    ) -> Result<Option<Self>, HardeningError> {
        // Before anything is found: a folder that leads elsewhere meanwhile is then another one.
        let led_to = fs::canonicalize(place.path()).ok();
        if let Place::Around(_) = place {
            let nearest = led_to.as_deref().and_then(nearest_dot_git);
            if let Some(nearest) = nearest.as_ref().filter(|nearest| nearest.is_the_only_one) {
                let consulted = nearest.consulted.clone();
                let git_dir = nearest.git_dir.clone();
                return Ok(Some(Self::at(place, led_to, git_dir, consulted)));
            }
            let Some(git_dir) = rev_parse_path(place, environment, &["--absolute-git-dir"])? else {
                return Ok(None);
            };
            let mut files = match nearest {
                Some(nearest) if is_same_folder(&git_dir, &nearest.git_dir) => {
                    Self::at(place, led_to, git_dir, nearest.consulted)
                }
                _ => Self {
                    explained: false,
                    ..Self::at(place, led_to, git_dir, Vec::new())
                },
            };
            files.explained &= !files.is_split_for_unknown_reasons();
            return Ok(Some(files));
        }
        if let Place::Named(..) = place {
            let git_dir = rev_parse_path(place, environment, &["--absolute-git-dir"])?;
            return Ok(git_dir.map(|git_dir| {
                let mut files = Self::at(place, led_to, git_dir, Vec::new());
                files.explained = !files.is_split_for_unknown_reasons();
                files
            }));
        }
        let (named, consulted) = match place {
            Place::CheckedOut(folder) => {
                let dot_git = folder.join(".git");
                let named = if dot_git.is_dir() {
                    Some(dot_git.clone())
                } else {
                    pointed_path(&dot_git, "gitdir: ", folder)
                };
                (named, vec![dot_git])
            }
            _ => (Some(place.path().to_path_buf()), Vec::new()),
        };
        let git_dir = match named {
            Some(git_dir) if is_surely_a_repository(&git_dir) => Some(git_dir),
            // Reads no config, so a config that cannot be read is an error later, not "none".
            _ => {
                let folder = git_folder(place.path());
                let asked = match place {
                    Place::CheckedOut(_) => OsStr::new(".git"),
                    _ => folder.as_os_str(),
                };
                let options = [OsStr::new("--resolve-git-dir"), asked];
                rev_parse_path(place, environment, &options)?
            }
        };
        Ok(git_dir.map(|git_dir| {
            let mut files = Self::at(place, led_to, git_dir, consulted);
            files.explained = !files.is_split_for_unknown_reasons();
            files
        }))
    }

    /// `led_to` is where the folder of `place` led before `git_dir` was found.
    fn at(
        place: &Place,
        led_to: Option<PathBuf>,
        git_dir: PathBuf,
        consulted: Vec<PathBuf>,
    ) -> Self {
        let folder = place.path().to_path_buf();
        let common_dir = pointed_path(&git_dir.join("commondir"), "", &git_dir)
            .unwrap_or_else(|| git_dir.clone());
        // The search ends at the one that counts.
        let dot_git = consulted.last().cloned();
        let found_by = Watched::now(consulted.into_iter().chain([
            git_dir.clone(),
            git_dir.join("commondir"),
            git_dir.join("HEAD"),
            common_dir.join("objects"),
            common_dir.join("refs"),
        ]));
        Self {
            git_dir,
            common_dir,
            dot_git,
            asked_from: (folder, led_to),
            found_by,
            explained: true,
        }
    }

    /// Whether the folder names another one for what its worktrees share, in a way not followed
    /// here.
    fn is_split_for_unknown_reasons(&self) -> bool {
        self.git_dir == self.common_dir
            && fs::symlink_metadata(self.git_dir.join("commondir")).is_ok()
    }

    /// What the config says now, which decides what it names when it includes no other file. `None`
    /// where only `git` can read it.
    pub(crate) fn config_texts(&self) -> Option<ConfigTexts> {
        let [shared, own] = self.config_files();
        self.explained.then_some(())?;
        Some(ConfigTexts([
            read_whole(&shared, CONFIG_LIMIT)?,
            read_whole(&own, CONFIG_LIMIT)?,
        ]))
    }

    /// Whether the index shows that it records no other repository. False says nothing, and the
    /// config has to be one that includes no file, which could name another kind of object.
    pub(crate) fn index_records_no_repository(&self) -> bool {
        self.config_texts().is_some_and(|texts| texts.name_sha1())
            && read_whole(&self.git_dir.join("index"), INDEX_LIMIT)
                .is_some_and(|index| read_index(&index).is_some_and(|it| !it.records_a_repository))
    }

    /// See [`crate::text_files`]. Looked at before every run: none of these files is stamped.
    pub(crate) fn refuse_unbounded_texts(
        &self,
        place: &Place,
        environment: &Environment,
        named: &NamedTexts,
    ) -> Result<(), HardeningError> {
        refuse_unbounded(&self.git_dir, &self.shared_dir(place, environment)?, named)
    }

    /// The folder `git` keeps what every working tree shares in, asked of `git` where this crate
    /// cannot tell.
    fn shared_dir(
        &self,
        place: &Place,
        environment: &Environment,
    ) -> Result<PathBuf, HardeningError> {
        let asked = if self.explained {
            None
        } else {
            rev_parse_path(place, environment, &["--git-common-dir"])?
        };
        Ok(asked.unwrap_or_else(|| self.common_dir.clone()))
    }

    /// The file that names the commits a shallow clone cuts the history at.
    pub(crate) fn shallow_file(
        &self,
        place: &Place,
        environment: &Environment,
    ) -> Result<PathBuf, HardeningError> {
        Ok(self.shared_dir(place, environment)?.join("shallow"))
    }

    pub(crate) fn may_be_kept(&self) -> bool {
        self.explained
    }

    pub(crate) fn is_still_here(&self) -> bool {
        let (folder, led_to) = &self.asked_from;
        led_to.is_some() && fs::canonicalize(folder).ok() == *led_to && self.found_by.is_unchanged()
    }

    /// The files that decide what the config says, as they are now. Included files are not among
    /// them: what a config that includes any names is never kept.
    pub(crate) fn config_stamps(&self) -> Watched {
        Watched::now(self.config_files())
    }

    /// `git` reads the second only when the first asks for it.
    pub(crate) fn config_files(&self) -> [PathBuf; 2] {
        [
            self.common_dir.join("config"),
            self.git_dir.join("config.worktree"),
        ]
    }

    /// Those, and the file that lists the repositories recorded in this one.
    pub(crate) fn config_and_index_stamps(&self) -> Watched {
        Watched::now(
            self.config_files()
                .into_iter()
                .chain([self.git_dir.join("index")]),
        )
    }

    /// `name` in the folder that every working tree shares.
    pub(crate) fn shared_file(&self, name: &str) -> PathBuf {
        self.common_dir.join(name)
    }

    /// `None` where only `git` can tell which folder is shared.
    pub(crate) fn checkout_folders(&self) -> Option<CheckoutFolders> {
        (!self.is_split_for_unknown_reasons()).then(|| CheckoutFolders {
            git_dir: self.git_dir.clone(),
            common_dir: self.common_dir.clone(),
            dot_git: self.dot_git.clone(),
        })
    }

    pub(crate) fn git_dir(&self) -> &Path {
        &self.git_dir
    }

    /// Where `git` keeps the repositories of submodules, checked out or not.
    pub(crate) fn module_folders(&self) -> Vec<PathBuf> {
        let mut folders = vec![self.git_dir.join("modules")];
        if self.common_dir != self.git_dir {
            folders.push(self.common_dir.join("modules"));
        }
        folders
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// On a file system that keeps coarse times a file can change twice under one stamp.
    #[test]
    fn a_file_written_just_now_is_not_settled() {
        let folder = tempfile::tempdir().expect("folder");
        let file = folder.path().join("config");
        fs::write(&file, "").expect("file");
        let watched = || Watched::now([file.clone(), folder.path().join("absent")]);
        assert!(!watched().is_settled());

        let at = |time: SystemTime| {
            let open = fs::File::options().append(true).open(&file);
            open.and_then(|open| open.set_modified(time)).expect("time");
        };
        at(SystemTime::now() - Duration::from_secs(60));
        assert!(watched().is_settled());
        at(SystemTime::now() + Duration::from_secs(60));
        assert!(!watched().is_settled(), "a time to come says nothing");
    }

    /// `git` reads a `commondir` up to a zero, so it finds a config where this crate finds none.
    #[test]
    fn a_shared_folder_named_in_a_way_only_git_reads_is_never_taken_as_read() {
        let folder = tempfile::tempdir().expect("folder");
        let done = std::process::Command::new("git")
            .args(["init", "-q"])
            .current_dir(folder.path())
            .status();
        assert!(done.expect("git").success());
        let git_dir = folder.path().join(".git");
        let environment: Vec<_> = std::env::vars_os().collect();
        let files = || {
            RepositoryFiles::locate(&Place::GitDir(git_dir.clone()), &environment)
                .expect("git answers")
                .expect("a repository")
        };
        assert!(files().may_be_kept() && files().config_texts().is_some());
        fs::write(git_dir.join("commondir"), b".\0elsewhere").expect("commondir");
        assert!(!files().may_be_kept() && files().config_texts().is_none());
    }

    /// A clone can bring a folder that is a repository without a `.git`, with a config of its own.
    /// `git` runs in that one or refuses it, so the one around it is never read in its place.
    #[test]
    fn a_folder_that_is_a_repository_itself_is_not_taken_for_a_part_of_the_one_around_it() {
        let folder = tempfile::tempdir().expect("folder");
        let brought = folder.path().join("brought");
        for place in [&["init", "-q"][..], &["init", "-q", "--bare", "brought"]] {
            let done = std::process::Command::new("git")
                .args(place)
                .current_dir(folder.path())
                .status();
            assert!(done.expect("git").success());
        }
        let environment: Vec<_> = std::env::vars_os().collect();
        let around = |place: &Path| {
            let found = RepositoryFiles::locate(&Place::Around(place.to_path_buf()), &environment);
            let outer = folder.path().join(".git");
            let found = found.expect("git answers");
            found.is_some_and(|files| is_same_folder(files.git_dir(), &outer))
        };
        assert!(around(folder.path()));
        assert!(!around(&brought) && !around(&brought.join("refs")));
        fs::remove_file(brought.join("HEAD")).expect("HEAD");
        assert!(around(&brought), "an ordinary folder is a part of it");
    }

    /// `git` looks past a `.git` that is no repository to it, to the one around it. What is asked
    /// here without `git` comes to the same folder, whether the `.git` was so from the start or
    /// became so after it was looked at.
    #[test]
    fn a_git_folder_that_git_looks_past_is_looked_past_here() {
        type Change<'a> = (&'a str, &'a dyn Fn(&Path));
        #[cfg(unix)]
        use std::os::unix::fs::symlink as link;
        #[cfg(windows)]
        use std::os::windows::fs::symlink_file as link;
        #[cfg(unix)]
        let may_enter = |folder: &Path, may: bool| {
            use std::os::unix::fs::PermissionsExt;
            let mode = if may { 0o755 } else { 0 };
            fs::set_permissions(folder, fs::Permissions::from_mode(mode)).expect("mode");
        };
        let changes: &[Change<'_>] = &[
            ("nothing", &|_| {}),
            ("a HEAD that leads elsewhere", &|git_dir| {
                fs::rename(git_dir.join("HEAD"), git_dir.join("where")).expect("rename");
                link("where", git_dir.join("HEAD")).expect("link");
            }),
            ("a HEAD that leads to a name", &|git_dir| {
                fs::remove_file(git_dir.join("HEAD")).expect("remove");
                link("refs/heads/main", git_dir.join("HEAD")).expect("link");
            }),
            ("another text in HEAD", &|git_dir| {
                fs::write(git_dir.join("HEAD"), "ref: elsewhere\n").expect("HEAD");
            }),
            ("no folder of names", &|git_dir| {
                fs::remove_dir_all(git_dir.join("refs")).expect("remove");
            }),
            #[cfg(unix)]
            ("a folder of names nobody may enter", &|git_dir| {
                may_enter(&git_dir.join("refs"), false);
            }),
        ];
        let environment: Vec<_> = std::env::vars_os().collect();
        for &(change, changed) in changes {
            let folder = tempfile::tempdir().expect("folder");
            let inner = folder.path().join("inner");
            for place in ["", "inner"] {
                let made = std::process::Command::new("git")
                    .args(["init", "-q", "-b", "main"])
                    .arg(folder.path().join(place))
                    .status();
                assert!(made.expect("git").success());
            }
            let found = || {
                let files = RepositoryFiles::locate(&Place::Around(inner.clone()), &environment);
                files.expect("git answers").expect("a repository")
            };
            let before = found();
            changed(&inner.join(".git"));
            let gits = std::process::Command::new("git")
                .args(["rev-parse", "--absolute-git-dir"])
                .current_dir(&inner)
                .output();
            let gits = String::from_utf8(gits.expect("git").stdout).expect("text");
            let gits = Path::new(gits.trim_end());
            assert!(is_same_folder(found().git_dir(), gits), "{change}");
            assert!(
                !before.is_still_here() || is_same_folder(before.git_dir(), gits),
                "{change}, later"
            );
            // So that the folder can be removed.
            #[cfg(unix)]
            if inner.join(".git/refs").exists() {
                may_enter(&inner.join(".git/refs"), true);
            }
        }
    }

    /// The folder can lead elsewhere by the time `git` has answered. What was found is then about
    /// where it led before, and never stands for where it leads now.
    #[cfg(unix)]
    #[test]
    fn a_folder_that_leads_elsewhere_once_git_answered_is_not_still_here() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let base = tempfile::tempdir().expect("folder");
        let root = fs::canonicalize(base.path()).expect("folder");
        let (link, bin) = (root.join("link"), root.join("bin"));
        for name in ["first", "second"] {
            // A `.git` that is a file is one only `git` can tell about.
            let made = std::process::Command::new("git")
                .args(["init", "-q", "--separate-git-dir"])
                .args([root.join(format!("{name}.git")), root.join(name)])
                .status();
            assert!(made.expect("git").success());
        }
        fs::create_dir(&bin).expect("bin");
        let program = bin.join("git");
        let moves_the_link = format!(
            "#!/bin/sh\n/bin/ln -sfn '{root}/second' '{root}/link'\necho '{root}/first.git'\n",
            root = root.display()
        );
        fs::write(&program, moves_the_link).expect("program");
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).expect("mode");
        // The first start of a new program can take longer than a pre-read may.
        let started = std::process::Command::new(&program).status();
        assert!(started.expect("program").success());
        let lead_to_first = || {
            fs::remove_file(&link).expect("unlink");
            symlink(root.join("first"), &link).expect("link");
        };

        lead_to_first();
        let environment = [("PATH".into(), bin.into_os_string())];
        let files = RepositoryFiles::locate(&Place::Around(link.clone()), &environment)
            .expect("git answers")
            .expect("a repository");
        assert_eq!(files.git_dir(), root.join("first.git"));
        assert!(!files.is_still_here(), "the folder leads to another one");
        lead_to_first();
        assert!(files.is_still_here(), "it leads there again");
    }

    /// Asked of the files on every state of the folder, against what `git` says of it.
    #[test]
    fn a_folder_is_surely_in_no_repository_only_where_git_finds_none() {
        #[cfg(unix)]
        use std::os::unix::fs::symlink as link;
        #[cfg(windows)]
        use std::os::windows::fs::symlink_dir as link;
        let base = tempfile::tempdir().expect("folder");
        let root = fs::canonicalize(base.path()).expect("folder");
        let vault = root.join("vault/notes");
        fs::create_dir_all(&vault).expect("folder");
        let init = |arguments: &[&str]| {
            let made = std::process::Command::new("git")
                .args(["init", "-q"])
                .args(arguments)
                .current_dir(&root)
                .status();
            assert!(made.expect("git").success());
        };
        let git_finds_none = |folder: &Path| {
            let asked = std::process::Command::new("git")
                .args(["rev-parse", "--absolute-git-dir"])
                .current_dir(folder)
                .output();
            !asked.expect("git").status.success()
        };
        assert!(is_surely_in_none(&vault) && git_finds_none(&vault));
        assert!(!is_surely_in_none(&root.join("gone")), "no folder at all");

        init(&["."]);
        assert!(!is_surely_in_none(&vault) && !git_finds_none(&vault));
        fs::remove_dir_all(root.join(".git")).expect("remove");
        assert!(is_surely_in_none(&vault), "it is looked for again");

        init(&["--separate-git-dir", "elsewhere", "vault"]);
        assert!(!is_surely_in_none(&vault), "a file names it");
        fs::remove_file(root.join("vault/.git")).expect("remove");

        init(&["--bare", "bare"]);
        let inside = root.join("bare/refs");
        assert!(!is_surely_in_none(&inside) && !git_finds_none(&inside));
        link(&inside, root.join("vault/leads")).expect("link");
        assert!(!is_surely_in_none(&root.join("vault/leads")));

        link(root.join("nowhere"), root.join("vault/.git")).expect("link");
        assert!(!is_surely_in_none(&vault), "a name that leads nowhere");
    }

    #[cfg(windows)]
    #[test]
    fn a_folder_windows_would_name_otherwise_is_left_to_git() {
        let base = tempfile::tempdir().expect("folder");
        let root = fs::canonicalize(base.path()).expect("folder");
        for name in ["notes", "notes."] {
            fs::create_dir(root.join(name)).expect("folder");
        }
        assert!(is_surely_in_none(&root.join("notes")));
        assert!(!is_surely_in_none(&root.join("notes.")));
    }

    /// Some versions of `git` look past such a `.git`, so its answer does not rule one out.
    #[cfg(unix)]
    #[test]
    fn a_pipe_where_a_path_would_be_written_is_not_waited_on() {
        let folder = tempfile::tempdir().expect("folder");
        let pipe = folder.path().join(".git");
        let made = std::process::Command::new("mkfifo").arg(&pipe).status();
        assert!(made.expect("mkfifo").success());
        let (send, receive) = std::sync::mpsc::channel();
        std::thread::spawn(move || send.send(nearest_dot_git(folder.path()).is_none()));
        assert_eq!(receive.recv_timeout(Duration::from_secs(10)), Ok(true));
    }
}
