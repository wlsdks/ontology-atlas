//! The name and the email a commit Atlas makes by itself needs, asked for before an agent's turn is
//! spent on it.

use std::path::Path;

use super::runner::run_git;

/// The code of a step not begun because its commit would name nobody; Git is never let to make an
/// author up (`hardened_git::as_own_run`).
pub(crate) const NO_IDENTITY: &str = "git-identity-missing";

/// Whether Git knows a name and an email for a commit here. `options` are Git's own before the verb.
pub(crate) fn has_identity(repo_root: &Path, options: &[String]) -> Result<bool, String> {
    // Settings may name the two apart.
    for who in ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"] {
        let mut args: Vec<&str> = options.iter().map(String::as_str).collect();
        args.extend(["-c", "user.useConfigOnly=true", "var", who]);
        if !run_git(repo_root, &args)?.success {
            return Ok(false);
        }
    }
    Ok(true)
}
