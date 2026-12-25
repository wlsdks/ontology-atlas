//! The faked runtime's answer to `vault-screens/src/open_vault/layout.rs`, from the folder it holds. A request that
//! carries its graph needs no folder: `site-data layout` answers it.

use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use folder_answers::tree_facts::ReaderLanguage;
use map_layout::wire::WireError;
use map_model::MapRows;
use map_model::wire::{GraphSource, graph_source};
use open_folder::{ConceptRow, OpenFolder, RelationRow};
use serde::Deserialize;
use serde::de::IntoDeserializer;
use serde::de::value::Error as NoSuchLanguage;

const MALFORMED: &str = "layout-malformed";

/// What a `open_vault_layout` line carries beside `at`: the command's body as base64. The open and
/// the revision are `at`'s; the ones in the body are the page's own count of them.
#[derive(Debug, Deserialize)]
pub(super) struct LayoutAsked {
    body: String,
}

/// A request with the rows it is about.
pub(super) struct LayoutTaken {
    body: Vec<u8>,
    concepts: Vec<Arc<ConceptRow>>,
    relations: Vec<Arc<RelationRow>>,
    language: ReaderLanguage,
}

pub(super) fn taken(folder: &OpenFolder, asked: &LayoutAsked) -> Result<LayoutTaken, &'static str> {
    let body = STANDARD.decode(&asked.body).map_err(|_| MALFORMED)?;
    let GraphSource::Held(held) = graph_source(&body).map_err(code_of)? else {
        return Err(MALFORMED);
    };
    let language = IntoDeserializer::<NoSuchLanguage>::into_deserializer(held.language);
    let language = ReaderLanguage::deserialize(language).map_err(|_| MALFORMED)?;
    Ok(LayoutTaken {
        body,
        concepts: folder.concepts().to_vec(),
        relations: folder.relations().to_vec(),
        language,
    })
}

impl LayoutTaken {
    /// The command's reply as base64.
    pub(super) fn answer(&self) -> Result<String, &'static str> {
        let rows = MapRows::held(&self.concepts, &self.relations, |concept| {
            self.language.concept_name(concept)
        });
        crate::layout::settled(&self.body, Some(rows))
            .map(|reply| STANDARD.encode(reply))
            .map_err(code_of)
    }
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "passed to `map` or `map_err` as a function, which hands over its argument"
)]
/// The code the app's command fails with.
fn code_of(error: WireError) -> &'static str {
    match error {
        WireError::Malformed { .. } => MALFORMED,
        WireError::Stopped => "cancelled",
        WireError::Failed => "layout-failed",
    }
}
