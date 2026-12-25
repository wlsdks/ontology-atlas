use atlas_contract::{FailureClass, FailureCode, lists_codes};

use granted_vault::SourceRefusal;

/// Why the repository of an act was not opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RepositoryRefused {
    Ungranted,
    /// A newer Atlas wrote the grants, so choosing the folder holds until Atlas quits.
    UngrantedNewer,
    Unreadable,
}

impl RepositoryRefused {
    pub fn of(refusal: SourceRefusal) -> Self {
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
