//! The graph of the folder a window holds: what a change reaches, its health, and what changed
//! since the baseline the page stores. `folder-answers` decides; nothing is kept here.

use folder_answers::graph::{
    self, ChangesAnswer, ChangesQuestion, FolderHealthAnswer, ReachAnswer, ReachQuestion,
};

use super::pool::{Pool, run_on};
use super::protocol::{OpenVaultError, OpenVaultIdentity};
use super::session::HeldFolders;

#[tauri::command]
pub(crate) async fn open_vault_reach(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    question: ReachQuestion,
) -> Result<ReachAnswer, OpenVaultError> {
    folders
        .ask(webview.label(), at, move |folder| {
            Ok(graph::reach(folder, &question))
        })
        .await
}

#[tauri::command]
pub(crate) async fn open_vault_health(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
) -> Result<FolderHealthAnswer, OpenVaultError> {
    let notes = folders
        .ask(webview.label(), at, |folder| Ok(folder.notes().to_vec()))
        .await?;
    // Beside the folder's queue: a save waits behind no health.
    run_on(Pool::Read, move || Ok(graph::health(&notes))).await
}

#[tauri::command]
pub(crate) async fn open_vault_changes(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    at: OpenVaultIdentity,
    question: ChangesQuestion,
) -> Result<ChangesAnswer, OpenVaultError> {
    folders
        .ask(webview.label(), at, move |folder| {
            Ok(graph::changes(folder, question))
        })
        .await
}

#[cfg(test)]
mod bindings {
    //! The TypeScript copy of these messages is generated from the Rust types by `ts-rs` and
    //! committed; this test fails while the two differ.

    use std::path::Path;

    use folder_answers::graph::{
        ChangeBaseline, ConceptReach, FirstChangeBaseline, GraphChanges, HealthCheck, OutwardDepth,
        OutwardDomain, OutwardReach, ShortPath,
    };
    use ts_rs::{Config, TS};

    use super::{ChangesAnswer, ChangesQuestion, FolderHealthAnswer, ReachAnswer, ReachQuestion};

    const BINDINGS: &str = "src/shared/lib/open-vault/graph-protocol.ts";
    const WRITE_ENV: &str = "OPEN_VAULT_WRITE_BINDINGS";

    fn declaration<T: TS>(config: &Config) -> String {
        format!(
            "{}export {}\n",
            T::docs().unwrap_or_default(),
            T::decl(config)
        )
    }

    fn generated() -> String {
        let config = Config::new();
        [
            format!(
                "// Generated from `src-tauri/src/open_vault/graph_answers.rs` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml graph_answers::bindings`.\n"
            ),
            declaration::<ReachQuestion>(&config),
            declaration::<ReachAnswer>(&config),
            declaration::<ConceptReach>(&config),
            declaration::<OutwardReach>(&config),
            declaration::<OutwardDepth>(&config),
            declaration::<OutwardDomain>(&config),
            declaration::<ShortPath>(&config),
            declaration::<FolderHealthAnswer>(&config),
            declaration::<HealthCheck>(&config),
            declaration::<ChangesQuestion>(&config),
            declaration::<ChangesAnswer>(&config),
            declaration::<ChangeBaseline>(&config),
            declaration::<FirstChangeBaseline>(&config),
            declaration::<GraphChanges>(&config),
        ]
        .join("\n")
        .lines()
        .map(|line| format!("{}\n", line.trim_end()))
        .collect()
    }

    #[test]
    fn the_committed_typescript_bindings_match_the_rust_types() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join(BINDINGS);
        let generated = generated();
        if std::env::var_os(WRITE_ENV).is_some() {
            std::fs::write(&path, &generated).unwrap();
        }
        let committed = std::fs::read_to_string(&path)
            .unwrap_or_default()
            .replace("\r\n", "\n");
        assert!(
            committed == generated,
            "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml graph_answers::bindings`"
        );
    }
}
