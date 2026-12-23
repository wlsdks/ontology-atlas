use act_door::CatalogueBuilder;

use super::running::Running;

mod work_status_agent_sessions;

pub(super) use work_status_agent_sessions::{
    WorkStatusAgentSessions, WorkStatusAgentSessionsInput,
};

pub(crate) fn register(catalogue: &mut CatalogueBuilder, running: &Running) {
    catalogue.fetch::<WorkStatusAgentSessions>(running.clone());
}
