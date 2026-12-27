use super::*;

#[test]
fn the_process_path_sanitizer_drops_empty_and_relative_entries() {
    let cleaned = sanitized_process_path(OsStr::new(
        "/usr/bin::relative/bin:node_modules/.bin:/opt/homebrew/bin",
    ));
    let entries: Vec<PathBuf> = std::env::split_paths(&cleaned).collect();
    assert_eq!(
        entries,
        vec![
            PathBuf::from("/usr/bin"),
            PathBuf::from("/opt/homebrew/bin")
        ]
    );
}
