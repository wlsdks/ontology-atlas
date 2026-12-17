//! The verdict on the text a tool would leave in a wiki page, by the rules `wiki-pages` judges an
//! MCP write with. Registered ahead of the build; the command fails `not-built` until it is.

const NOT_BUILT: &str = "not-built";

#[tauri::command(async)]
pub(crate) fn wiki_judge_page_write() -> Result<(), String> {
    Err(NOT_BUILT.to_string())
}
