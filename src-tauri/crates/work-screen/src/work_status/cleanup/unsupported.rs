//! Windows tells no program's working folder, so a worktree in use looks free there.

use std::convert::Infallible;

use act_door::{Became, Cleared, OfferOf, Performs, Record};
use atlas_contract::{Act, Budget, Halt};

use crate::work_status::operations::{
    CleanupFailure, CleanupPutBackFailure, WorkStatusCleanup, WorkStatusCleanupPutBack,
};
use crate::work_status::running::Running;

macro_rules! unsupported {
    ($($act:ty: $failure:expr;)+) => { $(
        impl Performs<$act> for Running {
            type Target = Infallible;
            type Seen = bool;

            fn offer(&self, _: <$act as Act>::Input, _: &Budget) -> OfferOf<$act, Self> {
                Err(Halt::Refused($failure))
            }

            fn look(&self, target: &Infallible) -> Result<bool, <$act as Act>::Failure> {
                match *target {}
            }

            fn recorded(target: &Infallible, _: &bool) -> Record {
                match *target {}
            }

            fn perform(
                &self,
                cleared: Cleared<'_, Infallible, bool>,
            ) -> Became<<$act as Act>::Did, <$act as Act>::Failure> {
                match *cleared.target() {}
            }
        }
    )+ };
}

unsupported! {
    WorkStatusCleanup: CleanupFailure::Unsupported;
    WorkStatusCleanupPutBack: CleanupPutBackFailure::Unsupported;
}
