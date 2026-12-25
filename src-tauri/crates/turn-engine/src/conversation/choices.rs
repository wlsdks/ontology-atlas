//! The models and modes a conversation offers, and the ones it is in.

use crate::protocol::client::OpenedSession;
use agent_programs::{Adapter, ModeKind};
use agent_protocol::{ModeChoice, ModeId, ModelId};
use atlas_contract::{Count, wire};

/// What the program offers. A mode that would let writes through unasked is left out, so the
/// conversation may be in one that is not here.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
#[wire(output)]
pub struct Offers {
    pub models: Vec<OfferedModel>,
    pub modes: Vec<OfferedMode>,
    /// The modes nobody has measured.
    pub unchecked_modes: Vec<ModeId>,
    /// Modes the program listed without a name to set them by.
    pub unnamed_modes: Count,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct OfferedModel {
    pub id: ModelId,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct OfferedMode {
    pub id: ModeId,
    pub name: String,
    pub description: Option<String>,
}

impl Offers {
    pub(super) fn read(opened: &OpenedSession, adapter: &Adapter) -> Self {
        let models = opened.opened.models.as_ref();
        let models = models.and_then(|models| models.available_models.as_deref());
        let models = models.unwrap_or_default().iter().filter_map(|model| {
            let id = model.id().filter(|id| !id.as_str().is_empty())?;
            Some(OfferedModel {
                id: id.clone(),
                name: shown_name(model.name.as_deref(), id.as_str()),
                description: model.description.clone(),
            })
        });
        let listed = listed_modes(opened);
        let mut unnamed = 0;
        let mut offers = Self {
            models: models.collect(),
            ..Self::default()
        };
        for mode in listed {
            let Some(id) = mode.id.as_ref().filter(|id| !id.as_str().trim().is_empty()) else {
                unnamed += 1;
                continue;
            };
            let kind = adapter.modes.kind(listed, id);
            if !kind.is_offered() || offers.has_mode(id) {
                continue;
            }
            if kind == ModeKind::Unchecked {
                offers.unchecked_modes.push(id.clone());
            }
            offers.modes.push(OfferedMode {
                id: id.clone(),
                name: shown_name(mode.name.as_deref(), id.as_str()),
                description: mode.description.clone(),
            });
        }
        offers.unnamed_modes = Count::of(unnamed);
        offers
    }

    pub(super) fn has_mode(&self, id: &ModeId) -> bool {
        self.modes.iter().any(|mode| mode.id == *id)
    }

    /// With a mode the program went into and never listed.
    pub(super) fn with_unlisted(&self, id: &ModeId) -> Self {
        let mut offers = self.clone();
        offers.modes.push(OfferedMode {
            id: id.clone(),
            name: id.as_str().to_string(),
            description: None,
        });
        offers.unchecked_modes.push(id.clone());
        offers
    }
}

/// What a person reads for it: its name, or its id where it has none.
fn shown_name(name: Option<&str>, id: &str) -> String {
    let name = name.filter(|name| !name.trim().is_empty());
    name.unwrap_or(id).to_string()
}

/// Every mode as the program sent it, hidden ones too: a kind is judged on the whole list.
pub(super) fn listed_modes(opened: &OpenedSession) -> &[ModeChoice] {
    let modes = opened.opened.modes.as_ref();
    let modes = modes.and_then(|modes| modes.available_modes.as_deref());
    modes.unwrap_or_default()
}
