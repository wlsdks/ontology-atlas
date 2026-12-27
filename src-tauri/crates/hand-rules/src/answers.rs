use serde::{Deserialize, Serialize};

/// The first line of what an agent is told, before any word of an app.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Code {
    Looked,
    Changed,
    /// "Look again; do not do it again".
    NothingChangedYet,
    CannotTell,
    /// An act needs a look of that app in the same turn, by the helper that still lives.
    LookFirst,
    /// No request of a person or of Atlas is open in this conversation.
    NoTurn,
    /// The turn may read and not act.
    OnlyLooks,
    /// Not on the list, or refused; it is not to be reached another way either.
    NotPicked,
    WaitingForPerson,
    Never,
    PermissionOff,
    InFront,
    /// Another conversation has the hand in this app.
    InUse,
    StoppedByPerson,
    /// The person has turned every agent's use of this Mac off.
    TurnedOff,
    NotRunning,
    SeveralCopies,
    /// The helper is of another build than this Atlas, or is not there.
    RestartAtlas,
}

impl Code {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Looked => "looked",
            Self::Changed => "changed",
            Self::NothingChangedYet => "nothing_changed_yet",
            Self::CannotTell => "cannot_tell",
            Self::LookFirst => "look_first",
            Self::NoTurn => "no_turn",
            Self::OnlyLooks => "only_looks",
            Self::NotPicked => "not_picked",
            Self::WaitingForPerson => "waiting_for_person",
            Self::Never => "never",
            Self::PermissionOff => "permission_off",
            Self::InFront => "in_front",
            Self::InUse => "in_use",
            Self::StoppedByPerson => "stopped_by_person",
            Self::TurnedOff => "turned_off",
            Self::NotRunning => "not_running",
            Self::SeveralCopies => "several_copies",
            Self::RestartAtlas => "restart_atlas",
        }
    }
}

/// The last line of each answer after a turn's first act, by which the page finds the turn of a record.
pub fn record_line(record: &str) -> String {
    format!("atlas-record: {record}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_is_told_with_the_word_it_is_kept_with() {
        for code in [Code::Looked, Code::NothingChangedYet, Code::RestartAtlas] {
            let kept = serde_json::to_string(&code).expect("writes");
            assert_eq!(kept, format!("\"{}\"", code.as_str()));
        }
        assert_eq!(record_line("7f"), "atlas-record: 7f");
    }
}
