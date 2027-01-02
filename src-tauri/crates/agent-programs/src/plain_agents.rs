//! The agents a person gives a task to that Atlas only starts. How each is called is what its maker writes:
//! GitHub's command reference, OpenCode's own list of options and Google's page of the Antigravity CLI, read on
//! 2027-01-02.

use agent_talk::program::{Conversations, MessageOption, PlainAgent, TellsItself};

pub static PLAIN_AGENTS: [PlainAgent; 3] = [
    PlainAgent {
        id: "copilot",
        name: "GitHub Copilot",
        command: "copilot",
        options: &[],
        first_message: MessageOption::Joined("--interactive="),
        conversation: Conversations::NamedByAtlas {
            option: "--session-id",
            prefix: "",
        },
        tells: TellsItself::Whole,
        install: "npm install -g @github/copilot",
        install_page: "https://github.com/github/copilot-cli#installation",
    },
    PlainAgent {
        id: "opencode",
        name: "OpenCode",
        command: "opencode",
        // Without it the call joins one server behind every OpenCode of the computer, which outlives the terminal.
        options: &["--standalone"],
        first_message: MessageOption::Joined("--prompt="),
        conversation: Conversations::NamedByAtlas {
            option: "--session",
            prefix: "ses_",
        },
        tells: TellsItself::InPart,
        install: "npm install -g @opencode/cli@latest",
        install_page: "https://github.com/anomalyco/opencode#installation",
    },
    PlainAgent {
        id: "antigravity",
        name: "Antigravity",
        command: "agy",
        options: &[],
        first_message: MessageOption::Behind("-i"),
        conversation: Conversations::LastOfTheFolder {
            option: "--continue",
        },
        tells: TellsItself::InPart,
        install: if cfg!(windows) {
            "irm https://antigravity.google/cli/install.ps1 | iex"
        } else {
            "curl -fsSL https://antigravity.google/cli/install.sh | bash"
        },
        install_page: "https://antigravity.google/docs/install/",
    },
];

pub fn plain_agent(id: &str) -> Option<&'static PlainAgent> {
    PLAIN_AGENTS.iter().find(|agent| agent.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_argument_holds_a_letter_that_a_shell_reads() {
        let is_plain =
            |letter: char| letter.is_ascii_alphanumeric() || matches!(letter, '-' | '_' | '=');
        for agent in &PLAIN_AGENTS {
            let message = match agent.first_message {
                MessageOption::Behind(option) | MessageOption::Joined(option) => option.to_owned(),
            };
            let mut words = agent.arguments("3f0c1c7e-6b1c-4b3e-9a53-000000000001", true);
            words.extend([agent.command.to_owned(), message]);
            for word in words {
                assert!(word.chars().all(is_plain), "{word}");
            }
        }
    }

    #[test]
    fn each_goes_on_with_the_conversation_of_its_task() {
        let told = |id: &str, goes_on| plain_agent(id).unwrap().arguments("1-a", goes_on);
        assert_eq!(told("copilot", false), ["--session-id", "1-a"]);
        assert_eq!(told("copilot", true), ["--session-id", "1-a"]);
        let opencode = ["--standalone", "--session", "ses_1-a"];
        assert_eq!(told("opencode", false), opencode);
        assert_eq!(told("opencode", true), opencode);
        assert!(told("antigravity", false).is_empty());
        assert_eq!(told("antigravity", true), ["--continue"]);
    }
}
