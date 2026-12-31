use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Subject, wire};
use granted_vault::{AskedVault, VaultRefused};
use time::OffsetDateTime;

use crate::harness_improve::runtime::installed;
use crate::harness_improve::runtime::past::Past;
use crate::reads::Reads;
use crate::work_year::calendar::{Calendar, ZoneOffset};
use crate::work_year::{WorkYear, work_year};

pub(crate) struct AgentWorkYear;

/// A zone that changes its clock twice a year has fewer until the year 2100.
const MOST_OFFSETS: usize = 256;

#[wire(input)]
pub(crate) struct AgentWorkYearInput {
    vault_path: AskedVault,
    /// The offsets the reader's clock has had, the oldest first: they say which day a moment was.
    zone: List<ZoneOffset, MOST_OFFSETS>,
}

impl Operation for AgentWorkYear {
    const NAME: &'static str = "agent_work_year";
    const SUMMARY: &'static str = "The days and weeks of a year one person worked with agents in the open project, and what could not be counted.";
}

impl Fetch for AgentWorkYear {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = AgentWorkYearInput;
    type Output = WorkYear;
    type Failure = VaultRefused;

    fn subject(input: &AgentWorkYearInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<AgentWorkYear> for Reads {
    fn fetch(
        &self,
        input: AgentWorkYearInput,
        budget: &Budget,
    ) -> Result<WorkYear, Halt<VaultRefused>> {
        let vault = input.vault_path.granted().map_err(Halt::Refused)?;
        let improve = installed();
        let past_of = |folder: &Path| Past::of(improve.as_deref(), folder);
        let calendar = Calendar::at(OffsetDateTime::now_utc(), input.zone.as_slice());
        let under_way = self.years_under_way.begin(&vault);
        let tell = |days| under_way.tell(days);
        Ok(work_year(&vault, past_of, &calendar, budget, &tell)?)
    }
}
