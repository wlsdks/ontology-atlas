//! What the handler list names of the scan.

#[test]
fn the_harness_scan_is_registered() {
    let source = include_str!("../lib.rs");
    let handler = source
        .split("tauri::generate_handler![")
        .nth(1)
        .and_then(|rest| rest.split("])").next())
        .expect("Tauri invoke handler");
    assert!(handler.contains("agent_files::scan_agent_files"));
    assert!(!handler.contains("harness_source::"));
}
