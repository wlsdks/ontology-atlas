//! Criterion 5: the store keeps numbers only, and nothing is written without Keep.

use super::*;

const PLANTED: [&str; 8] = [
    "PLANTED-MESSAGE-q8v2",
    "PLANTED-COMMAND-q8v2",
    "127.0.0.1:47913",
    "PLANTED-TOOL-INPUT-q8v2",
    "PLANTED-TOOL-OUTPUT-q8v2",
    "sk-ant-api03-PLANTEDq8v2PLANTEDq8v2PLANTEDq8v2",
    "/Users/planted-q8v2/secret/path.txt",
    "PLANTED-MEMORY-SECRET-q8v2",
];

fn planted_session(n: u32) -> String {
    let id = id(n);
    // Each session starts its commands a second later, so none is a copy of another's.
    let lag = n % 10;
    [
        format!(
            r#"{{"type":"user","sessionId":"{id}","cwd":"/Users/planted-q8v2/secret/path.txt","timestamp":"2027-01-14T10:00:00.000Z","message":{{"role":"user","content":"PLANTED-MESSAGE-q8v2 sk-ant-api03-PLANTEDq8v2PLANTEDq8v2PLANTEDq8v2"}}}}"#
        ),
        format!(
            r#"{{"type":"assistant","sessionId":"{id}","timestamp":"2027-01-14T10:00:05.000Z","message":{{"id":"m1","role":"assistant","usage":{{"input_tokens":10,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t1","name":"Bash","input":{{"command":"PLANTED-COMMAND-q8v2","description":"PLANTED-TOOL-INPUT-q8v2"}}}}]}}}}"#
        ),
        format!(
            r#"{{"type":"user","sessionId":"{id}","timestamp":"2027-01-14T10:00:09.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t1","content":"PLANTED-TOOL-OUTPUT-q8v2 /Users/planted-q8v2/secret/path.txt"}}]}}}}"#
        ),
        // Long commands naming a port and a path, run twice: an overlap and a waiting turn.
        format!(
            r#"{{"type":"assistant","sessionId":"{id}","timestamp":"2027-01-14T10:01:0{lag}.000Z","message":{{"id":"m2","role":"assistant","usage":{{"input_tokens":10,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t2","name":"Bash","input":{{"command":"PLANTED-COMMAND-q8v2 --listen 127.0.0.1:47913 /Users/planted-q8v2/secret/path.txt"}}}}]}}}}"#
        ),
        format!(
            r#"{{"type":"user","sessionId":"{id}","timestamp":"2027-01-14T10:01:45.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t2","content":"PLANTED-TOOL-OUTPUT-q8v2 127.0.0.1:47913"}}]}}}}"#
        ),
        format!(
            r#"{{"type":"assistant","sessionId":"{id}","timestamp":"2027-01-14T10:02:0{lag}.000Z","message":{{"id":"m3","role":"assistant","usage":{{"input_tokens":10,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t3","name":"Bash","input":{{"command":"PLANTED-COMMAND-q8v2 --listen 127.0.0.1:47913 /Users/planted-q8v2/secret/path.txt"}}}}]}}}}"#
        ),
        format!(
            r#"{{"type":"user","sessionId":"{id}","timestamp":"2027-01-14T10:02:40.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t3","content":"PLANTED-TOOL-OUTPUT-q8v2"}}]}}}}"#
        ),
        // A command run once that only waits, probing the planted port and path: a waiting
        // turn by its text, which the count alone keeps.
        format!(
            r#"{{"type":"assistant","sessionId":"{id}","timestamp":"2027-01-14T10:03:0{lag}.000Z","message":{{"id":"m4","role":"assistant","usage":{{"input_tokens":10,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t4","name":"Bash","input":{{"command":"until curl -sf http://127.0.0.1:47913/PLANTED-COMMAND-q8v2/Users/planted-q8v2/secret/path.txt; do sleep 5; done"}}}}]}}}}"#
        ),
        format!(
            r#"{{"type":"user","sessionId":"{id}","timestamp":"2027-01-14T10:03:20.000Z","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t4","content":"PLANTED-TOOL-OUTPUT-q8v2"}}]}}}}"#
        ),
    ]
    .join("\n")
        + "\n"
}

/// Every file below `root` with its SHA-256, skipping `except`.
fn hashes(root: &Path, except: &Path) -> BTreeMap<PathBuf, String> {
    let mut found = BTreeMap::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(folder) = stack.pop() {
        for entry in std::fs::read_dir(&folder).expect("list").flatten() {
            let path = entry.path();
            if path.starts_with(except) {
                continue;
            }
            if entry.file_type().expect("type").is_dir() {
                stack.push(path);
            } else {
                let bytes = std::fs::read(&path).expect("read");
                found.insert(path, sha256_hex(&[&bytes]));
            }
        }
    }
    found
}

fn assert_clean(text: &str, place: &str) {
    for planted in PLANTED {
        assert!(!text.contains(planted), "{place} holds {planted}");
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn no_planted_text_leaves_any_improve_store() {
    let world = World::new("planted");
    let parts = Arc::new(KeyedContractParts {
        keys: Mutex::new(Vec::new()),
    });
    let runtime = world.runtime_with(Arc::clone(&parts) as Arc<dyn Parts>);
    let memory = world.project_folder(&world.repo).join("memory");
    std::fs::create_dir_all(&memory).expect("memory");
    std::fs::write(
        memory.join("MEMORY.md"),
        "- [note](note.md) — PLANTED-MEMORY-SECRET-q8v2\n",
    )
    .expect("index");
    std::fs::write(memory.join("note.md"), "PLANTED-MEMORY-SECRET-q8v2\n").expect("note");
    std::fs::write(world.repo.join("CLAUDE.md"), "Instructions.\n").expect("claude");
    std::fs::write(world.repo.join("AGENTS.md"), "Agents.\n").expect("agents");
    std::fs::write(world.home.join("CLAUDE.md"), "Personal.\n").expect("personal");
    actions::notice_shown(&runtime, &world.repo).expect("notice");

    let mut keys_per_check = Vec::new();
    let mut errors = Vec::new();
    for check in 0..10_u32 {
        world
            .clock
            .set(T0 + u64::from(check) * 21 * HOUR_MS + 3 * MINUTE_MS);
        let now = world.clock.now_ms();
        world.session_of(
            &world.repo.clone(),
            &id(100 + check),
            &planted_session(100 + check),
            now - HOUR_MS,
        );
        let before = hashes(&world.base, &world.data);
        assert!(actions::check_now(&runtime, &world.repo).expect("asked"));
        assert!(started(&runtime.run_pending()));
        assert_eq!(
            hashes(&world.base, &world.data),
            before,
            "check {check} changed nothing outside the app's data folder"
        );
        keys_per_check.push(parts.keys.lock().unwrap().last().copied());
        for kind in Kind::ALL {
            if let Err(error) = actions::keep(&runtime, &world.repo, kind, "en") {
                errors.push(serde_json::to_string(&error).expect("error"));
            }
        }
        if let Err(error) = actions::undo(&runtime, &world.repo, "missing") {
            errors.push(serde_json::to_string(&error).expect("error"));
        }
    }
    assert_eq!(keys_per_check.len(), 10);
    assert_ne!(
        keys_per_check[0], keys_per_check[1],
        "two checks hash one command under different keys"
    );

    let mut stored = 0;
    for (path, _) in hashes(&world.data.join(FOLDER), Path::new("/nonexistent")) {
        stored += 1;
        let bytes = std::fs::read(&path).expect("stored");
        assert_clean(&String::from_utf8_lossy(&bytes), &path.to_string_lossy());
    }
    assert!(stored >= 4, "settings and the ledger, findings and state");
    let ledger: serde_json::Value = serde_json::from_slice(
        &std::fs::read(
            world
                .data
                .join(FOLDER)
                .join(world.key())
                .join("ledger.json"),
        )
        .expect("ledger"),
    )
    .expect("ledger json");
    let mut intervals = 0;
    for session in ledger["sessions"].as_array().expect("sessions") {
        for interval in session["longCommands"].as_array().expect("long commands") {
            let pair = interval.as_array().expect("a pair");
            assert_eq!(pair.len(), 2);
            assert!(pair.iter().all(serde_json::Value::is_u64), "integers only");
            intervals += 1;
        }
        let overlap = session["figures"]
            .as_array()
            .expect("figures")
            .iter()
            .find(|figure| figure["kind"] == "overlap")
            .expect("an overlap figure");
        assert!(
            overlap["figure"]
                .as_f64()
                .is_some_and(|minutes| minutes > 0.0)
        );
        let waiting = session["figures"]
            .as_array()
            .expect("figures")
            .iter()
            .find(|figure| figure["kind"] == "waitTurns")
            .expect("a waiting-turns figure");
        assert_eq!(
            waiting["figure"].as_f64(),
            Some(2.0),
            "the rerun and the command that only waits, as one number"
        );
    }
    assert_eq!(intervals, 20, "two long commands in each of ten sessions");
    assert_clean(&world.logs.lock().unwrap().join("\n"), "the log");
    assert_clean(&errors.join("\n"), "an error");
    assert_clean(
        &serde_json::to_string(&world.state()).expect("state"),
        "the page payload",
    );
    assert_clean(
        &serde_json::to_string(&actions::settings(&runtime)).expect("settings"),
        "the settings payload",
    );
    for (_, key, _) in world.changed.lock().unwrap().iter() {
        assert_eq!(
            key,
            &world.key(),
            "a changed signal carries the repository key only"
        );
    }
}
