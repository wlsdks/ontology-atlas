use atlas_contract::{Count, wire};

use crate::{AskedQuestion, ItemKey};

/// One thing an agent did, short enough for its line.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct Step {
    /// As the agent names it.
    pub tool: String,
    /// Whether the tool is of the server that Atlas gave this very run, whose name no file can foresee.
    pub is_atlas: bool,
    pub does: Does,
    /// From the conversation's folder where they are in there, else the whole path.
    pub files: Vec<String>,
    pub command: Option<String>,
    /// The agent's own words for it.
    pub description: Option<String>,
    /// Whether one of these texts is only its beginning. All of it stands in what the step was given,
    /// as long as that is kept.
    pub is_cut: bool,
    /// Counted from what the tool was given. `None` where that does not say.
    pub changed: Option<LineCount>,
    pub helper: Option<HelperAgent>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Does {
    Read,
    Search,
    Change,
    Run,
    /// It has an agent of its own do something.
    Agent,
    Other,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LineCount {
    pub added: Count,
    pub removed: Count,
}

/// An agent that works for the one of the conversation.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct HelperAgent {
    pub id: ItemKey,
    pub name: Option<String>,
}

/// What a question was about, for the line that stays.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub enum Brief {
    Leave { step: Step },
    Plan { plan: String },
    Choice { questions: Vec<AskedQuestion> },
}

impl Step {
    /// How long its texts are.
    pub fn bytes(&self) -> usize {
        let texts = [&self.command, &self.description].into_iter().flatten();
        let files = self.files.iter().map(String::len).sum::<usize>();
        let helper = self.helper.as_ref().map_or(0, |helper| {
            helper.id.as_str().len() + helper.name.as_ref().map_or(0, String::len)
        });
        self.tool.len() + files + helper + texts.map(String::len).sum::<usize>()
    }
}

impl Brief {
    /// How long its texts are.
    pub fn bytes(&self) -> usize {
        match self {
            Self::Leave { step } => step.bytes(),
            Self::Plan { plan } => plan.len(),
            Self::Choice { questions } => questions.iter().map(AskedQuestion::bytes).sum(),
        }
    }
}
