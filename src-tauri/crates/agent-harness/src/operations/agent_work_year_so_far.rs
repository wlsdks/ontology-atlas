use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};
use granted_vault::{AskedVault, VaultRefused};

use crate::reads::Reads;
use crate::work_year::so_far::DaysSoFar;

/// Reads nothing: it tells what `agent_work_year` has met, for a page that draws the days as they
/// come in.
pub(crate) struct AgentWorkYearSoFar;

#[wire(input)]
pub(crate) struct AgentWorkYearSoFarInput {
    vault_path: AskedVault,
}

impl Operation for AgentWorkYearSoFar {
    const NAME: &'static str = "agent_work_year_so_far";
    const SUMMARY: &'static str =
        "The days that a year still being read has met, or null while no such read has met one.";
}

impl Fetch for AgentWorkYearSoFar {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = AgentWorkYearSoFarInput;
    type Output = Option<DaysSoFar>;
    type Failure = VaultRefused;
}

impl Fetches<AgentWorkYearSoFar> for Reads {
    fn fetch(
        &self,
        input: AgentWorkYearSoFarInput,
        _: &Budget,
    ) -> Result<Option<DaysSoFar>, Halt<VaultRefused>> {
        let vault = input.vault_path.granted().map_err(Halt::Refused)?;
        Ok(self.years_under_way.of(&vault))
    }
}
