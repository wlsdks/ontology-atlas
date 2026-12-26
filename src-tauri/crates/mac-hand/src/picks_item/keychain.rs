use std::sync::Arc;

use keyring_core::{CredentialStore, Entry, Error};

use super::{NotWritten, PICKS_STAND_IN, PicksItem};
use crate::picks::NotRead;

/// The person finds it in Keychain Access under the name Atlas's other items have.
const SERVICE: &str = "Ontology Atlas";
const ACCOUNT: &str = "mac-hand-picks";

pub(crate) struct Keychain(Arc<CredentialStore>);

impl Keychain {
    /// Building it asks the Keychain for nothing.
    pub(crate) fn open() -> Option<Self> {
        let store = if PICKS_STAND_IN {
            in_memory()
        } else {
            login_keychain()
        };
        store.ok().map(Self)
    }

    fn entry(&self) -> Result<Entry, Error> {
        Entry::new_in_store(&self.0, SERVICE, ACCOUNT)
    }
}

impl PicksItem for Keychain {
    fn text(&self) -> Result<Option<String>, NotRead> {
        match self.entry().and_then(|entry| entry.get_password()) {
            Ok(text) => Ok(Some(text)),
            Err(Error::NoEntry) => Ok(None),
            Err(_) => Err(NotRead::Unreadable),
        }
    }

    fn write(&self, text: &str) -> Result<(), NotWritten> {
        let written = self.entry().and_then(|entry| entry.set_password(text));
        written.map_err(|_| NotWritten)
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

#[cfg(not(target_os = "macos"))]
fn login_keychain() -> Result<Arc<CredentialStore>, Error> {
    Err(Error::NoDefaultStore)
}

#[cfg(test)]
mod tests {
    use hand_rules::names::AppPicked;

    use super::super::{KeptPicks, NotChanged, read};
    use super::*;
    use crate::planted::installed;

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
        let keychain = Keychain::open().expect("a store in memory");
        assert!(read(&keychain).expect("no item yet").all().is_empty());
        KeptPicks::default()
            .change(&keychain, |picks| picks.add(notes()))
            .expect("picked");
        assert_eq!(read(&keychain).expect("reads").all(), [notes()]);
        KeptPicks::default()
            .change(&keychain, |picks| picks.remove(&notes().app.id))
            .expect("removed");
        assert!(read(&keychain).expect("reads").all().is_empty());
    }

    #[test]
    fn a_newer_or_a_damaged_item_is_left_as_it_is() {
        let keychain = Keychain::open().expect("a store in memory");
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
}
