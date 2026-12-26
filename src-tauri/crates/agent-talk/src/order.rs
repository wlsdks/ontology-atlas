use atlas_contract::wire;

use crate::RightToAnswer;

/// What a conversation has its runner do. What came of it is only what the runner says afterwards.
///
/// `Noted` is the proof that the line of a leave is on the disk, made by whoever writes the act log. A
/// refusal lets nothing go and needs none.
pub enum Order<Noted> {
    LetGo {
        right: RightToAnswer,
        leave: Leave,
        noted: Noted,
    },
    Refuse {
        right: RightToAnswer,
        /// For the agent, word for word.
        reason: String,
    },
}

#[derive(Clone, PartialEq, Eq)]
pub enum Leave {
    /// For a plan, each step of it that needs leave still asks for it.
    Once,
    /// To each question in its place what was picked, or the person's own words.
    Choice { picked: Vec<Vec<String>> },
}

/// Whose answer a question got, as far as whoever gave it says.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnsweredBy {
    Person,
    /// A setting the person chose before let it go.
    Setting,
    /// The rule of the screen that shows the conversation.
    ScreenRule,
    /// Atlas's own rule for a plain lookup. No page can say this of itself.
    Rule,
}

/// What a runner can do, as data: nobody asks which program it runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Can {
    pub answers: Answers,
}

/// Where a question can be answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answers {
    HereOnly,
    HereOrElsewhere,
}
