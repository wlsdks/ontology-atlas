use atlas_contract::{FailureClass, FailureCode, lists_codes};

/// Why neither the folder nor what is held of it changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TaskFolderFailure {
    /// The task is off the list, or its folder is not where it was.
    NotThere,
    NotGranted,
    /// An agent or a terminal of the task runs, or its folder is being made or cleared away.
    InUse,
    /// Something is in it by now that would not come back.
    Stays,
    /// Files of an earlier press are held, and they differ from those in the folder.
    HoldsOthers,
    /// The branch is checked out in another folder by now.
    BranchElsewhere,
    /// The branch has another newest commit than the person was told of.
    WentOn,
    /// Atlas ended while the folder was cleared away, and it can only come back first.
    CutOff,
    NotSaved,
    GitStopped,
}

#[lists_codes]
impl FailureCode for TaskFolderFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotThere => "task-folder-not-there",
            Self::NotGranted => "task-folder-not-granted",
            Self::InUse => "task-folder-in-use",
            Self::Stays => "task-folder-stays",
            Self::HoldsOthers => "task-folder-holds-others",
            Self::BranchElsewhere => "task-folder-branch-elsewhere",
            Self::WentOn => "task-folder-went-on",
            Self::CutOff => "task-folder-cut-off",
            Self::NotSaved => "task-folder-not-saved",
            Self::GitStopped => "task-folder-git-stopped",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotThere
            | Self::Stays
            | Self::HoldsOthers
            | Self::BranchElsewhere
            | Self::WentOn
            | Self::CutOff => FailureClass::Changed,
            Self::NotGranted => FailureClass::NotAllowed,
            Self::InUse => FailureClass::NotNow,
            Self::NotSaved | Self::GitStopped => FailureClass::Outside,
        }
    }
}
