//! What Claude Code asks the person, as its hook for a request for leave reports it, and their answer.
//! The hook waits for the answer beside the question on the terminal, so either place can give it.
//!
//! A request is held in memory while its hook waits and never written down. A program in the terminal
//! can put a request here as well; an answer to it reaches that program alone. It can also take the
//! place of Atlas and answer Claude Code itself, as any program of the account can that writes Claude
//! Code's own settings: this is no guard against one.

use std::fmt;
use std::sync::Arc;
use std::time::SystemTime;

use serde_json::{Map, Value};
use uuid::Uuid;

/// Is told whenever a request came or went, on a thread that nothing waits for.
pub type AsksChanged = Arc<dyn Fn() + Send + Sync>;

/// One request that waits for the person.
#[derive(Clone, PartialEq)]
pub struct Ask {
    pub id: Uuid,
    pub asked_at: SystemTime,
    /// The folder Claude Code works in, as it says itself.
    pub folder: Option<String>,
    pub what: Asked,
}

/// Never what is asked, which is the person's and the agent's own words.
impl fmt::Debug for Ask {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Ask")
            .field("id", &self.id)
            .finish_non_exhaustive()
    }
}

#[derive(Clone, PartialEq)]
pub enum Asked {
    /// Leave to use `tool` with `input`, all of which the person has to see.
    Leave {
        tool: String,
        input: Map<String, Value>,
    },
    /// Leave to carry out a plan, in Markdown, all of which the person has to see: Claude Code takes no
    /// leave on the terminal for one too long to show there.
    Plan {
        plan: String,
    },
    Choice {
        questions: Vec<Question>,
    },
}

#[derive(Clone, PartialEq, Eq)]
pub struct Question {
    /// No two of a request are the same: an answer is given by it.
    pub text: String,
    pub header: String,
    pub takes_several: bool,
    pub options: Vec<Choice>,
}

#[derive(Clone, PartialEq, Eq)]
pub struct Choice {
    pub label: String,
    pub description: String,
}

#[derive(Clone, PartialEq, Eq)]
pub enum Answer {
    /// For a plan, each step of it that needs leave still asks for it.
    AllowOnce,
    /// `reason` goes to Claude word for word.
    Refuse { reason: String },
    /// To each question in its place what was picked, or the person's own words.
    Choose { picked: Vec<Vec<String>> },
}

/// Never the person's words.
impl fmt::Debug for Answer {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::AllowOnce => "AllowOnce",
            Self::Refuse { .. } => "Refuse",
            Self::Choose { .. } => "Choose",
        })
    }
}

/// What became of an answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answered {
    /// The hook has it. Claude Code takes the first answer of the two places.
    Sent,
    /// The request waits here no more: it was answered already, the person went on in the terminal, or
    /// Claude Code ended. Nothing was sent.
    NotWaiting,
    /// It does not fit what is asked, such as leave for a choice. The request still waits.
    DoesNotFit,
}
