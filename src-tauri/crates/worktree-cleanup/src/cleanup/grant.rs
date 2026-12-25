use std::path::{Path, PathBuf};

use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::repository_refused::RepositoryRefused;
use granted_vault::{GrantedSource, SourceRefusal};

/// The top folder of the repository the page named, under the same grant.
pub(crate) fn repository(asked: &AskedRepository) -> Result<PathBuf, RepositoryRefused> {
    let chosen = asked.opened().map_err(RepositoryRefused::of)?;
    let top = git_calls::runner::lone_local_git_read(&chosen, &["rev-parse", "--show-toplevel"])
        .map_err(|_| RepositoryRefused::Unreadable)?;
    still_granted(Path::new(top.trim()))
}

/// The real path of `root` while it is granted.
pub(crate) fn still_granted(root: &Path) -> Result<PathBuf, RepositoryRefused> {
    let refused = |refusal| RepositoryRefused::of(SourceRefusal::of(refusal));
    GrantedSource::named(root.to_string_lossy().as_ref())
        .map(GrantedSource::into_path)
        .map_err(refused)
}
