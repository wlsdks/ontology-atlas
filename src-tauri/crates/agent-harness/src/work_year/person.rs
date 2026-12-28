//! Who the person is: the name and the address this repository's Git is set to. Both are compared
//! here and go nowhere else.

use icu_normalizer::ComposingNormalizer;

pub(super) struct Person {
    address: Option<String>,
    name: Option<String>,
}

impl Person {
    /// `None` when neither is set.
    pub(super) fn configured(address: Option<String>, name: Option<String>) -> Option<Self> {
        let address = address.and_then(|address| spelling(&address));
        let name = name.and_then(|name| spelling(&name));
        (address.is_some() || name.is_some()).then_some(Self { address, name })
    }

    pub(super) fn has_address(&self, address: &str) -> bool {
        self.address.is_some() && self.address == spelling(address)
    }

    pub(super) fn has_name(&self, name: &str) -> bool {
        self.name.is_some() && self.name == spelling(name)
    }
}

/// `None` for an empty one, which is nobody's. A Mac may write a name decomposed.
fn spelling(text: &str) -> Option<String> {
    let text = text.trim();
    (!text.is_empty()).then(|| {
        ComposingNormalizer::new_nfc()
            .normalize(text)
            .to_lowercase()
    })
}
