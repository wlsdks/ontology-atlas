//! What one fix's commands may touch, as the app finds it and hands it on: to its own terminal
//! commands directly, and to Atlas's MCP server as one environment variable on that server's
//! launch, which only a session started for a fix carries.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// The variable that carries a [`Scope`] to the MCP server. The app sets it on its own server's
/// launch in a fix session and removes it from every other.
pub const SCOPE_VARIABLE: &str = "OATLAS_FIX_SCOPE";

/// Everything of one fix a sandboxed command may write, all canonical.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Places {
    /// The fix worktree first, then its check worktree when one stands.
    pub folders: Vec<PathBuf>,
    /// Each folder's own Git administrative folder (`<repo>/.git/worktrees/<name>`): its index,
    /// `HEAD` and logs. Nothing else of the repository's `.git` but `objects` and the fix branch.
    pub admin_folders: Vec<PathBuf>,
    /// The repository's `.git`, shared by every worktree.
    pub common_folder: PathBuf,
    /// `atlas/fix-…`, the one branch a commit may move.
    pub branch: String,
    /// Where the fix's commands keep their temporary folders and own object store:
    /// `<fix group>/.atlas-tmp-<leaf>`, beside the worktree and outside Git, so a test's scratch
    /// files are no change of the fix.
    pub temp_parent: PathBuf,
    /// The fix worktree folder's inode when the scope was made: a fix discarded and started again
    /// under the same name has a new folder, which an old session's scope does not reach.
    pub worktree_id: Option<u64>,
}

/// The inode of `folder`, where the platform has one.
pub fn folder_id(folder: &Path) -> Option<u64> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt as _;
        // sandbox-residue: the owner of a place the app found, looked at and never followed.
        std::fs::symlink_metadata(folder)
            .ok()
            .map(|meta| meta.ino())
    }
    #[cfg(not(unix))]
    {
        let _ = folder;
        None
    }
}

/// Where the sandbox hides credentials and Atlas's own data from a command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Hidden {
    pub home: Option<PathBuf>,
    pub app_data: PathBuf,
}

/// One fix's places, what stays hidden, and the search path its agent was started with, so a
/// command finds the same programs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scope {
    pub places: Places,
    pub hidden: Hidden,
    pub path: String,
}

impl Scope {
    /// The value of [`SCOPE_VARIABLE`].
    pub fn to_variable(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    /// A scope read back from [`SCOPE_VARIABLE`]: every path absolute, at least one folder, and a
    /// branch name that stays one name below `refs/heads`.
    pub fn from_variable(text: &str) -> Result<Self, String> {
        let scope: Self = serde_json::from_str(text).map_err(|err| err.to_string())?;
        let places = &scope.places;
        let paths = places
            .folders
            .iter()
            .chain(&places.admin_folders)
            .chain([
                &places.common_folder,
                &places.temp_parent,
                &scope.hidden.app_data,
            ])
            .chain(scope.hidden.home.as_ref());
        let branch_parts_ordinary = places
            .branch
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..");
        if places.folders.is_empty()
            || !paths.into_iter().all(|path| path.is_absolute())
            || !branch_parts_ordinary
        {
            return Err("the fix scope names a relative path or an unusable branch".to_string());
        }
        Ok(scope)
    }

    /// Whether every folder of the fix still stands where it was, the fix worktree the same folder
    /// the scope was made for: a discarded fix has none, so nothing of it runs any more, and one
    /// started again under its name is another fix.
    pub fn standing(&self) -> bool {
        let places = &self.places;
        let same_worktree = match (places.worktree_id, places.folders.first()) {
            (Some(id), Some(worktree)) => folder_id(worktree) == Some(id),
            _ => true,
        };
        same_worktree
            && places
                .folders
                .iter()
                // sandbox-residue: a place resolved only to compare it with itself.
                .all(|folder| std::fs::canonicalize(folder).is_ok_and(|found| &found == folder))
    }
}

/// The canonical working folder of a command when it lies inside one of `roots`; `None` means the
/// command may not run unasked. A missing `cwd` is the fix worktree itself; a relative one names
/// nothing, as ACP's `terminal/create` sends absolute paths only.
pub fn command_folder(roots: &[PathBuf], cwd: Option<&str>) -> Option<PathBuf> {
    let Some(text) = cwd else {
        return roots.first().cloned();
    };
    let raw = Path::new(text);
    if !raw.is_absolute() {
        return None;
    }
    // sandbox-residue: resolved only to compare with the fix's places; the command then runs inside
    //   the sandbox.
    let canonical = std::fs::canonicalize(raw).ok()?;
    (canonical.is_dir() && roots.iter().any(|root| canonical.starts_with(root)))
        .then_some(canonical)
}
