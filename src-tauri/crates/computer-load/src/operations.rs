use crate::this_computer::ThisComputer;

pub(crate) use server_stop::{ServerStop, ServerStopFailure, ServerStopInput, ServerStopped};

act_door::operations! {
    pub register_typed for ThisComputer;
    act server_stop::ServerStop;
    fetch work_status_app_icon::WorkStatusAppIcon;
    fetch work_status_load::WorkStatusLoad;
    fetch work_status_this_computer::WorkStatusThisComputer;
}

atlas_contract::spelled_before_the_rules!(
    input:
        work_status_load::WorkStatusLoadInput;
    output:
        crate::load::LoadAnswer,
);
