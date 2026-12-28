//! One call of a conversation that follows the person's own agent program. What nobody limits is left to
//! that program: this only lets Atlas's own tools go where they stay in the opened folders, and holds a
//! message, or the whole conversation, to what the person limited it to.

use crate::hosted::atlas_tool;
use crate::opened_folders::OpenedFolders;
use crate::reads_stay_inside;
use crate::tool_table::{Arguments, ToolRule, Unasked, rule_of};
use agent_talk::{TurnLimit, WhyHeldBack};

/// A call as it is told of before it runs.
#[derive(Debug, Clone, Copy)]
pub struct TalkCall<'a> {
    pub tool: &'a str,
    /// Of a tool that is not of Atlas's server.
    pub does: CallDoes,
    pub arguments: &'a Arguments,
    /// The name Atlas's server has in this run alone; `None` when it has none.
    pub atlas_server: Option<&'a str>,
    pub server_from: ServerFrom,
    /// `REGISTERED_SERVER` as the program writes it in the name of a tool.
    pub registered_server: &'a str,
    pub asking: AgentAsks,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallDoes {
    Reads,
    Writes,
    /// Of the plan itself, which the agent keeps in a file of its own.
    WritesItsPlan,
    Runs,
    NotKnown,
}

/// Where the server of the tool was set up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ServerFrom {
    /// Handed to this run alone.
    TheRun,
    /// Where somebody else could have set one up under the same name.
    Elsewhere,
    NotKnown,
}

/// Whether a question reaches the person.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentAsks {
    ThePerson,
    Nobody,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TalkRuling {
    /// By its own rules and the person's.
    LeftToTheAgent,
    /// Without a question, unless a rule of the person's or of the run asks or refuses.
    Goes,
    Asks,
    HeldBack(WhyHeldBack),
}

/// The tools of Atlas's server that a run of its own may use unasked whatever they are given.
const OPEN_WHATEVER_THEY_ARE_GIVEN: [&str; 17] = [
    "compile_ontology",
    "connection_info",
    "find_backlinks",
    "find_neighbors",
    "find_path",
    "get_concept",
    "get_concepts",
    "get_constellation",
    "list_concepts",
    "list_kinds",
    "query_ontology",
    // These draw the map and take nothing away.
    "add_concept",
    "add_concepts",
    "add_relation",
    "add_relations",
    // The agent's own notes of its work.
    "start_ticket",
    "update_ticket",
];
/// Those that go unasked only where what they are given stays in the opened folders, or keeps every body.
const OPEN_BY_WHAT_THEY_ARE_GIVEN: [&str; 9] = [
    "analyze_repo_structure",
    "infer_imports",
    "inspect_architecture",
    "read_source",
    "validate_vault",
    "validate_wiki",
    "connect_project_source",
    "finalize_project_meaning",
    "patch_concept",
];
const REPOSITORY: &str = "repoRoot";
/// The name under which Atlas has a person's own program register its server. Anybody may give it to another
/// server, so it lets nothing go: it only has the person asked.
pub const REGISTERED_SERVER: &str = "ontology-atlas";
/// The tools a run of its own may use without a question, for its settings file.
pub fn tools_open_in_a_talk() -> impl Iterator<Item = &'static str> {
    OPEN_WHATEVER_THEY_ARE_GIVEN.into_iter()
}

impl TalkCall<'_> {
    fn of_atlas(&self) -> Option<&str> {
        atlas_tool(self.tool, self.atlas_server?)
    }

    pub fn is_of_atlas(&self) -> bool {
        self.of_atlas().is_some()
    }

    /// A write of the server the person registered that Atlas's own would not do without a question.
    pub fn asks_as_atlas_would(&self, opened: &OpenedFolders) -> bool {
        atlas_tool(self.tool, self.registered_server).is_some_and(|tool| {
            matches!(rule_of(tool), Some(ToolRule::Writes { .. }))
                && self.opens(tool, opened) == TalkRuling::Asks
        })
    }

    /// As far as its name tells, a tool of Atlas's server among them.
    pub fn does(&self) -> CallDoes {
        match self.of_atlas().map(rule_of) {
            None => self.does,
            Some(Some(ToolRule::Reads | ToolRule::OwnNotes)) => CallDoes::Reads,
            Some(_) => CallDoes::Writes,
        }
    }

    pub fn ruling(&self, limit: TurnLimit, opened: &OpenedFolders) -> TalkRuling {
        let of_atlas = self.of_atlas();
        if of_atlas.is_some() {
            match self.server_from {
                ServerFrom::TheRun => {}
                ServerFrom::Elsewhere => return TalkRuling::HeldBack(WhyHeldBack::NotOfAtlas),
                ServerFrom::NotKnown => return self.asks(limit),
            }
        }
        if of_atlas.is_some_and(|tool| matches!(rule_of(tool), Some(ToolRule::OwnNotes))) {
            return match limit {
                TurnLimit::ReadsOnly => TalkRuling::HeldBack(WhyHeldBack::ReadsOnly),
                TurnLimit::Follows | TurnLimit::AsksEachWrite => TalkRuling::Goes,
            };
        }
        match (limit, self.does()) {
            (TurnLimit::ReadsOnly, CallDoes::Writes) => {
                TalkRuling::HeldBack(WhyHeldBack::ReadsOnly)
            }
            (TurnLimit::ReadsOnly, CallDoes::Runs | CallDoes::NotKnown) => self.asks(limit),
            (TurnLimit::AsksEachWrite, CallDoes::Writes | CallDoes::NotKnown) => TalkRuling::Asks,
            _ => match of_atlas {
                Some(tool) => self.opens(tool, opened),
                None if self.asks_as_atlas_would(opened) => TalkRuling::Asks,
                None => TalkRuling::LeftToTheAgent,
            },
        }
    }

    /// Where nobody is asked, a question of a message that only reads would let it go.
    fn asks(&self, limit: TurnLimit) -> TalkRuling {
        if limit == TurnLimit::ReadsOnly && self.asking == AgentAsks::Nobody {
            TalkRuling::HeldBack(WhyHeldBack::ReadsOnly)
        } else {
            TalkRuling::Asks
        }
    }

    fn opens(&self, tool: &str, opened: &OpenedFolders) -> TalkRuling {
        if OPEN_WHATEVER_THEY_ARE_GIVEN.contains(&tool) {
            return TalkRuling::Goes;
        }
        let goes = OPEN_BY_WHAT_THEY_ARE_GIVEN.contains(&tool)
            && match rule_of(tool) {
                Some(ToolRule::Reads) => {
                    reads_stay_inside(self.arguments, opened) && self.repository_is_opened(opened)
                }
                Some(ToolRule::Writes { unasked, .. }) => match unasked {
                    Unasked::Always => true,
                    Unasked::When(is_so) => is_so(self.arguments, opened),
                    Unasked::WithinBudget { .. } | Unasked::Never => false,
                },
                Some(ToolRule::OwnNotes) => true,
                None => false,
            };
        if goes {
            TalkRuling::Goes
        } else {
            TalkRuling::Asks
        }
    }

    fn repository_is_opened(&self, opened: &OpenedFolders) -> bool {
        let named = self.arguments.get(REPOSITORY);
        named.is_none_or(|root| root.as_str().is_some_and(|root| opened.hold(root)))
    }
}

#[cfg(test)]
mod tests;
