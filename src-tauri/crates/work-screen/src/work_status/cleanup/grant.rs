use atlas_contract::{FailureClass, FailureCode, lists_codes};

use granted_vault::SourceRefusal;

/// Why the repository of an act was not opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RepositoryRefused {
    Ungranted,
    /// A newer Atlas wrote the grants, so choosing the folder holds until Atlas quits.
    UngrantedNewer,
    Unreadable,
}

impl RepositoryRefused {
    pub(crate) fn of(refusal: SourceRefusal) -> Self {
        match refusal {
            SourceRefusal::Ungranted => Self::Ungranted,
            SourceRefusal::UngrantedNewer => Self::UngrantedNewer,
            SourceRefusal::Unreadable => Self::Unreadable,
        }
    }
}

#[lists_codes]
impl FailureCode for RepositoryRefused {
    fn code(&self) -> &'static str {
        match self {
            Self::Ungranted => "repository-ungranted",
            Self::UngrantedNewer => "repository-ungranted-newer",
            Self::Unreadable => "repository-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Ungranted | Self::UngrantedNewer => FailureClass::NotAllowed,
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

#[cfg(not(windows))]
mod asked {
    use std::path::{Path, PathBuf};

    use super::RepositoryRefused;
    use crate::work_status::asked_repository::AskedRepository;
    use granted_vault::{GrantedSource, SourceRefusal};

    /// The top folder of the repository the page named, under the same grant.
    pub(crate) fn repository(asked: &AskedRepository) -> Result<PathBuf, RepositoryRefused> {
        let chosen = asked.opened().map_err(RepositoryRefused::of)?;
        let top =
            git_calls::runner::lone_local_git_read(&chosen, &["rev-parse", "--show-toplevel"])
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
}
#[cfg(not(windows))]
pub(super) use asked::{repository, still_granted};
