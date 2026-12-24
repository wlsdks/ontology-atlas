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

use work_status_activity::WorkStatusActivity;
use work_status_activity_stamps::WorkStatusActivityStamps;
pub(super) use work_status_agent_sessions::WorkStatusAgentSessions;
use work_status_command_line::WorkStatusCommandLine;
use work_status_field::WorkStatusField;
use work_status_field_lights::WorkStatusFieldLights;
use work_status_field_names::WorkStatusFieldNames;
use work_status_file_pulse::WorkStatusFilePulse;
pub(crate) use work_status_fingerprint::{WorkStatusFingerprint, WorkStatusFingerprintInput};
use work_status_load::WorkStatusLoad;
pub(crate) use work_status_read::{WorkStatusRead, WorkStatusReadInput};
use work_status_step_trail::WorkStatusStepTrail;

atlas_contract::spelled_before_the_rules!(
    input:
        work_status_activity::WorkStatusActivityInput,
        work_status_agent_sessions::WorkStatusAgentSessionsInput,
        work_status_command_line::WorkStatusCommandLineInput,
        work_status_field::WorkStatusFieldInput,
        work_status_field_lights::WorkStatusFieldLightsInput,
        work_status_field_names::WorkStatusFieldNamesInput,
        work_status_file_pulse::WorkStatusFilePulseInput,
        work_status_load::WorkStatusLoadInput,
        work_status_step_trail::WorkStatusStepTrailInput;
    output:
        super::activity::WorktreeActivity,
        super::agent_sessions::SessionsRead,
        super::command_line::CommandLineRead,
        super::field::FieldRead,
        super::field::FieldLightsRead,
        super::file_pulse::PulseRead,
        super::load::LoadAnswer,
        super::step_trail::StepTrailRead,
        work_status_read::WorkStatusSnapshot,
);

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
