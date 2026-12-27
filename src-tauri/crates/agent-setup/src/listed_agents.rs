//! The agent programs of the Agents page, `listed-agents.json`: plain data the app carries, never fetches
//! and works from offline. The two Atlas opens in its own terminal are listed for their names alone; the rest of them is
//! in `agent-programs`, what Atlas installs of any in `install::cli`.

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ListedAgent {
    pub id: String,
    pub name: String,
    pub description: String,
    pub website: Option<String>,
    pub license: Option<String>,
    /// Guards against the UI claiming work it has not done.
    pub verified: bool,
    /// Bundled at build time so the app fetches no images.
    pub icon: Option<String>,
    /// Human-verified pairs only; a missing value draws grayscale, which beats a wrong brand.
    #[serde(default, rename = "brandInk")]
    pub brand_ink: Option<String>,
    cli: Option<String>,
    launch: Option<Launch>,
}

/// What an agent needs on this computer to be started.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub(crate) enum Launch {
    Npx {
        package: String,
    },
    Uvx,
    /// What is already on the PATH. App-managed installs follow the rules in the agent-install section
    /// of `.claude/rules/surfaces.md`.
    Binary {
        command: String,
    },
}

impl ListedAgent {
    /// The command a person starts it by. `None` when unknown; a guess would fabricate a reason for
    /// absence.
    pub(crate) fn command(&self) -> Option<&str> {
        agent_programs::program_of(&self.id)
            .map(|program| program.command)
            .or(self.cli.as_deref())
    }

    /// `None` for a row that says nothing of it, which a test refuses.
    pub(crate) fn launch(&self) -> Option<Launch> {
        agent_programs::program_of(&self.id)
            .map(|program| Launch::Binary {
                command: program.command.to_string(),
            })
            .or_else(|| self.launch.clone())
    }
}

/// The program a package installs globally, assumed to be named as the package is without its scope.
pub(crate) fn program_of_package(package: &str) -> Option<&str> {
    let without_scope = package.rsplit('/').next()?;
    without_scope.split('@').next().filter(|s| !s.is_empty())
}

#[derive(Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct List {
    agents: Vec<ListedAgent>,
}

/// Parsed once; a corrupt list is empty, so the UI says "nothing found" rather than launching something
/// invalid.
pub(super) fn listed_agents() -> &'static [ListedAgent] {
    static LIST: std::sync::OnceLock<List> = std::sync::OnceLock::new();
    &LIST
        .get_or_init(|| {
            serde_json::from_str(include_str!("listed-agents.json")).unwrap_or_default()
        })
        .agents
}

pub(crate) fn listed_agent(id: &str) -> Option<&'static ListedAgent> {
    listed_agents().iter().find(|agent| agent.id == id)
}

#[cfg(test)]
mod tests;
