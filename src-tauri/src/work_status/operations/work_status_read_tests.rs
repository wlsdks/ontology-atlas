use serde_json::json;

use super::work_status_read::WorkStatusSnapshot;
use crate::work_status::unread::Unread;

#[test]
fn a_snapshot_of_nothing_says_why_and_what_this_system_can_read() {
    let known = json!({ "kind": "known" });
    let no_source = json!({ "kind": "unknown", "why": "no-source" });
    let reads_processes = cfg!(any(target_os = "macos", target_os = "linux"));
    let reads_load = cfg!(target_os = "macos");
    for why in [
        Unread::Ungranted,
        Unread::UngrantedNewer,
        Unread::Unreadable,
        Unread::NotRepository,
        Unread::GitRefused,
        Unread::GitMissing,
    ] {
        let sent = serde_json::to_value(WorkStatusSnapshot::unread(why)).expect("serializes");
        assert_eq!(sent["status"], why.code());
        let of = |is_read| if is_read { &known } else { &no_source };
        assert_eq!(&sent["agentProcessesRead"], of(reads_processes));
        assert_eq!(&sent["loadRead"], of(reads_load));
    }
}
