//! The constellations a person saved in a vault's collection file, read safely and judged as the
//! script server did. See `README.md`.

mod collections_file;
mod collections_validation;
mod constellation_context;
mod constellation_list;

pub use collections_file::{
    COLLECTIONS_MAX_BYTES, COLLECTIONS_PATH, COLLECTIONS_SCHEMA, CollectionsSource, FILE_NAME,
    FileSays, SavedCollections, Status, judge, read_saved_collections,
};
pub use collections_validation::{Collections, ConstellationFacts, Folder, Item, Target};
pub use constellation_context::{
    ConstellationContext, ContextFault, ContextRequest, Selection, constellation_context,
    select_constellation,
};
pub use constellation_list::{Constellation, Purpose, list_constellations};
