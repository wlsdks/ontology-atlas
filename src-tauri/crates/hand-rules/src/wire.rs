use serde::{Deserialize, Serialize};

use crate::{
    acts::HandAct,
    names::{AppCopy, BundleId},
    seen::{ActSeen, LookSeen},
};

/// One JSON object a line, both ways. Atlas listens and the helper connects.
pub const VERSION: u8 = 1;

/// The helper's first line. One of another `build` is ended, and the bundle's own is started.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Hello {
    pub v: u8,
    /// `names::SERVER`.
    pub hello: String,
    pub build: String,
}

/// What the helper says without being asked.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "note", rename_all = "snake_case")]
pub enum Note {
    /// The person came to this app, or left it.
    InFront { app: BundleId, is: bool },
}

/// Any line of the helper.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum HelperLine {
    Hello(Hello),
    Note(Note),
    Told(Told),
}

/// Atlas to the helper. `id` only grows.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Ask {
    pub id: u64,
    #[serde(flatten)]
    pub what: AskOf,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "ask", rename_all = "snake_case")]
pub enum AskOf {
    /// For one app; without one, whether the helper reaches any. With `prompts` macOS may ask the person
    /// about the app, or puts the helper in its list; without it nobody sees anything of the question.
    Permission { app: Option<AppCopy>, prompts: bool },
    /// `requirement` is that of the pick: the app that runs has to meet it.
    Look { app: AppCopy, requirement: String },
    Act {
        app: AppCopy,
        requirement: String,
        act: HandAct,
        while_in_front: bool,
    },
    /// No act numbered below this starts any more. A later one may, so nothing lifts a stop.
    Stop {},
    /// That act alone does not start any more, and is refused at once where its turn has not come; one that
    /// has gone out goes on. Told as a stop is.
    CallBack { act: u64 },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Told {
    pub id: u64,
    #[serde(flatten)]
    pub what: ToldOf,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "told", rename_all = "snake_case")]
pub enum ToldOf {
    Permission {
        is: Permission,
    },
    Look {
        text: String,
        look: LookSeen,
    },
    Act {
        text: String,
        seen: ActSeen,
    },
    /// Nothing was sent.
    Refused {
        why: Why,
    },
    /// The act that may have been sent already. Without one nothing was, and nothing will be.
    Stopped {
        sent: Option<u64>,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Permission {
    Allowed,
    /// The crate's `OtherAppsOnly`.
    ThisAppNot,
    Off,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Why {
    Never,
    PermissionOff,
    NotRunning,
    /// What runs at the path of the picked app is signed otherwise.
    NotThePicked,
    InFront,
    Secret,
    Gone,
    Ambiguous,
    NotOffered,
    /// The app would do it in another of its windows than the one that was worked in.
    OtherWindow,
    Stopped,
    Failed,
}

#[cfg(test)]
mod tests {
    use serde::de::DeserializeOwned;

    use super::*;

    fn reads_back<Line: DeserializeOwned + Serialize>(line: &str) -> Line {
        let read: Line = serde_json::from_str(line).expect(line);
        assert_eq!(serde_json::to_string(&read).expect("writes"), line);
        read
    }

    #[test]
    fn every_ask_reads_back_as_it_was_written() {
        for line in [
            r#"{"id":1,"ask":"permission","app":{"id":"com.apple.reminders","path":"/System/Applications/Reminders.app"},"prompts":true}"#,
            r#"{"id":1,"ask":"permission","app":null,"prompts":false}"#,
            r#"{"id":2,"ask":"look","app":{"id":"com.apple.reminders","path":"/x"},"requirement":"anchor apple"}"#,
            r#"{"id":3,"ask":"act","app":{"id":"com.apple.reminders","path":"/x"},"requirement":"","act":{"act":"press","part":{"name":"등록","id":12}},"while_in_front":false}"#,
            r#"{"id":4,"ask":"stop"}"#,
            r#"{"id":5,"ask":"call_back","act":3}"#,
        ] {
            reads_back::<Ask>(line);
        }
    }

    #[test]
    fn every_line_of_the_helper_reads_back_as_its_own_kind() {
        let hello = reads_back(r#"{"v":1,"hello":"atlas-hand","build":"2.17.14"}"#);
        assert!(matches!(hello, HelperLine::Hello(_)));
        let note = reads_back(r#"{"note":"in_front","app":"com.apple.notes","is":true}"#);
        assert!(matches!(note, HelperLine::Note(_)));
        for line in [
            r#"{"id":1,"told":"permission","is":"this_app_not"}"#,
            r#"{"id":2,"told":"look","text":"메모","look":{"parts":[{"id":1,"depth":0,"role":"Window","name":"메모","whole":true}],"cut_short":false,"covered":false}}"#,
            r#"{"id":3,"told":"act","text":"","seen":{"outcome":"changed","as_asked":{"is":"no_end"},"part":null,"new":[],"after":null,"still_changing":false,"came_forward":false,"took_ms":12}}"#,
            r#"{"id":3,"told":"refused","why":"in_front"}"#,
            r#"{"id":3,"told":"refused","why":"not_the_picked"}"#,
            r#"{"id":4,"told":"stopped","sent":3}"#,
        ] {
            assert!(matches!(reads_back(line), HelperLine::Told(_)), "{line}");
        }
    }
}
