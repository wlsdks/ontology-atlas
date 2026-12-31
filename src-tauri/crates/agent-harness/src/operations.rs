use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub register for Reads;
    fetch agent_work_year::AgentWorkYear;
    fetch agent_work_year_so_far::AgentWorkYearSoFar;
}
