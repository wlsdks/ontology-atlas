use std::collections::HashMap;
use std::sync::Arc;

use keyring_core::{CredentialStore, Entry, Error};

use super::place::Place;
use super::{KeptItem, NotWritten, PICKS_STAND_IN};
use crate::picks::NotRead;

/// The person finds it in Keychain Access under the name Atlas's other items have.
const SERVICE: &str = "Ontology Atlas";

/// What an item holds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Holds {
    Picks,
    /// Whether the hand is off.
    Off,
}

impl Holds {
    const fn account(self) -> &'static str {
        match self {
            Self::Picks => "mac-hand-picks",
            Self::Off => "mac-hand-off",
        }
    }
}

/// Of this Mac alone. An Atlas that opens at login, or that an update starts while the screen is locked,
/// reads it too: one that could not would begin with the hand off.
const OF_THIS_MAC: [(&str, &str); 1] = [("access-policy", "after-first-unlock-this-device-only")];

pub(crate) struct Keychain {
    store: Arc<CredentialStore>,
    modifiers: HashMap<&'static str, &'static str>,
    holds: Holds,
}

/// One keychain, whose items share it.
#[derive(Clone)]
pub(crate) struct Keychains {
    store: Arc<CredentialStore>,
    is_out_of_reach: bool,
}

impl Keychains {
    /// Building it asks no keychain for anything.
    pub(crate) fn open(place: &Place) -> Option<Self> {
        let opened = if PICKS_STAND_IN {
            Self::among(place, in_memory, |_| in_memory())
        } else {
            Self::among(place, login_keychain, out_of_reach)
        };
        opened.ok()
    }

    /// The one keychain of `place`; the other is not looked at, so what lies there is never a choice.
    fn among(
        place: &Place,
        login: impl FnOnce() -> Result<Arc<CredentialStore>, Error>,
        protected: impl FnOnce(&str) -> Result<Arc<CredentialStore>, Error>,
    ) -> Result<Self, Error> {
        Ok(match place {
            Place::Login => Self {
                store: login()?,
                is_out_of_reach: false,
            },
            Place::OutOfReach { group } => Self {
                store: protected(group)?,
                is_out_of_reach: true,
            },
        })
    }

    pub(crate) fn picks(&self) -> Keychain {
        self.item(Holds::Picks)
    }

    /// `None` where another program could write it as well as the file: there the file alone says Off, and
    /// macOS asks nobody about an item as Atlas starts.
    pub(crate) fn off(&self) -> Option<Keychain> {
        self.is_out_of_reach.then(|| self.item(Holds::Off))
    }

    fn item(&self, holds: Holds) -> Keychain {
        // Neither the login keychain nor the one in memory takes a policy.
        let has_policy = self.is_out_of_reach && !PICKS_STAND_IN;
        Keychain {
            store: Arc::clone(&self.store),
            modifiers: OF_THIS_MAC.into_iter().filter(|_| has_policy).collect(),
            holds,
        }
    }
}

impl Keychain {
    fn entry(&self) -> Result<Entry, Error> {
        self.store
            .build(SERVICE, self.holds.account(), Some(&self.modifiers))
    }
}

impl KeptItem for Keychain {
    fn text(&self) -> Result<Option<String>, NotRead> {
        match self.entry().and_then(|entry| entry.get_password()) {
            Ok(text) => Ok(Some(text)),
            Err(Error::NoEntry) => Ok(None),
            Err(error) => {
                log::warn!("{:?} of the hand is not read: {error}", self.holds);
                Err(NotRead::Unreadable)
            }
        }
    }

    fn write(&self, text: &str) -> Result<(), NotWritten> {
        let written = self.entry().and_then(|entry| entry.set_password(text));
        written.map_err(|error| {
            log::warn!("{:?} of the hand is not kept: {error}", self.holds);
            NotWritten
        })
    }
}

fn in_memory() -> Result<Arc<CredentialStore>, Error> {
    let made: Arc<CredentialStore> = keyring_core::mock::Store::new()?;
    Ok(made)
}

#[cfg(target_os = "macos")]
fn login_keychain() -> Result<Arc<CredentialStore>, Error> {
    let store: Arc<CredentialStore> = apple_native_keyring_store::keychain::Store::new()?;
    Ok(store)
}

/// An empty group would mean the app's first one to the store, so it is refused.
#[cfg(target_os = "macos")]
fn out_of_reach(group: &str) -> Result<Arc<CredentialStore>, Error> {
    if group.is_empty() {
        return Err(Error::NoDefaultStore);
    }
    let named = HashMap::from([("access-group", group), ("cloud-sync", "false")]);
    let store: Arc<CredentialStore> =
        apple_native_keyring_store::protected::Store::new_with_configuration(&named)?;
    Ok(store)
}

#[cfg(not(target_os = "macos"))]
fn login_keychain() -> Result<Arc<CredentialStore>, Error> {
    Err(Error::NoDefaultStore)
}

#[cfg(not(target_os = "macos"))]
fn out_of_reach(_: &str) -> Result<Arc<CredentialStore>, Error> {
    Err(Error::NoDefaultStore)
}

#[cfg(test)]
mod tests {
    use hand_rules::names::AppPicked;

    use super::*;
    use crate::picks_item::{KeptPicks, NotChanged, read};
    use crate::planted::installed;

    fn out_of_reach_in_memory() -> Place {
        Place::OutOfReach {
            group: "TEAM123456.atlas.hand-choices".into(),
        }
    }

    fn picks_in(place: &Place) -> Keychain {
        Keychains::open(place).expect("a store in memory").picks()
    }

    fn notes() -> AppPicked {
        AppPicked {
            app: installed("com.apple.notes", "메모").copy,
            name: "메모".into(),
            requirement: String::new(),
            at_ms: 7,
        }
    }

    /// The tests of this crate and of the app reach a store in memory alone.
    #[test]
    fn a_pick_is_kept_in_one_item_and_read_back() {
        const { assert!(PICKS_STAND_IN) };
        for place in [Place::Login, out_of_reach_in_memory()] {
            keeps_one_pick(&picks_in(&place));
        }
    }

    fn keeps_one_pick(keychain: &Keychain) {
        assert!(read(keychain).expect("no item yet").all().is_empty());
        KeptPicks::default()
            .change(keychain, |picks| picks.add(notes()))
            .expect("picked");
        assert_eq!(read(keychain).expect("reads").all(), [notes()]);
        KeptPicks::default()
            .change(keychain, |picks| picks.remove(&notes().app.id))
            .expect("removed");
        assert!(read(keychain).expect("reads").all().is_empty());
    }

    #[test]
    fn a_newer_or_a_damaged_item_is_left_as_it_is() {
        let keychain = picks_in(&Place::Login);
        for (text, why) in [
            (r#"{"v":2,"picks":[]}"#, NotRead::Newer),
            ("damaged", NotRead::Unreadable),
        ] {
            keychain.write(text).expect("planted");
            let refused = KeptPicks::default().change(&keychain, |picks| picks.add(notes()));
            assert_eq!(refused.err(), Some(NotChanged::NotRead(why)));
            assert_eq!(keychain.text().expect("reads").as_deref(), Some(text));
        }
    }

    /// The attack: a pick is planted where any program can write, before or beside an Atlas that is signed for
    /// the keychain out of reach.
    #[test]
    fn what_lies_in_the_login_keychain_is_no_pick_of_an_atlas_signed_for_the_other() {
        let login = in_memory().expect("a store in memory");
        let opened = |place: &Place| {
            Keychains::among(place, || Ok(Arc::clone(&login)), |_| in_memory()).expect("opened")
        };
        KeptPicks::default()
            .change(&opened(&Place::Login).picks(), |picks| picks.add(notes()))
            .expect("planted");
        let trial = opened(&Place::Login);
        assert_eq!(read(&trial.picks()).expect("reads").all(), [notes()]);
        assert!(trial.off().is_none());
        let signed = opened(&out_of_reach_in_memory());
        assert!(read(&signed.picks()).expect("reads").all().is_empty());
    }

    #[test]
    fn the_picks_and_off_are_two_items() {
        let both = Keychains::open(&out_of_reach_in_memory()).expect("a store in memory");
        let off = both.off().expect("its own item");
        off.write("off").expect("kept");
        assert_eq!(both.picks().text(), Ok(None));
        assert_eq!(off.text(), Ok(Some("off".into())));
    }

    /// Only the objects are made: neither asks a keychain before it is read or written.
    #[cfg(target_os = "macos")]
    #[test]
    fn an_item_out_of_reach_names_its_group_and_stays_on_this_mac() {
        use apple_native_keyring_store::protected::{AccessPolicy, Cred};

        let group = "TEAM123456.atlas.hand-choices";
        let item = Keychain {
            store: out_of_reach(group).expect("a store"),
            modifiers: OF_THIS_MAC.into(),
            holds: Holds::Picks,
        };
        let entry = item.entry().expect("an entry");
        let cred: &Cred = entry.as_any().downcast_ref().expect("of that store");
        assert_eq!(cred.access_group.as_deref(), Some(group));
        assert_eq!(
            cred.access_policy,
            AccessPolicy::AfterFirstUnlockThisDeviceOnly
        );
        assert!(!cred.cloud_synchronize);
        assert!(out_of_reach("").is_err());
    }
}
