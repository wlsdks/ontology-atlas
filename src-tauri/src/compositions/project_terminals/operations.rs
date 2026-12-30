use started_work::StartedWork;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for StartedWork;
    fetch project_start::ProjectStart;
    fetch project_terminals::ProjectTerminals;
    fetch terminal_awaits_line::TerminalAwaitsLine;
    fetch terminal_place::TerminalPlace;
    fetch terminal_ports::TerminalPorts;
}
