use crate::cleaning::Cleaning;

pub(crate) use work_status_cleanup::{CleanupFailure, CleanupPlan, WorkStatusCleanup};
#[cfg(not(windows))]
pub(crate) use work_status_cleanup::{
    CleanupItem, CleanupKept, CleanupLeft, CleanupRemoved, CleanupStopId, FetchState, KeptReason,
    WorkStatusCleanupInput,
};
#[cfg(all(test, not(windows)))]
pub(crate) use work_status_cleanup_plan::{WorkStatusCleanupPlan, WorkStatusCleanupPlanInput};
#[cfg(not(windows))]
pub(crate) use work_status_cleanup_put_back::{
    CleanupPutBack, CleanupRestored, WorkStatusCleanupPutBackInput,
};
pub(crate) use work_status_cleanup_put_back::{CleanupPutBackFailure, WorkStatusCleanupPutBack};
#[cfg(all(test, not(windows)))]
pub(crate) use work_status_cleanup_stop::WorkStatusCleanupStop;

act_door::operations! {
    pub register_typed for Cleaning;
    act work_status_cleanup::WorkStatusCleanup;
    fetch work_status_cleanup_plan::WorkStatusCleanupPlan;
    act work_status_cleanup_put_back::WorkStatusCleanupPutBack;
    cue work_status_cleanup_stop::WorkStatusCleanupStop;
}
