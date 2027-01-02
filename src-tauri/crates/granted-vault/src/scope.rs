use super::grants::{self, Standing};
use atlas_contract::coded_error::coded;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

use ::confined_files::NamesOnDisk;

use super::granted::GrantedVault;

pub fn normalize_relative_path(relative_path: &str) -> Result<PathBuf, String> {
    let mut out = PathBuf::new();
    for component in Path::new(relative_path).components() {
        match component {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::Prefix(_) | Component::RootDir | Component::ParentDir => {
                return Err("relative path must stay inside the selected vault".into());
            }
        }
    }
    Ok(out)
}

pub(super) fn resolve_inside(root_path: &str, relative_path: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(root_path);
    let relative = normalize_relative_path(relative_path)?;
    Ok(root.join(relative))
}

/// The renderer chooses this argument; with an XSS it would choose the home directory. Only a
/// root the user actually granted (picker, app container, restored prior choice) may be operated
/// on, and every other path answers `vault-root-not-granted` alone, whether it exists or not.
pub(crate) fn canonical_root(root_path: &str) -> Result<PathBuf, String> {
    granted_vault_folder(root_path).map_err(|refused| refused.said("vault-root-not-granted"))
}

/// The granted vault `vault_path` names, resolved: Git runs in it, and its relative pathspecs cannot
/// reach outside. The path comes from the page; each refusal has its code.
pub(crate) fn validate_vault_dir(vault_path: &str) -> Result<PathBuf, String> {
    if vault_path.trim().is_empty() {
        return Err(coded("vault-path-empty", ""));
    }
    granted_vault_folder(vault_path).map_err(|refused| match refused {
        FolderRefused::Unread | FolderRefused::NotGranted => coded("vault-root-not-granted", ""),
        // The person chose this folder, so the disk may be asked whether it is still there.
        FolderRefused::Unresolved(_) if fs::metadata(vault_path).is_err() => {
            coded("vault-path-missing", "")
        }
        FolderRefused::Unresolved(error) => coded("vault-path-unresolvable", error),
        FolderRefused::NotAFolder => coded("vault-path-not-a-folder", ""),
    })
}

/// [`canonical_root`], with each refusal told apart.
pub(super) fn granted_vault_folder(root_path: &str) -> Result<PathBuf, FolderRefused> {
    granted_folder(root_path, grants::vault_standing)
}

/// Why a folder the page named was not opened.
#[derive(Debug)]
pub(super) enum FolderRefused {
    /// The grants are not read yet.
    Unread,
    NotGranted,
    /// It is one the person chose, and the system gives none.
    Unresolved(io::Error),
    NotAFolder,
}

impl FolderRefused {
    /// The text the older commands fail with, `ungranted` being the word of the grant asked.
    fn said(self, ungranted: &str) -> String {
        match self {
            Self::Unread | Self::NotGranted => ungranted.into(),
            Self::Unresolved(error) => error.to_string(),
            Self::NotAFolder => "vault root must be a directory".into(),
        }
    }
}

/// Whether the disk may be asked about a path read from a file or named by the page. A relative one names no place, and
/// asking about a share or a device makes the computer call another one, with the person's sign-in,
/// so a share waits until the person chose a folder on its host, and a device for a grant. So does a
/// path that a link on it leads there. O(1), and on Windows O(its names), each asked as itself.
pub fn may_look_at(path: &Path) -> bool {
    way_to(path) == Way::Open
}

/// What stands between the disk and a path.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Way {
    /// The disk may be asked.
    Open,
    /// The path itself names no place, or one that waits for the person's choice.
    Elsewhere,
    /// A link on it leads to such a place.
    LedAway,
    /// The disk does not say what one of its names is, so that one may be such a link.
    Untold,
}

/// As many as Linux follows before it takes them for a circle.
const LINKS_FOLLOWED_MAX: u8 = 40;

pub(crate) fn way_to(path: &Path) -> Way {
    way_past(path, Followed::default())
}

/// The links followed so far on the way to a path.
#[derive(Debug, Clone, Copy, Default)]
struct Followed {
    links: u8,
    /// One of them named its target from a drive on. After a junction of that kind Windows takes the
    /// `..` of a later link from the junction's own place, and after a symbolic link from its target.
    from_a_drive: bool,
}

/// [`way_to`], after the links `followed`.
fn way_past(path: &Path, followed: Followed) -> Way {
    use std::path::Prefix;
    let by_its_text = |may_be_asked| {
        if may_be_asked {
            Way::Open
        } else {
            Way::Elsewhere
        }
    };
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return by_its_text(path.is_absolute());
    };
    match prefix.kind() {
        // Windows takes a name and the `..` after it out of the one spelling and not of the other.
        Prefix::VerbatimDisk(_) if path.components().any(|part| part == Component::ParentDir) => {
            Way::Elsewhere
        }
        Prefix::Disk(_) | Prefix::VerbatimDisk(_) if path.is_absolute() => {
            way_past_links(&confined_files::verbatim_path(path), followed)
        }
        Prefix::Disk(_) | Prefix::VerbatimDisk(_) => Way::Elsewhere,
        // By its host alone: the picker may spell a folder in other letters than the disk does.
        Prefix::UNC(host, _) | Prefix::VerbatimUNC(host, _) => {
            by_its_text(grants::holds_a_folder_on(host))
        }
        _ => by_its_text(grants::is_source_granted(path)),
    }
}

/// What a name is, asked as itself.
enum Named {
    Missing,
    There { is_a_link: bool },
    Untold,
}

fn ask_by_name(at: &Path) -> Named {
    match fs::symlink_metadata(at) {
        Ok(itself) => Named::There {
            is_a_link: itself.is_symlink(),
        },
        Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied => Named::Untold,
        // The disk may also give no answer, and then it gives none for what is below.
        Err(_) => Named::Missing,
    }
}

/// Follows the links on `path`, a drive's path as the disk takes it, by their text.
fn way_past_links(path: &Path, followed: Followed) -> Way {
    let mut at = PathBuf::new();
    let mut parts = path.components();
    while let Some(part) = parts.next() {
        let above = at.clone();
        at.push(part);
        let Component::Normal(name) = part else {
            continue;
        };
        let mut named = ask_by_name(&at);
        // Win32 cuts these off before it asks the disk, so either name may be the one that is opened.
        let name = name.to_string_lossy();
        let cut = name.trim_end_matches(['.', ' ']);
        if cut.len() < name.len() && !cut.is_empty() {
            let by_win32 = above.join(cut);
            match (&named, ask_by_name(&by_win32)) {
                (_, Named::Missing) => {}
                (Named::Missing, other) => {
                    named = other;
                    at = by_win32;
                }
                _ => return Way::LedAway,
            }
        }
        match named {
            Named::Missing => return Way::Open,
            Named::Untold => return Way::Untold,
            Named::There { is_a_link: false } => continue,
            Named::There { is_a_link: true } => {}
        }
        let Ok(target) = fs::read_link(&at) else {
            return Way::Untold;
        };
        if is_a_disk_of_this_computer(&target) {
            continue;
        }
        at.pop();
        let is_plain = has_one_reading(&target, followed);
        if followed.links == LINKS_FOLLOWED_MAX || !is_plain {
            return Way::LedAway;
        }
        let followed = Followed {
            links: followed.links + 1,
            from_a_drive: followed.from_a_drive || target.is_absolute(),
        };
        return match way_past(&at.join(target).join(parts.as_path()), followed) {
            Way::Elsewhere => Way::LedAway,
            way => way,
        };
    }
    Way::Open
}

/// Whether every Windows takes the `..` of a link's target the same way: only those it begins with, which
/// climb from where the link stands, and none after a link that left its drive's path.
fn has_one_reading(target: &Path, followed: Followed) -> bool {
    let climbs = |part: &Component<'_>| matches!(part, Component::ParentDir | Component::CurDir);
    let mut rest = target.components().skip_while(climbs);
    let begins_with_one = target.components().next() == Some(Component::ParentDir);
    let climbs_later = rest.any(|part| part == Component::ParentDir);
    let climbs_after_a_drive = begins_with_one && followed.from_a_drive;
    !climbs_later && !climbs_after_a_drive
}

/// A disk mounted in a folder, which the junction there names by its own name and nothing after it.
fn is_a_disk_of_this_computer(target: &Path) -> bool {
    use std::path::Prefix;
    let mut parts = target.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return false;
    };
    let Prefix::Verbatim(named) = prefix.kind() else {
        return false;
    };
    let named = named.to_string_lossy().to_ascii_lowercase();
    named.starts_with("volume{") && parts.all(|part| part == Component::RootDir)
}

/// Like `canonical_root`, but also admits the repository a granted vault lives in, for
/// project-source inspection and document discovery.
pub(crate) fn canonical_source_root(root_path: &str) -> Result<PathBuf, String> {
    granted_folder(root_path, grants::source_standing)
        .map_err(|refused| refused.said("source-root-not-granted"))
}

/// The real path of `root_path` once `standing` says it is granted, refused by its grant before the disk
/// says anything about a path outside every grant: whether it exists, or is a file. A path spelled
/// inside a folder the person chose, with no `..` to climb out, keeps its own failure: a granted
/// folder deleted since, or a recorded one missing at launch (`grants::is_recorded_missing`). Any
/// other spelling (a link, `/tmp` for `/private/tmp`) is judged where it leads, once the disk may be
/// asked ([`may_look_at`]).
fn granted_folder(
    root_path: &str,
    standing: fn(&Path) -> Standing,
) -> Result<PathBuf, FolderRefused> {
    let ungranted = |path: &Path| match standing(path) {
        Standing::Granted => None,
        Standing::Unread => Some(FolderRefused::Unread),
        Standing::NotGranted => Some(FolderRefused::NotGranted),
    };
    let named = Path::new(root_path);
    let spelled_inside_a_choice = named.is_absolute()
        && !named
            .components()
            .any(|part| matches!(part, Component::ParentDir))
        && (ungranted(named).is_none() || grants::is_recorded_missing(named));
    // A link inside a chosen folder may still lead to another computer.
    let may_be_asked = match way_to(named) {
        Way::Open => true,
        Way::LedAway => false,
        Way::Elsewhere | Way::Untold => spelled_inside_a_choice,
    };
    if !may_be_asked {
        return Err(ungranted(named).unwrap_or(FolderRefused::NotGranted));
    }
    let root = match confined_files::verbatim::canonicalize(named) {
        Ok(root) => root,
        Err(error) if spelled_inside_a_choice => return Err(FolderRefused::Unresolved(error)),
        Err(_) => return Err(ungranted(named).unwrap_or(FolderRefused::NotGranted)),
    };
    if let Some(refused) = ungranted(&root) {
        return Err(refused);
    }
    let metadata = fs::metadata(&root).map_err(FolderRefused::Unresolved)?;
    if !metadata.is_dir() {
        return Err(FolderRefused::NotAFolder);
    }
    Ok(root)
}

/// Blocks only named positions: filesystem root, the home directory itself, `/Users`,
/// OS and app directories, and bundles. The vault root becomes the agent's working
/// folder, so session checks reuse this one gate; size heuristics are omitted.
fn is_bundle_directory(root: &Path) -> bool {
    const BUNDLE_EXTENSIONS: &[&str] = &[
        "app",
        "bundle",
        "framework",
        "kext",
        "plugin",
        "prefpane",
        "qlgenerator",
        "saver",
        "wdgt",
        "xpc",
        "appex",
        "component",
        "mdimporter",
    ];
    root.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .is_some_and(|e| BUNDLE_EXTENSIONS.contains(&e.as_str()))
}

pub fn vault_root_rejection(root: &Path) -> Option<&'static str> {
    #[cfg(target_os = "macos")]
    const SYSTEM_DIRS: &[&str] = &[
        "/Applications",
        "/System",
        "/System/Volumes",
        "/System/Volumes/Data",
        // The no-symlink view of `/`: a directory of its own whose children are the root's.
        "/.nofollow",
        "/Library",
        "/Users",
        "/Volumes",
        "/private",
        "/usr",
        "/bin",
        "/sbin",
        "/opt",
    ];
    #[cfg(target_os = "linux")]
    const SYSTEM_DIRS: &[&str] = &[
        "/home", "/usr", "/bin", "/sbin", "/etc", "/var", "/opt", "/boot", "/proc", "/sys", "/dev",
    ];
    #[cfg(windows)]
    const SYSTEM_DIRS: &[&str] = &[
        "C:\\Windows",
        "C:\\Program Files",
        "C:\\Program Files (x86)",
        "C:\\Users",
        "C:\\ProgramData",
    ];
    #[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
    const SYSTEM_DIRS: &[&str] = &[];

    // No parent means a filesystem root; callers canonicalize so a symlink cannot route around it.
    if root.parent().is_none() {
        return Some("filesystem-root");
    }

    // A macOS `.app` is a directory; `open` on it launches the program, and its inside
    // is never a documents or agent working folder.
    if is_bundle_directory(root) {
        return Some("bundle-directory");
    }

    let home = machine_calls::home::home_folder()
        .and_then(|p| confined_files::verbatim::canonicalize(p).ok());
    let root_directory = DirectoryIdentity::of(root);
    if home
        .as_deref()
        .is_some_and(|home| root_directory.is_named(home))
    {
        return Some("home-directory");
    }

    // Only that exact directory; places inside it can be valid.
    if SYSTEM_DIRS
        .iter()
        .any(|dir| root_directory.is_named(Path::new(dir)))
    {
        return Some("system-directory");
    }

    None
}

/// A root compared with named positions as a directory, not a string. A macOS firmlink
/// such as `/System/Volumes/Data/Users` is `/Users` with the same device and inode, and a
/// Windows canonical path carries a `\\?\` prefix the named positions do not.
struct DirectoryIdentity<'a> {
    path: &'a Path,
    #[cfg(unix)]
    device_inode: Option<(u64, u64)>,
}

impl<'a> DirectoryIdentity<'a> {
    fn of(path: &'a Path) -> Self {
        Self {
            path,
            #[cfg(unix)]
            device_inode: device_inode(path),
        }
    }

    fn is_named(&self, named: &Path) -> bool {
        if named == self.path {
            return true;
        }
        #[cfg(unix)]
        {
            self.device_inode.is_some() && device_inode(named) == self.device_inode
        }
        #[cfg(not(unix))]
        {
            // A root granted in the plain spelling is the same place (`grants::comparable`).
            confined_files::verbatim::canonicalize(named).is_ok_and(|named| {
                crate::grants::comparable(&named) == crate::grants::comparable(self.path)
            })
        }
    }
}

#[cfg(unix)]
fn device_inode(path: &Path) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    fs::metadata(path).ok().map(|meta| (meta.dev(), meta.ino()))
}

fn ensure_inside_canonical(root_path: &str, path: &Path) -> Result<PathBuf, String> {
    let root = canonical_root(root_path)?;
    let canonical_path =
        confined_files::verbatim::canonicalize(path).map_err(|err| err.to_string())?;
    if !canonical_path.starts_with(&root) {
        return Err("resolved path must stay inside the selected vault".into());
    }
    Ok(canonical_path)
}

/// The file a page names below the folder, whichever Unicode form of its name the disk holds.
pub(super) fn resolve_existing_inside(
    root_path: &str,
    relative_path: &str,
) -> Result<PathBuf, String> {
    if relative_path.is_ascii() {
        return ensure_inside_canonical(root_path, &resolve_inside(root_path, relative_path)?);
    }
    resolve_named_inside(
        root_path,
        &GrantedVault::named(root_path)?.names()?,
        relative_path,
    )
}

/// Opens the file at `real`, a path [`resolve_existing_inside`] gave: a link put anywhere on it since
/// then is refused, not followed.
pub(super) fn open_real_file(real: &Path) -> Result<fs::File, String> {
    #[cfg(unix)]
    let file = {
        use confined_files::directory_handles::{
            FolderOpening, WalkError, open_file_at, open_folder_no_follow,
        };
        let (Some(folder), Some(name)) = (real.parent(), real.file_name()) else {
            return Err("the path names no file".into());
        };
        let folder = open_folder_no_follow(folder, FolderOpening::PassThrough).map_err(
            |error| match error {
                WalkError::Root(error) | WalkError::Folder { error, .. } => error.to_string(),
                WalkError::NotAbsolute | WalkError::UnsupportedComponent => {
                    "the path is not a real one".into()
                }
            },
        )?;
        open_file_at(&folder, name).map_err(|(_, error)| error.to_string())?
    };
    #[cfg(windows)]
    let file = confined_files::open_at_real_path(real).map_err(|error| error.to_string())?;
    #[cfg(not(any(unix, windows)))]
    let file = fs::File::open(real).map_err(|error| error.to_string())?;
    if !file
        .metadata()
        .map_err(|error| error.to_string())?
        .is_file()
    {
        return Err("not a regular file".into());
    }
    Ok(file)
}

/// [`resolve_existing_inside`], with the folder's names listed once for all of a request's files.
pub(super) fn resolve_named_inside(
    root_path: &str,
    names: &NamesOnDisk,
    relative_path: &str,
) -> Result<PathBuf, String> {
    let spelled = names
        .find(&slash_joined(&normalize_relative_path(relative_path)?))
        .map_err(|twice| format!("{NAMED_TWICE}: {}", twice.name))?;
    ensure_inside_canonical(root_path, &resolve_inside(root_path, &spelled)?)
}

/// A normalised path with `/` between its parts. A `\` left in a part is a letter of the name, as
/// macOS and Linux allow, and never a folder's end.
fn slash_joined(relative: &Path) -> String {
    let parts: Vec<_> = relative.iter().map(|part| part.to_string_lossy()).collect();
    parts.join("/")
}

/// Two files of the folder have the name, so none was opened; the detail is the name.
const NAMED_TWICE: &str = "source-named-twice";

#[cfg(not(unix))]
pub(super) fn resolve_write_target_inside(
    root_path: &str,
    relative_path: &str,
) -> Result<PathBuf, String> {
    let path = resolve_inside(root_path, relative_path)?;
    if path.exists() {
        return ensure_inside_canonical(root_path, &path);
    }
    let parent = path
        .parent()
        .ok_or_else(|| "write target must have a parent directory".to_string())?;
    let root = canonical_root(root_path)?;
    let mut ancestor = parent;
    while !ancestor.exists() {
        ancestor = ancestor
            .parent()
            .ok_or_else(|| "write target must stay inside the selected vault".to_string())?;
    }
    let canonical_ancestor =
        confined_files::verbatim::canonicalize(ancestor).map_err(|err| err.to_string())?;
    if !canonical_ancestor.starts_with(&root) {
        return Err("resolved path must stay inside the selected vault".into());
    }
    create_folders_below(&canonical_ancestor, ancestor, parent)?;
    let canonical_parent = ensure_inside_canonical(root_path, parent)?;
    let file_name = path
        .file_name()
        .ok_or_else(|| "write target must include a file name".to_string())?;
    Ok(canonical_parent.join(file_name))
}

/// Makes the folders of `folder` below `ancestor`, the existing folder whose real path is
/// `real_ancestor`, each relative to the handle of the one above it: the ancestor's handle must
/// lead to its real path, and a link or junction at a missing folder's name is refused, so a swap
/// cannot make a folder outside the vault.
#[cfg(windows)]
fn create_folders_below(
    real_ancestor: &Path,
    ancestor: &Path,
    folder: &Path,
) -> Result<(), String> {
    use ::confined_files::HeldFolder;
    let missing = folder
        .strip_prefix(ancestor)
        .map_err(|_| "write target must stay inside the selected vault".to_string())?;
    let mut held = HeldFolder::open(real_ancestor).map_err(held_refusal)?;
    for part in missing.components() {
        let Component::Normal(name) = part else {
            return Err("write target must stay inside the selected vault".into());
        };
        held = held.open_or_create_child(name).map_err(held_refusal)?;
    }
    Ok(())
}

/// A held folder's refusal as the words every vault write answers with.
#[cfg(windows)]
pub(super) fn held_refusal(error: ::confined_files::HeldFolderError) -> String {
    match error {
        ::confined_files::HeldFolderError::Elsewhere { .. } => {
            "resolved path must stay inside the selected vault".to_string()
        }
        ::confined_files::HeldFolderError::Io(error) => error.to_string(),
    }
}

/// The folder of `target`, a real path from [`resolve_write_target_inside`], held open and checked
/// on its handle, with the name to write in it. Every Windows write of a vault or library file
/// goes through it, so a junction swapped in after the path was resolved is refused and no file
/// is created by its path.
#[cfg(windows)]
pub(super) fn held_parent(
    target: &Path,
) -> Result<(::confined_files::HeldFolder, &std::ffi::OsStr), String> {
    let (Some(folder), Some(name)) = (target.parent(), target.file_name()) else {
        return Err("write target must include a file name".into());
    };
    let held = ::confined_files::HeldFolder::open(folder).map_err(held_refusal)?;
    Ok((held, name))
}

#[cfg(not(any(unix, windows)))]
fn create_folders_below(_: &Path, _: &Path, folder: &Path) -> Result<(), String> {
    fs::create_dir_all(folder).map_err(|err| err.to_string())
}

/// Every missing folder of `path`, a resolved target inside the vault of `root_path`, made as
/// [`create_folders_below`] makes them, and then the whole of `path` checked inside the vault.
#[cfg(windows)]
pub(super) fn create_directory_inside(root_path: &str, path: &Path) -> Result<(), String> {
    let root = canonical_root(root_path)?;
    let mut ancestor = path;
    while !ancestor.exists() {
        ancestor = ancestor
            .parent()
            .ok_or_else(|| "directory target must stay inside the selected vault".to_string())?;
    }
    let real_ancestor =
        confined_files::verbatim::canonicalize(ancestor).map_err(|err| err.to_string())?;
    if !real_ancestor.starts_with(&root) {
        return Err("resolved path must stay inside the selected vault".into());
    }
    create_folders_below(&real_ancestor, ancestor, path)?;
    ensure_inside_canonical(root_path, path).map(|_| ())
}

pub(super) fn resolve_directory_target_inside(
    root_path: &str,
    relative_path: &str,
) -> Result<PathBuf, String> {
    let path = resolve_inside(root_path, relative_path)?;
    if path.exists() {
        return ensure_inside_canonical(root_path, &path);
    }
    let root = canonical_root(root_path)?;
    let mut ancestor = path
        .parent()
        .ok_or_else(|| "directory target must have a parent directory".to_string())?;
    while !ancestor.exists() {
        ancestor = ancestor
            .parent()
            .ok_or_else(|| "directory target must stay inside the selected vault".to_string())?;
    }
    let canonical_ancestor =
        confined_files::verbatim::canonicalize(ancestor).map_err(|err| err.to_string())?;
    if !canonical_ancestor.starts_with(&root) {
        return Err("resolved path must stay inside the selected vault".into());
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use crate::read::read_vault_text_file;
    #[cfg(unix)]
    use crate::save_over::Over;
    #[cfg(unix)]
    use crate::write::{
        ensure_vault_directory_blocking as ensure_vault_directory,
        remove_vault_entry_blocking as remove_vault_entry,
        vault_path_exists_blocking as vault_path_exists,
        write_vault_text_file_blocking as write_vault_text_file,
    };
    #[cfg(unix)]
    use std::time::UNIX_EPOCH;

    /// Asking Windows about a share signs the person in to its host.
    #[test]
    fn a_share_or_a_relative_path_is_refused_before_the_disk_is_asked() {
        let _scope = grants::EnforcedScope::granting(&[]);
        let share = r"\\localhost\atlas-no-such-share\vault";
        for named in ["no-such-vault", share] {
            let refused = validate_vault_dir(named).unwrap_err();
            assert!(
                refused.starts_with("vault-root-not-granted"),
                "{named}: {refused}"
            );
        }
    }

    #[test]
    fn an_ungranted_path_gets_one_answer_and_a_deleted_vault_its_own() {
        let base = crate::test_folder::TestFolder::canonical("one-answer");
        let (vault, folder) = (base.join("vault"), base.join("folder"));
        fs::create_dir(&vault).unwrap();
        fs::create_dir(&folder).unwrap();
        fs::write(base.join("file"), "x").unwrap();
        fs::write(vault.join("file"), "x").unwrap();
        let _scope = grants::EnforcedScope::granting(std::slice::from_ref(&vault));
        let answer = |path: &Path| validate_vault_dir(&path.to_string_lossy()).unwrap_err();
        for named in [folder, base.join("file"), base.join("missing")] {
            assert_eq!(
                answer(&named),
                "vault-root-not-granted",
                "{}",
                named.display()
            );
        }
        assert_eq!(answer(&vault.join("file")), "vault-path-not-a-folder");
        fs::remove_dir_all(&vault).unwrap();
        assert_eq!(answer(&vault), "vault-path-missing");
    }

    #[test]
    fn validate_vault_dir_rejects_missing_path() {
        let err = validate_vault_dir("/path/does/not/exist/atlas").unwrap_err();
        assert!(!err.is_empty());
    }

    #[test]
    fn normalize_relative_path_accepts_nested_vault_paths() {
        assert_eq!(
            normalize_relative_path("docs/ontology/project.md").unwrap(),
            PathBuf::from("docs/ontology/project.md")
        );
        assert_eq!(
            normalize_relative_path("./docs//ontology").unwrap(),
            PathBuf::from("docs/ontology")
        );
    }

    #[test]
    fn normalize_relative_path_rejects_escape_paths() {
        for path in [
            "../outside.md",
            "docs/../../outside.md",
            "/tmp/outside.md",
            "docs/../outside.md",
        ] {
            let error = normalize_relative_path(path).unwrap_err();
            assert_eq!(error, "relative path must stay inside the selected vault");
        }
    }

    #[test]
    fn resolve_inside_keeps_paths_under_the_selected_root() {
        assert_eq!(
            resolve_inside("/Users/me/vault", "docs/project.md").unwrap(),
            PathBuf::from("/Users/me/vault/docs/project.md")
        );
    }

    /// A page naming a path outside every grant learns nothing of it: not whether it exists, is a
    /// file, or is reached by climbing out of a granted folder.
    #[test]
    fn an_ungranted_path_answers_only_not_granted() {
        let base = crate::test_folder::TestFolder::plain("scope-ungranted");
        let vault = base.join("vault");
        let elsewhere = base.join("elsewhere");
        fs::create_dir_all(&vault).unwrap();
        fs::create_dir_all(&elsewhere).unwrap();
        fs::write(base.join("secret.txt"), "x").unwrap();
        let _scope = grants::EnforcedScope::granting(std::slice::from_ref(&vault));

        for ungranted in [
            elsewhere,
            base.join("missing"),
            base.join("secret.txt"),
            vault.join("..").join("missing"),
            vault.join("..").join("secret.txt"),
        ] {
            let named = ungranted.to_string_lossy();
            assert_eq!(
                canonical_root(&named).unwrap_err(),
                "vault-root-not-granted",
                "{named}"
            );
            assert_eq!(
                canonical_source_root(&named).unwrap_err(),
                "source-root-not-granted",
                "{named}"
            );
        }
    }

    /// The disk would follow the link to find out, and that calls the computer it leads to.
    #[cfg(windows)]
    #[test]
    fn a_path_that_a_link_leads_to_another_computer_may_not_be_looked_at() {
        let base = crate::test_folder::TestFolder::canonical("led-away");
        // `\\?\` keeps a `..` as a name, and a path joined to it loses one before anybody sees it.
        let plain = confined_files::verbatim::as_recorded(&base);
        let spelled = |path: &str| PathBuf::from(format!(r"{}\{path}", plain.display()));
        let _scope = grants::EnforcedScope::granting(&[]);
        assert!(!may_look_at(&PathBuf::from(format!(
            r"{}\near\..\near",
            base.display()
        ))));
        let share = r"\\atlas.invalid\share";
        // A name only `\\?\` reaches, as Git makes one.
        std::os::windows::fs::symlink_dir(share, format!(r"{}\dotted.", base.display())).unwrap();
        fs::create_dir_all(base.join("near/deep")).unwrap();
        std::os::windows::fs::symlink_dir(share, base.join("away")).unwrap();
        for (link, target) in [
            ("to-near", "near"),
            ("to-away", "away"),
            ("round", "round"),
            ("to-nothing", "none"),
            ("to-deep", r"near\deep"),
            (r"near\back", r"..\near"),
            (r"near\back-away", r"..\away"),
            ("two-readings", r"to-deep\..\near"),
        ] {
            std::os::windows::fs::symlink_dir(target, base.join(link)).unwrap();
        }
        for (path, is_asked) in [
            ("near/code", true),
            ("none/code", true),
            ("to-near/code", true),
            ("to-nothing/code", true),
            ("near/../away", false),
            ("none/../away", false),
            ("to-deep/../away", false),
            ("to-deep/../near", true),
            ("away", false),
            ("away/code", false),
            ("to-away/code", false),
            ("round/code", false),
            ("near/back/code", true),
            ("near/back-away/code", false),
            ("two-readings", false),
            ("dotted", true),
            ("dotted./code", false),
            ("near./code", true),
        ] {
            let path = spelled(path);
            assert_eq!(may_look_at(&path), is_asked, "{}", path.display());
            let path = path.to_string_lossy();
            assert_eq!(
                canonical_source_root(&path).unwrap_err(),
                "source-root-not-granted",
                "{path}"
            );
        }
        assert!(is_a_disk_of_this_computer(Path::new(
            r"\\?\Volume{26a21bda-a627-11d7-9931-806e6f6e6963}\"
        )));
        for not in [
            share,
            r"\\?\Volume{26a21bda-a627-11d7-9931-806e6f6e6963}\away",
        ] {
            assert!(!is_a_disk_of_this_computer(Path::new(not)), "{not}");
        }
        // What was chosen around the link does not let it lead away.
        let _chosen = grants::EnforcedScope::granting(std::slice::from_ref(&*base));
        assert!(canonical_source_root(&base.join("near").to_string_lossy()).is_ok());
        assert_eq!(
            canonical_source_root(&base.join("away/code").to_string_lossy()).unwrap_err(),
            "source-root-not-granted"
        );
    }

    /// Whether the disk was asked shows in a relative path to a granted folder: only the disk could
    /// say where it leads. On Windows the same refusal keeps the computer from calling a share's host.
    #[test]
    fn a_path_the_disk_may_not_be_asked_about_is_refused_before_it_is() {
        let here = confined_files::verbatim::canonicalize("src").unwrap();
        let _scope = grants::EnforcedScope::granting(std::slice::from_ref(&here));
        assert!(canonical_root(&here.to_string_lossy()).is_ok());
        for named in ["src", r"\\atlas.invalid\share"] {
            assert_eq!(
                canonical_root(named).unwrap_err(),
                "vault-root-not-granted",
                "[R-VAL-5] {named}"
            );
            assert_eq!(
                canonical_source_root(named).unwrap_err(),
                "source-root-not-granted",
                "[R-VAL-5] {named}"
            );
        }
    }

    /// A vault on a network drive is granted by the long spelling and may be named by either.
    #[cfg(windows)]
    #[test]
    fn a_share_the_person_chose_is_still_asked_for() {
        let vault = PathBuf::from(r"\\?\UNC\localhost\atlas-no-such-share\vault");
        let _scope = grants::EnforcedScope::granting(std::slice::from_ref(&vault));
        for named in [
            r"\\?\UNC\localhost\atlas-no-such-share\vault",
            r"\\localhost\atlas-no-such-share\vault",
            r"\\localhost\atlas-no-such-share\vault\notes",
        ] {
            assert!(
                matches!(
                    granted_vault_folder(named),
                    Err(FolderRefused::Unresolved(_))
                ),
                "{named}"
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_share_is_looked_at_only_on_a_host_that_holds_a_chosen_folder() {
        let vault = PathBuf::from(r"\\?\UNC\files\work\Notes");
        let _scope = grants::EnforcedScope::granting(std::slice::from_ref(&vault));
        for (named, is_asked) in [
            (r"\\FILES\Work\notes", true),
            (r"\\?\UNC\files\work\notes", true),
            (r"\\other\work\Notes", false),
            (r"\\?\UNC\other\work\Notes", false),
            (r"\\.\pipe\files", false),
        ] {
            assert_eq!(may_look_at(Path::new(named)), is_asked, "{named}");
        }
    }

    /// A granted folder keeps its answers, also when it was deleted after the grant or a place
    /// in it is not a folder: the person chose it, so its state is no news.
    #[test]
    fn a_granted_folder_keeps_its_own_answers() {
        let base = crate::test_folder::TestFolder::plain("scope-granted");
        let vault = base.join("vault");
        fs::create_dir_all(&vault).unwrap();
        fs::write(vault.join("note.md"), "x").unwrap();
        let _scope = grants::EnforcedScope::granting(std::slice::from_ref(&vault));

        assert_eq!(
            canonical_root(&vault.to_string_lossy()).unwrap(),
            confined_files::verbatim::canonicalize(&vault).unwrap()
        );
        assert_eq!(
            canonical_root(&vault.join("note.md").to_string_lossy()).unwrap_err(),
            "vault root must be a directory"
        );

        fs::remove_dir_all(&vault).unwrap();
        let gone = confined_files::verbatim::canonicalize(&vault)
            .unwrap_err()
            .to_string();
        assert_eq!(canonical_root(&vault.to_string_lossy()).unwrap_err(), gone);
        assert_eq!(
            canonical_source_root(&vault.to_string_lossy()).unwrap_err(),
            gone
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_granted_folder_named_through_a_link_opens_at_its_real_path() {
        let base = crate::test_folder::TestFolder::plain("scope-link");
        let vault = base.join("vault");
        fs::create_dir_all(&vault).unwrap();
        std::os::unix::fs::symlink(&vault, base.join("link")).unwrap();
        let _scope = grants::EnforcedScope::granting(std::slice::from_ref(&vault));

        assert_eq!(
            canonical_root(&base.join("link").to_string_lossy()).unwrap(),
            vault
        );
    }

    /// `/` and app bundles must never become a vault root, which is the agent's working
    /// folder; `open` on a `.app` launches it.
    #[test]
    fn vault_root_rejection_blocks_macos_bundles() {
        for path in [
            "/Applications/Calculator.app",
            "/Users/someone/Downloads/Thing.app",
            "/tmp/Some.bundle",
            "/tmp/Some.framework",
        ] {
            assert_eq!(
                vault_root_rejection(Path::new(path)),
                Some("bundle-directory"),
                "{path} passing would run a program instead of opening a folder"
            );
        }
    }

    #[test]
    fn vault_root_rejection_allows_ordinary_folders_with_dots() {
        // A validator that always rejects is no validator.
        for path in ["/tmp/my.notes", "/tmp/v1.2.3", "/tmp/plain"] {
            assert_eq!(vault_root_rejection(Path::new(path)), None, "{path}");
        }
    }

    #[test]
    fn vault_root_rejection_blocks_the_filesystem_root() {
        assert_eq!(
            vault_root_rejection(Path::new("/")),
            Some("filesystem-root")
        );
    }

    #[test]
    fn vault_root_rejection_blocks_named_system_directories() {
        // An empty list would make the gate pass idle.
        let blocked: Vec<&str> = if cfg!(target_os = "macos") {
            vec!["/Applications", "/System", "/Library", "/Users", "/Volumes"]
        } else if cfg!(target_os = "linux") {
            vec!["/home", "/usr", "/etc", "/var"]
        } else if cfg!(windows) {
            vec!["C:\\Windows", "C:\\Program Files", "C:\\Users"]
        } else {
            vec![]
        };
        assert!(
            !blocked.is_empty(),
            "no blocked roots are registered for this platform"
        );
        for dir in blocked {
            assert_eq!(
                vault_root_rejection(Path::new(dir)),
                Some("system-directory"),
                "{dir} must not be accepted as a vault root"
            );
        }
    }

    #[test]
    fn vault_root_rejection_blocks_the_home_directory_itself() {
        let key = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
        let Some(home) = std::env::var_os(key).map(PathBuf::from) else {
            return; // no home directory in some CI
        };
        let Ok(home) = confined_files::verbatim::canonicalize(home) else {
            return;
        };
        assert_eq!(
            vault_root_rejection(&home),
            Some("home-directory"),
            "the home directory itself is not a vault"
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn vault_root_rejection_sees_through_the_data_volume_names() {
        let home =
            confined_files::verbatim::canonicalize(std::env::var_os("HOME").unwrap()).unwrap();
        let data_home = Path::new("/System/Volumes/Data").join(home.strip_prefix("/").unwrap());
        assert!(data_home.exists(), "{data_home:?}");
        assert_eq!(vault_root_rejection(&data_home), Some("home-directory"));
        for dir in [
            "/.nofollow",
            "/System/Volumes",
            "/System/Volumes/Data",
            "/System/Volumes/Data/Users",
            "/System/Volumes/Data/Applications",
        ] {
            assert_eq!(
                vault_root_rejection(Path::new(dir)),
                Some("system-directory"),
                "{dir}"
            );
        }
        assert_eq!(vault_root_rejection(&data_home.join("notes")), None);
    }

    #[cfg(windows)]
    #[test]
    fn vault_root_rejection_blocks_canonical_windows_system_directories() {
        let windows = confined_files::verbatim::canonicalize("C:\\Windows").unwrap();
        assert_eq!(vault_root_rejection(&windows), Some("system-directory"));
    }

    #[test]
    fn vault_root_rejection_allows_ordinary_folders_inside_home() {
        // The inside of home must pass.
        let key = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
        let Some(home) = std::env::var_os(key).map(PathBuf::from) else {
            return;
        };
        assert_eq!(vault_root_rejection(&home.join("notes")), None);
        assert_eq!(vault_root_rejection(&home.join("code/atlas/docs")), None);
        if cfg!(target_os = "macos") {
            assert_eq!(vault_root_rejection(Path::new("/Volumes/Work/vault")), None);
        }
    }

    #[cfg(unix)]
    #[test]
    fn vault_commands_reject_symlink_escapes() {
        use std::os::unix::fs::symlink;

        let nonce = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp
            .path()
            .join(format!("ontology-atlas-vault-root-{nonce}"));
        let outside_temp = tempfile::tempdir().expect("a temporary folder");
        let outside = outside_temp
            .path()
            .join(format!("ontology-atlas-vault-outside-{nonce}"));
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("outside.md"), "outside").unwrap();
        symlink(outside.join("outside.md"), root.join("linked.md")).unwrap();
        symlink(&outside, root.join("linked-dir")).unwrap();

        let root_path = root.to_string_lossy().to_string();
        let read_error = read_vault_text_file(root_path.clone(), "linked.md".into()).unwrap_err();
        assert_eq!(
            read_error,
            "resolved path must stay inside the selected vault"
        );

        let write_error = write_vault_text_file(
            root_path.clone(),
            "linked.md".into(),
            "changed",
            Over::NewFile,
        )
        .unwrap_err();
        assert_eq!(
            write_error,
            "resolved path must stay inside the selected vault"
        );
        assert_eq!(
            fs::read_to_string(outside.join("outside.md")).unwrap(),
            "outside"
        );

        let exists_error = vault_path_exists(&root_path, "linked.md", "file").unwrap_err();
        assert_eq!(
            exists_error,
            "resolved path must stay inside the selected vault"
        );

        let mkdir_error = ensure_vault_directory(&root_path, "linked-dir/new").unwrap_err();
        assert_eq!(
            mkdir_error,
            "resolved path must stay inside the selected vault"
        );
        assert!(!outside.join("new").exists());

        let nested_write_error = write_vault_text_file(
            root_path.clone(),
            "linked-dir/new/created-outside.md".into(),
            "outside",
            Over::NewFile,
        )
        .unwrap_err();
        assert_eq!(
            nested_write_error,
            "resolved path must stay inside the selected vault"
        );
        assert!(!outside.join("new").exists());

        let remove_error =
            remove_vault_entry(root_path, "linked.md".into(), Over::Bytes(b"outside")).unwrap_err();
        assert_eq!(
            remove_error,
            "resolved path must stay inside the selected vault"
        );

        fs::remove_dir_all(root).ok();
    }
}
