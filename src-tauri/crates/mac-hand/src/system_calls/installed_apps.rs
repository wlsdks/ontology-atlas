use confined_files::composed_name;
use hand_rules::names::AppCopy;
use hand_rules::shut::{Declares, ShutFor, shut_for};

/// One app of this computer, as its bundle tells it.
#[derive(Clone, Debug)]
pub(crate) struct InstalledApp {
    pub(crate) copy: AppCopy,
    /// As Finder shows it, in the person's language.
    pub(crate) name: String,
    /// The other names it goes by, as an agent may know it in English.
    pub(crate) also_named: Vec<String>,
    pub(crate) declares: Declares,
    pub(crate) is_running: bool,
}

/// What the signature of an app says.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Signature {
    /// What is true of this app and its later versions and of no other, in macOS's own language.
    pub(crate) requirement: String,
    /// Apple, its App Store, or a developer Apple gave a Developer ID.
    pub(crate) has_known_signer: bool,
}

impl InstalledApp {
    pub(crate) fn shut_for(&self) -> Option<ShutFor> {
        shut_for(&self.copy.id, self.declares)
    }

    /// `part` stands in one of its names; every app has an empty one.
    pub(crate) fn has_in_its_name(&self, part: &str) -> bool {
        let part = plain(part);
        let mut names = self.also_named.iter().chain([&self.name]);
        names.any(|name| plain(name).contains(&part))
    }

    /// Whether `called` is its identifier or one of its names, whole.
    pub(crate) fn is_called(&self, called: &str) -> bool {
        let called = plain(called);
        let mut names = self.also_named.iter().chain([&self.name]);
        !called.is_empty()
            && (self.copy.id.as_str() == called || names.any(|name| plain(name) == called))
    }
}

fn plain(name: &str) -> String {
    composed_name(name.trim()).to_lowercase()
}

/// The one copy that is meant by a name or an identifier, or why there is none.
pub(crate) enum Meant<'a> {
    One(&'a InstalledApp),
    Nothing,
    Several,
}

pub(crate) fn meant<'a>(installed: &'a [InstalledApp], called: &str) -> Meant<'a> {
    let mut those = installed.iter().filter(|app| app.is_called(called));
    match (those.next(), those.next()) {
        (None, _) => Meant::Nothing,
        (Some(one), None) => Meant::One(one),
        (Some(_), Some(_)) => Meant::Several,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::planted::installed;

    #[test]
    fn an_app_is_meant_by_its_identifier_or_a_whole_name_however_it_is_spelled() {
        let mut reminders = installed("com.apple.reminders", "미리 알림");
        reminders.also_named = vec!["Reminders".into()];
        let apps = vec![reminders, installed("com.apple.Notes", "메모")];
        // The second stands decomposed, as a disk gives it.
        let decomposed = confined_files::decomposed_name("미리 알림").into_owned();
        for called in [
            "미리 알림",
            &decomposed,
            " reminders ",
            "com.apple.Reminders",
        ] {
            let Meant::One(app) = meant(&apps, called) else {
                panic!("{called}");
            };
            assert_eq!(app.name, "미리 알림");
        }
        for called in ["미리", "com.apple", ""] {
            assert!(matches!(meant(&apps, called), Meant::Nothing));
        }
    }

    #[test]
    fn two_copies_of_one_identifier_are_nobodys_choice() {
        let mut copy = installed("com.apple.notes", "메모");
        copy.copy.path = "/Users/a/메모.app".into();
        let apps = vec![installed("com.apple.notes", "메모"), copy];
        assert!(matches!(meant(&apps, "메모"), Meant::Several));
    }
}
