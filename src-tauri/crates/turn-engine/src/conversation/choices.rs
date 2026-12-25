//! The models and modes a conversation offers, and the ones it is in.

use super::adapter::{Adapter, ModeKind};
use crate::protocol::client::OpenedSession;
use crate::protocol::wire::{ModeChoice, ModeId, ModelId};

/// What the program offers. A mode that would let writes through unasked is left out, so the
/// conversation may be in one that is not here.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Offers {
    pub models: Vec<Offered<ModelId>>,
    pub modes: Vec<Offered<ModeId>>,
    /// The modes nobody has measured.
    pub unchecked_modes: Vec<ModeId>,
    /// Modes the program listed without a name to set them by.
    pub unnamed_modes: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Offered<Id> {
    pub id: Id,
    pub name: String,
    pub description: Option<String>,
}

impl Offers {
    pub(super) fn read(opened: &OpenedSession, adapter: &Adapter) -> Self {
        let models = opened.opened.models.as_ref();
        let models = models.and_then(|models| models.available_models.as_deref());
        let models = models.unwrap_or_default().iter().filter_map(|model| {
            let id = model.id().filter(|id| !id.as_str().is_empty())?;
            Some(Offered::new(
                id.clone(),
                id.as_str(),
                model.name.as_deref(),
                model.description.clone(),
            ))
        });
        let listed = listed_modes(opened);
        let mut offers = Self {
            models: models.collect(),
            ..Self::default()
        };
        for mode in listed {
            let Some(id) = mode.id.as_ref().filter(|id| !id.as_str().trim().is_empty()) else {
                offers.unnamed_modes += 1;
                continue;
            };
            let kind = (adapter.mode_kind)(listed, id);
            if !kind.is_offered() || offers.has_mode(id) {
                continue;
            }
            if kind == ModeKind::Unchecked {
                offers.unchecked_modes.push(id.clone());
            }
            let name = mode.name.as_deref();
            let offered = Offered::new(id.clone(), id.as_str(), name, mode.description.clone());
            offers.modes.push(offered);
        }
        offers
    }

    pub(super) fn has_mode(&self, id: &ModeId) -> bool {
        self.modes.iter().any(|mode| mode.id == *id)
    }

    /// With a mode the program went into and never listed.
    pub(super) fn with_unlisted(&self, id: &ModeId) -> Self {
        let mut offers = self.clone();
        let unlisted = Offered::new(id.clone(), id.as_str(), None, None);
        offers.modes.push(unlisted);
        offers.unchecked_modes.push(id.clone());
        offers
    }
}

impl<Id> Offered<Id> {
    fn new(id: Id, id_text: &str, name: Option<&str>, description: Option<String>) -> Self {
        let name = name.filter(|name| !name.trim().is_empty());
        Self {
            name: name.unwrap_or(id_text).to_string(),
            id,
            description,
        }
    }
}

/// Every mode as the program sent it, hidden ones too: a kind is judged on the whole list.
pub(super) fn listed_modes(opened: &OpenedSession) -> &[ModeChoice] {
    let modes = opened.opened.modes.as_ref();
    let modes = modes.and_then(|modes| modes.available_modes.as_deref());
    modes.unwrap_or_default()
}
