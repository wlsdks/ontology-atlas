use act_door::CatalogueBuilder;

use super::running::Running;

#[cfg(test)]
mod answers_tests;
#[cfg(test)]
mod generated_types_tests;
mod work_status_activity;
mod work_status_activity_stamps;
mod work_status_agent_sessions;
mod work_status_command_line;
mod work_status_field;
mod work_status_field_lights;
mod work_status_field_names;
mod work_status_file_pulse;
mod work_status_fingerprint;
mod work_status_load;
mod work_status_read;
#[cfg(test)]
mod work_status_read_tests;
mod work_status_step_trail;

pub(crate) use work_status_activity::{WorkStatusActivity, WorkStatusActivityInput};
pub(crate) use work_status_activity_stamps::{
    WorkStatusActivityStamps, WorkStatusActivityStampsInput,
};
pub(crate) use work_status_agent_sessions::{
    WorkStatusAgentSessions, WorkStatusAgentSessionsInput,
};
pub(crate) use work_status_command_line::{WorkStatusCommandLine, WorkStatusCommandLineInput};
pub(crate) use work_status_field::{WorkStatusField, WorkStatusFieldInput};
pub(crate) use work_status_field_lights::{WorkStatusFieldLights, WorkStatusFieldLightsInput};
pub(crate) use work_status_field_names::{WorkStatusFieldNames, WorkStatusFieldNamesInput};
pub(crate) use work_status_file_pulse::{WorkStatusFilePulse, WorkStatusFilePulseInput};
pub(crate) use work_status_fingerprint::{WorkStatusFingerprint, WorkStatusFingerprintInput};
pub(crate) use work_status_load::{WorkStatusLoad, WorkStatusLoadInput};
pub(crate) use work_status_read::{WorkStatusRead, WorkStatusReadInput, WorkStatusSnapshot};
pub(crate) use work_status_step_trail::{WorkStatusStepTrail, WorkStatusStepTrailInput};

pub(crate) fn register(catalogue: &mut CatalogueBuilder, running: &Running) {
    catalogue.fetch::<WorkStatusActivity>(running.clone());
    catalogue.fetch::<WorkStatusActivityStamps>(running.clone());
    catalogue.fetch::<WorkStatusAgentSessions>(running.clone());
    catalogue.fetch::<WorkStatusCommandLine>(running.clone());
    catalogue.fetch::<WorkStatusField>(running.clone());
    catalogue.fetch::<WorkStatusFieldLights>(running.clone());
    catalogue.fetch::<WorkStatusFieldNames>(running.clone());
    catalogue.fetch::<WorkStatusFilePulse>(running.clone());
    catalogue.fetch::<WorkStatusFingerprint>(running.clone());
    catalogue.fetch::<WorkStatusLoad>(running.clone());
    catalogue.fetch::<WorkStatusRead>(running.clone());
    catalogue.fetch::<WorkStatusStepTrail>(running.clone());
}
