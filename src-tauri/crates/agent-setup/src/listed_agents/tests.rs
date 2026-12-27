use super::*;
use crate::launch::adapter_bin_name;

#[test]
fn the_list_is_read_and_every_row_says_what_its_agent_needs() {
    // An unreadable list would make these checks pass on an empty set.
    let agents = listed_agents();
    assert!(
        agents.len() >= 20,
        "the list is empty or too small: {}",
        agents.len()
    );

    for agent in agents {
        assert!(!agent.id.is_empty() && !agent.name.is_empty());
        let launch = agent
            .launch()
            .unwrap_or_else(|| panic!("{} says nothing of its start", agent.id));
        match &launch {
            Launch::Npx { package } => {
                // An unpinned adapter could silently speak a different protocol.
                assert!(
                    package.contains('@')
                        && package
                            .rsplit('@')
                            .next()
                            .is_some_and(|v| v.chars().next().is_some_and(|c| c.is_ascii_digit())),
                    "{} npx package has no version: {package}",
                    agent.id
                );
                assert!(
                    adapter_bin_name(package).is_some(),
                    "{}: cannot derive the executable name",
                    agent.id
                );
            }
            Launch::Uvx { package } => assert!(!package.is_empty()),
            Launch::Binary { command } => {
                assert!(!command.is_empty());
                assert!(
                    !command.starts_with("./"),
                    "{}: `./` was not stripped",
                    agent.id
                );
            }
        }
    }
}

/// A second copy of what `agent-programs` knows would go its own way.
#[test]
fn the_two_programs_atlas_talks_with_are_listed_by_name_alone() {
    for program in &agent_programs::PROGRAMS {
        let row = listed_agent(program.id).unwrap();
        assert!(row.cli.is_none() && row.launch.is_none(), "{}", program.id);
        assert_eq!(row.command(), Some(program.command));
    }
}

/// Folders of people hold these ids, in `agent-config`, in kept conversations and in `acp-work.jsonl`.
#[test]
fn the_ids_a_folder_may_hold_stay_the_ids_of_the_two_programs() {
    let ids = agent_programs::PROGRAMS.map(|program| program.id);
    assert_eq!(ids, ["claude-acp", "codex-acp"]);
}
