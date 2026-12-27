//! What the page is told of the hand, as it draws it. The words of `hand-rules` go to the helper and
//! into the record; here they take the spelling of the page.

use atlas_contract::{Millis, Moment, wire};
use hand_rules::ending as rules;
use hand_rules::names::{AppPicked, BundleId};
use hand_rules::shut;
use hand_rules::wire::Permission;
use turn_door::ConversationKey;
use uuid::Uuid;

use crate::system_calls::installed_apps::InstalledApp;

/// The bundle identifier of an app.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct AppId(String);

/// The conversation an agent's call came from: the id its panel knows it by in a chat, its terminal in Work.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HandConversation(String);

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HandAskId(String);

/// The id the last line of an agent's answer names after `atlas-record: `.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct HandRecordId(String);

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct AppName {
    pub(crate) id: AppId,
    pub(crate) name: String,
}

/// What macOS lets the helper do in one app.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum HandPermission {
    Allowed,
    /// Other apps are allowed, and this one is not yet.
    ThisAppNot,
    Off,
    /// Nobody has asked macOS since Atlas started: only a running helper can tell.
    Unknown,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PickRow {
    pub(crate) id: AppId,
    pub(crate) name: String,
    pub(crate) permission: HandPermission,
    /// What the last turn on this app came to.
    pub(crate) last: Option<LastTurn>,
    /// Nobody known made it or it can run any code, so this pick counts also while every app is allowed.
    pub(crate) needs_own_yes: bool,
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct LastTurn {
    pub(crate) ending: EndingWord,
    pub(crate) ended_at: Moment,
}

/// Why the hand cannot work, or knows no pick, whatever the person picks.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum HandTrouble {
    /// The list of picked apps was written by a newer Atlas, and is left as it is.
    PicksOfANewerAtlas,
    PicksNotReadable,
    /// This Atlas has no signing certificate, so Atlas Hand would not answer it.
    AtlasNotSigned,
}

/// Whether agents may use the apps of this Mac at all.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HandSwitch {
    pub(crate) is_on: bool,
    /// `false` where this Mac did not keep it: the next Atlas may begin with it on, or off where it is on. `null`
    /// until the disk, and the keychain where Atlas is signed for it, have answered.
    pub(crate) is_kept: Option<bool>,
    /// What acted last as it was turned off, until it is on again. Its steps are in `atWork`, and in the
    /// newest record of that conversation and app once the turn is over.
    pub(crate) stopped: Option<StoppedWork>,
}

/// Whether agents are asked about no app beside those that need a yes of their own.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct HandEveryApp {
    /// Never `true` before the person's choices are read.
    pub(crate) is_allowed: bool,
    /// `false` where the keychain did not take Off: the next Atlas may begin with every app allowed. `null` until
    /// it has answered.
    pub(crate) is_kept: Option<bool>,
}

/// The small window on the screen that says the same as the switch, whatever Atlas shows.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct HandControl {
    /// As the person wants it. It comes with the first app they pick, or once they allow every app.
    pub(crate) is_shown: bool,
    /// Control, Command and the full stop turn the hand off and on from any app now.
    pub(crate) has_keys: bool,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct StoppedWork {
    pub(crate) conversation: HandConversation,
    pub(crate) app: AppName,
}

/// An agent that wants to use an app the person has not answered for.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HandAsk {
    pub(crate) id: HandAskId,
    pub(crate) conversation: HandConversation,
    pub(crate) app: AppName,
    pub(crate) agent: String,
    /// The place of an app neither Apple nor a Developer ID has signed. Its name is then anybody's word, so
    /// the page shows its identifier and this. `null` for one with a known signer.
    pub(crate) unknown_signer_place: Option<String>,
    /// The app can run any code, so an agent in it could do whatever the person can.
    pub(crate) runs_code: bool,
    pub(crate) asked_at: Moment,
    /// Another app was read in this turn.
    pub(crate) also_read: Option<AppName>,
}

/// What a call of the hand is held for.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum HandWaits {
    Nothing,
    Person,
    /// The person is in the app themselves.
    Front,
    Permission,
    /// macOS lets the helper into chosen apps alone. It asks the person about one set to "Ask First", and says
    /// nothing of one that was not chosen.
    AppPermission,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HandAtWork {
    pub(crate) conversation: HandConversation,
    pub(crate) app: AppName,
    pub(crate) began_at: Moment,
    pub(crate) last_act_at: Moment,
    pub(crate) waits: HandWaits,
    /// The person stopped it. It does nothing more there until they let it go on or write.
    pub(crate) is_stopped: bool,
    /// `false` once the agent has answered, while something still waits for the person.
    pub(crate) is_turn_open: bool,
    pub(crate) steps: Vec<HandStep>,
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ActKind {
    /// The app itself, which did not run.
    Open,
    Press,
    Write,
    Set,
    Menu,
    Key,
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StepBecame {
    /// It went out, and no answer is there yet.
    Sent,
    Changed,
    Nothing,
    Unknown,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HandStep {
    pub(crate) n: u32,
    pub(crate) act: ActKind,
    /// The part, the menu's last word, the key or the app that was opened.
    pub(crate) part: String,
    /// What was written, 80 letters.
    pub(crate) text: Option<String>,
    pub(crate) became: StepBecame,
    /// The name of the first new part that has one.
    pub(crate) what: Option<String>,
}

/// What a turn's acts in one app came to, as Atlas read it and never as the agent told it.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum HandEnding {
    /// The only one with a tick.
    Shown {
        what: String,
        within: Option<String>,
    },
    /// Something is different, and nobody says that it is what was wanted.
    Changed {
        after: String,
        new: Option<String>,
    },
    NothingChanged {
        after: String,
    },
    CannotTell,
    OnlyLooked,
    Stopped {
        /// The act that was already on its way.
        sent: Option<String>,
    },
    WaitsForFront,
    PermissionOff,
}

/// Which `HandEnding` it was, without its words.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum EndingWord {
    Shown,
    Changed,
    NothingChanged,
    CannotTell,
    OnlyLooked,
    Stopped,
    WaitsForFront,
    PermissionOff,
}

/// One turn on one app.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HandRecord {
    pub(crate) id: HandRecordId,
    pub(crate) conversation: HandConversation,
    pub(crate) app: AppName,
    pub(crate) started_at: Moment,
    pub(crate) took_ms: Millis,
    pub(crate) steps: Vec<HandStep>,
    pub(crate) ending: HandEnding,
    /// When Atlas looked for the last time.
    pub(crate) read_at: Option<Moment>,
    /// Held in memory only, so it is gone once Atlas has quit.
    pub(crate) seen: Option<SeenRows>,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SeenRows {
    pub(crate) within: Option<String>,
    pub(crate) rows: Vec<SeenRow>,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SeenRow {
    pub(crate) text: String,
    pub(crate) is_new: bool,
}

/// Why an app cannot be picked.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ShutFor {
    Terminal,
    Editor,
    Passwords,
    SystemSettings,
    AiApp,
    Finder,
    Browser,
    Atlas,
}

impl AppId {
    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<&BundleId> for AppId {
    fn from(id: &BundleId) -> Self {
        Self(id.as_str().to_owned())
    }
}

impl From<&AppPicked> for AppName {
    fn from(picked: &AppPicked) -> Self {
        Self {
            id: AppId::from(&picked.app.id),
            name: picked.name.clone(),
        }
    }
}

impl From<&InstalledApp> for AppName {
    fn from(app: &InstalledApp) -> Self {
        Self {
            id: AppId::from(&app.copy.id),
            name: app.name.clone(),
        }
    }
}

impl From<Uuid> for HandAskId {
    fn from(id: Uuid) -> Self {
        Self(id.to_string())
    }
}

impl From<Uuid> for HandRecordId {
    fn from(id: Uuid) -> Self {
        Self(id.to_string())
    }
}

impl From<Permission> for HandPermission {
    fn from(is: Permission) -> Self {
        match is {
            Permission::Allowed => Self::Allowed,
            Permission::ThisAppNot => Self::ThisAppNot,
            Permission::Off => Self::Off,
        }
    }
}

/// A clock set past the year 9999 reads as 1970.
pub(crate) fn moment(at_ms: i64) -> Moment {
    let at = Moment::at_epoch_ms(at_ms).or_else(|| Moment::at_epoch_ms(0));
    at.expect("1970 can be written")
}

impl From<&ConversationKey> for HandConversation {
    fn from(key: &ConversationKey) -> Self {
        Self(key.id.to_string())
    }
}

impl From<rules::HandStep> for HandStep {
    fn from(step: rules::HandStep) -> Self {
        Self {
            n: step.n,
            act: match step.act {
                rules::ActKind::Open => ActKind::Open,
                rules::ActKind::Press => ActKind::Press,
                rules::ActKind::Write => ActKind::Write,
                rules::ActKind::Set => ActKind::Set,
                rules::ActKind::Menu => ActKind::Menu,
                rules::ActKind::Key => ActKind::Key,
            },
            part: step.part,
            text: step.text,
            became: match step.became {
                rules::Became::Sent => StepBecame::Sent,
                rules::Became::Changed => StepBecame::Changed,
                rules::Became::Nothing => StepBecame::Nothing,
                rules::Became::Unknown => StepBecame::Unknown,
            },
            what: step.what,
        }
    }
}

impl From<rules::Ending> for HandEnding {
    fn from(ending: rules::Ending) -> Self {
        match ending {
            rules::Ending::Shown { what, within } => Self::Shown { what, within },
            rules::Ending::Changed { after, new } => Self::Changed { after, new },
            rules::Ending::NothingChanged { after } => Self::NothingChanged { after },
            rules::Ending::CannotTell => Self::CannotTell,
            rules::Ending::OnlyLooked => Self::OnlyLooked,
            rules::Ending::Stopped { sent } => Self::Stopped { sent },
            rules::Ending::WaitsForFront => Self::WaitsForFront,
            rules::Ending::PermissionOff => Self::PermissionOff,
        }
    }
}

impl From<&HandEnding> for EndingWord {
    fn from(ending: &HandEnding) -> Self {
        match ending {
            HandEnding::Shown { .. } => Self::Shown,
            HandEnding::Changed { .. } => Self::Changed,
            HandEnding::NothingChanged { .. } => Self::NothingChanged,
            HandEnding::CannotTell => Self::CannotTell,
            HandEnding::OnlyLooked => Self::OnlyLooked,
            HandEnding::Stopped { .. } => Self::Stopped,
            HandEnding::WaitsForFront => Self::WaitsForFront,
            HandEnding::PermissionOff => Self::PermissionOff,
        }
    }
}

impl From<shut::ShutFor> for ShutFor {
    fn from(shut_for: shut::ShutFor) -> Self {
        match shut_for {
            shut::ShutFor::Terminal => Self::Terminal,
            shut::ShutFor::Editor => Self::Editor,
            shut::ShutFor::Passwords => Self::Passwords,
            shut::ShutFor::SystemSettings => Self::SystemSettings,
            shut::ShutFor::AiApp => Self::AiApp,
            shut::ShutFor::Finder => Self::Finder,
            shut::ShutFor::Browser => Self::Browser,
            shut::ShutFor::Atlas => Self::Atlas,
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use turn_door::Road;
    use uuid::Uuid;

    use super::*;

    #[test]
    fn an_ending_is_told_with_the_word_a_row_of_its_app_has() {
        let endings = [
            rules::Ending::Shown {
                what: "우유".into(),
                within: Some("장보기".into()),
            },
            rules::Ending::Changed {
                after: "저장".into(),
                new: None,
            },
            rules::Ending::NothingChanged {
                after: "등록".into(),
            },
            rules::Ending::CannotTell,
            rules::Ending::OnlyLooked,
            rules::Ending::Stopped { sent: None },
            rules::Ending::WaitsForFront,
            rules::Ending::PermissionOff,
        ];
        for ending in endings {
            let told = HandEnding::from(ending);
            let word = serde_json::to_value(EndingWord::from(&told)).expect("writes");
            assert_eq!(serde_json::to_value(&told).expect("writes")["kind"], word);
        }
    }

    #[test]
    fn a_step_of_the_record_is_told_to_the_page_whole() {
        let step = rules::HandStep {
            n: 3,
            act: rules::ActKind::Write,
            part: "새로운 미리 알림".into(),
            text: Some("우유".into()),
            became: rules::Became::Sent,
            what: None,
        };
        assert_eq!(
            serde_json::to_value(HandStep::from(step)).expect("writes"),
            json!({
                "n": 3, "act": "write", "part": "새로운 미리 알림", "text": "우유",
                "became": "sent", "what": null,
            })
        );
    }

    #[test]
    fn a_conversation_is_named_as_its_chat_names_it() {
        let key = ConversationKey {
            road: Road::Chat,
            id: Uuid::nil(),
        };
        assert_eq!(
            HandConversation::from(&key).0,
            "00000000-0000-0000-0000-000000000000"
        );
    }
}
