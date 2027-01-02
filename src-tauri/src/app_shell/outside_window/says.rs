//! What Moru's card says: who it is, what is the matter, and its two buttons.

use super::calls::{Call, Why};
use super::sessions::{Wish, short};
use super::spelled_out::on_one_line;
use super::words::{Language, Phrase};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::app_shell) struct Says {
    pub(in crate::app_shell) name: String,
    pub(in crate::app_shell) what: String,
    pub(in crate::app_shell) opens: String,
    pub(in crate::app_shell) leaves: String,
}

impl Says {
    pub(in crate::app_shell) fn of(call: &Call, is_long: bool, language: Language) -> Self {
        let leaves = match call.why {
            Why::Waits(_) => Phrase::Later,
            Why::Failed | Why::Ended { .. } => Phrase::Close,
        };
        Self::in_words(of_a_session(call, is_long, language), leaves, language)
    }

    pub(in crate::app_shell) fn in_words(
        (name, what): (String, String),
        leaves: Phrase<'_>,
        language: Language,
    ) -> Self {
        Self {
            name: on_one_line(&name),
            what,
            opens: Phrase::Open.say(language),
            leaves: leaves.say(language),
        }
    }

    pub(in crate::app_shell) fn spoken(&self) -> String {
        format!("{}. {}", short(&self.name), self.what)
    }
}

fn of_a_session(call: &Call, is_long: bool, language: Language) -> (String, String) {
    let session = &call.session;
    let name = match &session.worktree {
        Some(worktree) => format!("{} · {worktree}", session.project),
        None => session.project.clone(),
    };
    let what = match call.why {
        Why::Waits(wish) => {
            // With more of them the length would have no room.
            let what = match (wish, is_long && call.others == 0) {
                (Wish::Leave, false) => Phrase::WaitsForLeave { since: None },
                (Wish::Answer, false) => Phrase::WaitsForAnswer { since: None },
                (Wish::Leave, true) => Phrase::StillWaitsForLeave,
                (Wish::Answer, true) => Phrase::StillWaitsForAnswer,
            };
            let what = language.sentence(&what.say(language));
            if call.others > 0 {
                let count = call.others;
                format!("{what} · {}", Phrase::MoreWait { count }.say(language))
            } else {
                what
            }
        }
        Why::Failed => Phrase::StoppedByAnError.say(language),
        Why::Ended { minutes } => {
            language.sentence(&Phrase::FinishedAfter { minutes }.say(language))
        }
    };
    (name, what)
}
