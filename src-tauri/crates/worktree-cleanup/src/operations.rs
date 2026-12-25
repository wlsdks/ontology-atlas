use crate::cleaning::Cleaning;

pub(crate) use work_status_cleanup::{CleanupFailure, WorkStatusCleanup};
#[cfg(not(windows))]
pub(crate) use work_status_cleanup::{
    CleanupItem, CleanupKept, CleanupLeft, CleanupPlan, CleanupRemoved, FetchState, KeptReason,
    WorkStatusCleanupInput,
};
#[cfg(not(windows))]
pub(crate) use work_status_cleanup_put_back::{
    CleanupPutBack, CleanupRestored, WorkStatusCleanupPutBackInput,
};
pub(crate) use work_status_cleanup_put_back::{CleanupPutBackFailure, WorkStatusCleanupPutBack};

act_door::operations! {
    pub register_typed for Cleaning;
    act work_status_cleanup::WorkStatusCleanup;
    act work_status_cleanup_put_back::WorkStatusCleanupPutBack;
}
