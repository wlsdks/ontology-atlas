//! Whether a program asks before it writes, by the mode it is in.

use agent_protocol::{ModeChoice, ModeId};

/// What was measured of a program's modes. Upper and lower case are one.
#[derive(Debug, Clone, Copy)]
pub struct ModeHabits {
    pub news: ModeNews,
    /// The modes measured to ask before each write, or to write nothing.
    pub asks: &'static [&'static str],
    /// The modes measured to let writes through unasked.
    pub never_asks: &'static [&'static str],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModeNews {
    /// It tells each change before it answers the call for it, so its answer alone confirms none.
    BeforeTheAnswer,
    /// It may tell nothing of a change Atlas asked for.
    MaybeNone,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModeKind {
    /// Measured to ask before each write, or to write nothing.
    Asks,
    /// Nobody has measured it: it may be chosen, and counts as one that may not ask.
    Unchecked,
    /// Measured to let writes through unasked. It is never offered.
    NeverAsks,
    /// The person's own set of permissions, of which nothing is known. It is never offered.
    Profile,
}

impl ModeKind {
    pub const fn is_offered(self) -> bool {
        matches!(self, Self::Asks | Self::Unchecked)
    }
}

const PROFILE: &str = "permission-profile:";

/// Kinds a program tells beside a mode: one approves for the person, the other stops asking.
const NEVER_ASKING_KINDS: [&str; 2] = ["auto_review", "full_access"];
/// The kinds that leave a measured mode what it was measured to be.
const PLAIN_KINDS: [&str; 2] = ["standard", PLAN];
const PLAN: &str = "plan";

impl ModeHabits {
    /// Whether `mode` is for a plan: a person who chose it wants nothing changed yet. A program may have
    /// such a mode under another name, and says so by its kind.
    pub fn plans(offered: &[ModeChoice], mode: &ModeId) -> bool {
        let wanted = plain(mode.as_str());
        let is_told_so = offered.iter().any(|choice| {
            let is_wanted = |id: &ModeId| plain(id.as_str()) == wanted;
            choice.id.as_ref().is_some_and(is_wanted) && kind_told(choice).as_deref() == Some(PLAN)
        });
        wanted == PLAN || is_told_so
    }

    /// Judged on the list the program offered: a mode that is not on it, or is on it twice, is never
    /// [`ModeKind::Asks`].
    pub fn kind(&self, offered: &[ModeChoice], mode: &ModeId) -> ModeKind {
        let wanted = plain(mode.as_str());
        if wanted.starts_with(PROFILE) {
            return ModeKind::Profile;
        }
        let is_wanted = |choice: &&ModeChoice| {
            let id = choice.id.as_ref();
            id.is_some_and(|id| plain(id.as_str()) == wanted)
        };
        let kinds: Vec<Option<String>> = offered.iter().filter(is_wanted).map(kind_told).collect();
        let is_among = |kind: &str, kinds: &[&str]| kinds.contains(&kind);
        let is_measured_in =
            |modes: &[&str]| modes.iter().any(|mode| mode.eq_ignore_ascii_case(&wanted));
        let mut told = kinds.iter().flatten();
        if is_measured_in(self.never_asks) || told.any(|kind| is_among(kind, &NEVER_ASKING_KINDS)) {
            return ModeKind::NeverAsks;
        }
        let is_plain = |kind: &Option<String>| {
            kind.as_ref()
                .is_none_or(|kind| is_among(kind, &PLAIN_KINDS))
        };
        match kinds.as_slice() {
            [kind] if is_measured_in(self.asks) && is_plain(kind) => ModeKind::Asks,
            _ => ModeKind::Unchecked,
        }
    }
}

fn plain(id: &str) -> String {
    id.trim().to_lowercase()
}

fn kind_told(choice: &ModeChoice) -> Option<String> {
    let kind = choice.meta.as_ref()?.member("kind")?.word()?;
    Some(plain(&kind))
}
