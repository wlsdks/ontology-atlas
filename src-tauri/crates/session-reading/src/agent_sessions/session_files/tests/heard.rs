use super::*;

const SENDER: u32 = 42;
const BEGAN_MS: i64 = 1_700_000_005_000;

/// As Claude Code writes what another session sent: `origin` of a message at rest, of a queued one inside its attachment.
fn origin(pid: &Value) -> Value {
    json!({
        "kind": "peer", "from": format!("uds:/tmp/{PLANTED}.sock"), "name": PLANTED, "body": PLANTED,
        "verifiedPeerPid": pid, "verifiedLocal": true, "msg_id": PLANTED
    })
}

fn at_rest(cwd: &Path, at_ms: i64, origin: &Value) -> String {
    line(json!({
        "type": "user", "cwd": cwd, "timestamp": stamp(at_ms), "origin": origin,
        "message": {"role": "user", "content": format!("<cross-session-message>{PLANTED}")}
    }))
}

fn while_it_worked(cwd: &Path, at_ms: i64, origin: &Value) -> String {
    line(json!({
        "type": "attachment", "cwd": cwd, "timestamp": stamp(at_ms),
        "attachment": {"type": "queued_command", "prompt": PLANTED, "origin": origin}
    }))
}

/// The planted session and, on the same list, the one that writes to it.
fn heard_by(plants: &Plants, follower: &mut Follower, sender_began_ms: i64) -> Value {
    read_at(plants, follower, plants.now_ms);
    let entry = |pid: u32, id: &str, began_ms: i64| json!({"pid": pid, "cwd": plants.repo, "kind": "interactive", "startedAt": began_ms, "status": "busy", "sessionId": id});
    let list = json!([
        entry(PID, SESSION_ID, BEGAN_MS),
        entry(SENDER, "another-session", sender_began_ms)
    ]);
    let listed = parse_sessions(&list.to_string(), false).expect("a list");
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    let running = [(PID, Some(1_700_000_000)), (SENDER, Some(1_700_000_000))];
    let rows = rows_of(&joined(&listed, &running, &worktrees), follower);
    let text = format!("{} {rows:?}", payload(&rows));
    assert!(!text.contains(PLANTED), "words of a message: {text}");
    payload(&rows)[0]["heardFrom"].clone()
}

#[test]
fn a_message_of_a_listed_session_is_told_by_sender_and_time_alone() {
    let plants = plant("heard");
    let at = |minutes: i64| (plants.now_ms - minutes * MINUTE_MS) / 1000 * 1000;
    let mut follower = reading_steps();
    let sent = origin(&json!(SENDER));
    let mut told_by_nobody = sent.clone();
    told_by_nobody["verifiedLocal"] = json!(false);
    let mut of_a_helper = sent.clone();
    of_a_helper["kind"] = json!("task");
    for record in [
        at_rest(&plants.repo, at(70), &sent),
        at_rest(&plants.repo, at(5), &sent),
        while_it_worked(&plants.repo, at(3), &sent),
        at_rest(&plants.repo, at(2), &told_by_nobody),
        at_rest(&plants.repo, at(2), &of_a_helper),
        at_rest(&plants.repo, at(2), &origin(&json!("42"))),
        at_rest(&plants.repo, at(2), &origin(&json!(777))),
        at_rest(&plants.repo, at(2), &origin(&json!(PID))),
        at_rest(&plants.repo, at(2), &json!([PLANTED])),
    ] {
        plants.scratch.append(&plants.session_file, &record);
    }
    assert_eq!(
        heard_by(&plants, &mut follower, BEGAN_MS),
        json!([
            {"fromPid": SENDER, "atMs": at(5)},
            {"fromPid": SENDER, "atMs": at(3)}
        ])
    );
    assert_eq!(
        heard_by(&plants, &mut follower, at(4)),
        json!([{"fromPid": SENDER, "atMs": at(3)}]),
        "one that began since did not send the first"
    );
}

#[test]
fn with_the_steps_read_off_no_message_is_told() {
    let plants = plant("heard-off");
    let sent = at_rest(&plants.repo, plants.now_ms, &origin(&json!(SENDER)));
    plants.scratch.append(&plants.session_file, &sent);
    assert_eq!(
        heard_by(&plants, &mut Follower::default(), BEGAN_MS),
        Value::Null
    );
    assert!(
        read_record(sent.as_bytes(), false)
            .expect("a record")
            .sent_by
            .is_none()
    );
}
