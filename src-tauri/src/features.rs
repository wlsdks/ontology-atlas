//! The Rust side of each feature that can leave whole. A line is its folder here, which is named as its
//! folder under `src/features/` of the page; `docs/architecture/small-features.md` says what one holds.
//! The root alone names this module, and no feature names another.

use act_door::CatalogueBuilder;
use tauri::{AppHandle, Runtime};

use crate::vault::{AskedVault, VaultFiles};

#[cfg(test)]
mod generated_types_tests;

macro_rules! features {
    ($($feature:ident;)*) => {
        $(mod $feature;)*

        /// Adds the operations of every feature, each bound to what it needs of the app.
        pub(crate) fn register<R: Runtime>(
            _app: &AppHandle<R>,
            _catalogue: &mut CatalogueBuilder,
        ) {
            $($feature::operations::register(_catalogue, &$feature::Needs::of(_app));)*
        }

        /// Loads what the features bring to the app, which Atlas may need before any page asks for an
        /// operation: after a start at login there is no page.
        pub(crate) fn load<R: Runtime>(app: &AppHandle<R>) {
            $(let _ = $feature::Needs::of(app);)*
        }

        /// The folder of each feature, with the page's types of its operations.
        #[cfg(test)]
        fn page_types(
            _of_a_feature: fn() -> atlas_contract::page_types::PageTypes,
        ) -> Vec<(&'static str, atlas_contract::page_types::PageTypes)> {
            vec![$((
                stringify!($feature),
                $feature::operations::with_listed(_of_a_feature()),
            ),)*]
        }
    };
}

/// What a feature may ask of a person's folder, named here because no feature on the list asks it yet.
const _: () = {
    let _ = (
        AskedVault::files,
        AskedVault::claim,
        VaultFiles::remove_file,
    );
    let _ = (VaultFiles::notes, VaultFiles::names);
    let _ = (VaultFiles::read_text, VaultFiles::open_file);
};

features! {
    agent_attention;
    gray_area;
}
