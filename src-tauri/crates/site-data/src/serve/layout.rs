//! The faked runtime's answer to `open_vault/layout.rs`, from the folder it holds. A request that
//! carries its graph needs no folder: `site-data layout` answers it.

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use folder_answers::tree_facts::ReaderLanguage;
use map_layout::wire::WireError;
use map_model::wire::{graph_source, GraphSource};
use map_model::MapRows;
use open_folder::OpenFolder;
use serde::de::value::Error as NoSuchLanguage;
use serde::de::IntoDeserializer;
use serde::Deserialize;

const MALFORMED: &str = "layout-malformed";

/// What a `open_vault_layout` line carries beside `at`: the command's body as base64. The open and
/// the revision are `at`'s; the ones in the body are the page's own count of them.
#[derive(Debug, Deserialize)]
pub(super) struct LayoutAsked {
    body: String,
}

/// The command's reply as base64.
pub(super) fn layout(folder: &mut OpenFolder, asked: &LayoutAsked) -> Result<String, &'static str> {
    let body = STANDARD.decode(&asked.body).map_err(|_| MALFORMED)?;
    let GraphSource::Held(held) = graph_source(&body).map_err(code_of)? else {
        return Err(MALFORMED);
    };
    let language = IntoDeserializer::<NoSuchLanguage>::into_deserializer(held.language);
    let language = ReaderLanguage::deserialize(language).map_err(|_| MALFORMED)?;
    let rows = MapRows::held(folder.concepts(), folder.relations(), |concept| {
        language.concept_name(concept)
    });
    crate::layout::settled(&body, Some(rows))
        .map(|reply| STANDARD.encode(reply))
        .map_err(code_of)
}

/// The code the app's command fails with.
fn code_of(error: WireError) -> &'static str {
    match error {
        WireError::Malformed { .. } => MALFORMED,
        WireError::Stopped => "cancelled",
        WireError::Failed => "layout-failed",
    }
}
