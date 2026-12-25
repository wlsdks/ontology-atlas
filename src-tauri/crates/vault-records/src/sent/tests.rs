use super::*;
use serde_json::{Value, json};

/// Lines the app's own writer wrote (`llm_audit/tests.rs`, `chat/tests.rs` and
/// `embed/tests/shared_reader.rs` in `model-calls` hold it to them).
const FIXTURE: &str = include_str!("../../../../../tests/fixtures/llm-audit-log.sample.jsonl");

fn read_with_its_end(log: &[u8], most: usize) -> (Value, LastLine) {
    match SentLog::read(log, most, || false).expect("reads") {
        Pass::ToTheEnd((log, end)) => (serde_json::to_value(log).expect("writes"), end),
        Pass::OutOfTime => panic!("the time was never up"),
    }
}

fn read(log: &str, most: usize) -> Value {
    read_with_its_end(log.as_bytes(), most).0
}

fn rows(told: &Value) -> &Vec<Value> {
    told["rows"].as_array().expect("a list")
}

fn hosts(told: &Value) -> Vec<&str> {
    rows(told)
        .iter()
        .map(|row| row["to"].as_str().expect("a text"))
        .collect()
}

fn counts(told: &Value) -> [u64; 3] {
    ["total", "newer", "damaged"].map(|name| told[name].as_u64().expect("a number"))
}

/// A question sent to `to`.
fn line(to: &str) -> Value {
    json!({ "v": 1, "at": "2026-12-24T07:00:00.000Z", "provider": "local", "host": to, "purpose": "agent", "scope": { "vaultChars": 7 }, "outcome": "ok" })
}

fn with(mut line: Value, fields: Value) -> Value {
    let into = line.as_object_mut().expect("an object");
    let Value::Object(fields) = fields else {
        panic!("an object");
    };
    into.extend(fields);
    line
}

fn run(to: &str, id: &str, phase: &str) -> Value {
    with(
        line(to),
        json!({ "purpose": "embed-build", "embed": { "run": id, "phase": phase, "passagesPlanned": 9, "charsPlanned": 90, "passagesSent": 4, "charsSent": 40 }, "outcome": if phase == "close" { json!("error") } else { Value::Null } }),
    )
}

fn log_of(lines: &[Value]) -> String {
    lines.iter().map(|line| format!("{line}\n")).collect()
}

#[test]
fn the_lines_the_writer_writes_and_those_of_older_builds_are_eleven_requests() {
    let told = read(FIXTURE, 50);
    assert_eq!(counts(&told), [11, 0, 0]);
    let row = |to: &str, purpose: &str, what: Value, ended: &str| json!({ "to": to, "purpose": purpose, "what": what, "ended": ended });
    let vault = |chars: u64| json!({ "kind": "vault", "chars": chars });
    let mut seen = rows(&told).clone();
    let moments: Vec<_> = seen
        .iter_mut()
        .map(|row| row.as_object_mut().expect("a row").remove("sentAt"))
        .collect();
    assert_eq!(moments[0], Some(json!("2026-07-26T09:12:33.120Z")));
    assert_eq!(
        seen,
        [
            row("api.anthropic.com", "verify", vault(0), "ok"),
            // Written before the send, and nothing after it.
            row("api.anthropic.com", "verify", vault(0), "unknown"),
            // From before hosts were written: the provider's name, and no host made up from it.
            row("openai", "verify", vault(0), "ok"),
            row(
                "generativelanguage.googleapis.com",
                "verify",
                vault(0),
                "denied"
            ),
            row("api.anthropic.com", "ask", vault(1020), "ok"),
            row(
                "127.0.0.1:11434",
                "embed-build",
                json!({ "kind": "passages", "passages": 2, "chars": 10 }),
                "ok"
            ),
            row(
                "127.0.0.1:11434",
                "embed-query",
                json!({ "kind": "question", "chars": 17 }),
                "ok"
            ),
            // From here on, as this build writes them; the runs are as they were.
            row(
                "127.0.0.1:11434",
                "embed-query",
                json!({ "kind": "question", "chars": 17 }),
                "ok"
            ),
            row(
                "127.0.0.1:11434",
                "model-download",
                json!({ "kind": "download", "model": "bge-m3" }),
                "ok"
            ),
            row("api.anthropic.com", "verify", vault(0), "denied"),
            row("api.anthropic.com", "ask", vault(1020), "ok"),
        ]
    );
}

#[test]
fn a_line_of_a_newer_format_and_one_that_does_not_read_are_counted_apart() {
    let own = line("host");
    let lines = [
        json!({ "v": 2, "when": 7 }).to_string(),
        "{ broken".into(),
        json!({ "at": "2026-12-24T07:00:00Z", "provider": "p" }).to_string(),
        json!([1, "2026-12-24T07:00:00Z", "p"]).to_string(),
        with(own.clone(), json!({ "at": "yesterday" })).to_string(),
        with(own.clone(), json!({ "provider": null })).to_string(),
        String::new(),
        own.to_string(),
    ];
    let told = read(&(lines.join("\r\n") + "\r\n"), 5);
    assert_eq!(counts(&told), [1, 1, 5]);
    assert_eq!(hosts(&told), ["host"]);
}

#[test]
fn fields_this_build_does_not_expect_cost_no_row() {
    let odd = with(
        line(""),
        json!({ "purpose": "a-later-one", "outcome": "a-later-one", "embed": 3, "download": { "phase": "start" }, "tools": 1, "new": {} }),
    );
    assert_eq!(
        read(&log_of(&[odd]), 5),
        json!({
            "rows": [{ "sentAt": "2026-12-24T07:00:00.000Z", "to": "local", "purpose": "ask", "what": { "kind": "vault", "chars": 7 }, "ended": "unknown" }],
            "total": 1, "newer": 0, "damaged": 0,
        })
    );
    let pasted = with(
        line("jev"),
        json!({ "purpose": "judgment", "scope": { "promptChars": 400, "vaultChars": 57 } }),
    );
    assert_eq!(
        read(&log_of(&[pasted]), 5)["rows"][0]["what"],
        json!({ "kind": "pasted", "chars": 400 })
    );
}

/// Every build wrote both amounts of the scope on every line, and all of a run's on its two.
#[test]
fn an_amount_that_is_not_known_is_damage_and_never_nothing_sent() {
    let sent = |purpose: &str, scope: Value| {
        with(line("host"), json!({ "purpose": purpose, "scope": scope }))
    };
    let passages = |phase: &str, name: &str| {
        let mut line = run("host", "1", phase);
        line["embed"][name] = Value::Null;
        line
    };
    for line in [
        sent("agent", json!({ "promptChars": 7 })),
        sent("agent", Value::Null),
        sent("verify", json!({ "vaultChars": "7" })),
        sent("verify", json!({ "vaultChars": -1 })),
        sent("embed-query", json!({ "vaultChars": 7 })),
        sent("judgment", json!({ "vaultChars": 7 })),
        passages("start", "passagesPlanned"),
        passages("start", "charsPlanned"),
        passages("close", "passagesSent"),
        passages("close", "charsSent"),
        with(sent("model-download", json!({})), json!({ "model": null })),
    ] {
        let told = read(&log_of(std::slice::from_ref(&line)), 5);
        assert_eq!((counts(&told), rows(&told).len()), ([0, 0, 1], 0), "{line}");
    }
}

/// Someone who shortens the file can take a run's start away; its end still says that something left.
#[test]
fn an_end_whose_start_is_not_in_the_file_is_counted_as_the_request_it_is() {
    let told = read(&log_of(&[run("a", "1", "close")]), 5);
    assert_eq!((counts(&told), hosts(&told)), ([1, 0, 0], vec!["a"]));
    let lines = [
        run("a", "1", "start"),
        run("a", "1", "close"),
        run("a", "1", "close"),
        run("b", "2", "close"),
    ];
    let told = read(&log_of(&lines), 5);
    assert_eq!(
        (counts(&told), hosts(&told)),
        ([3, 0, 0], vec!["a", "a", "b"]),
        "one start answers for one end"
    );
}

#[test]
fn a_run_is_one_row_that_says_what_it_planned_until_it_closes() {
    let open = read(&log_of(&[run("a", "1", "start"), line("b")]), 5);
    assert_eq!(counts(&open), [2, 0, 0]);
    assert_eq!(rows(&open)[0]["ended"], "open");
    assert_eq!(
        rows(&open)[0]["what"],
        json!({ "kind": "passages", "passages": 9, "chars": 90 })
    );

    let closed = [
        run("a", "1", "start"),
        run("other", "2", "start"),
        run("a", "1", "close"),
    ];
    let told = read(&log_of(&closed), 5);
    assert_eq!(counts(&told), [2, 0, 0]);
    assert_eq!(hosts(&told), ["other", "a"], "an end closes its own run");
    assert_eq!(rows(&told)[1]["ended"], "error");
    assert_eq!(
        rows(&told)[1]["what"],
        json!({ "kind": "passages", "passages": 4, "chars": 40 })
    );
}

/// A question sent to `to` whose end is a line of its own.
fn sent(to: &str, id: &str) -> Value {
    with(line(to), json!({ "id": id, "outcome": null }))
}

fn end(id: &str, outcome: &str) -> Value {
    json!({ "v": 1, "at": "2026-12-24T07:00:01.000Z", "closes": id, "host": "gone.example", "outcome": outcome, "httpStatus": 200, "responseChars": 1, "durationMs": 1 })
}

fn ends(told: &Value) -> Vec<(&str, &str)> {
    rows(told)
        .iter()
        .map(|row| {
            let text = |name: &str| row[name].as_str().expect("a text");
            (text("to"), text("ended"))
        })
        .collect()
}

#[test]
fn each_of_two_requests_in_flight_gets_its_own_end_whichever_comes_first() {
    let lines = [
        sent("a", "1"),
        sent("b", "2"),
        end("2", "error"),
        end("1", "ok"),
        sent("c", "3"),
    ];
    let told = read(&log_of(&lines), 5);
    assert_eq!(counts(&told), [3, 0, 0]);
    assert_eq!(ends(&told), [("a", "ok"), ("b", "error"), ("c", "unknown")]);
}

#[test]
fn a_request_the_app_refused_after_its_line_is_told_as_not_sent() {
    let told = read(&log_of(&[sent("a.example", "a"), end("a", "not-sent")]), 9);
    assert_eq!(ends(&told), [("a.example", "not-sent")]);
}

#[test]
fn a_request_that_never_left_is_in_no_total_wherever_its_lines_stand() {
    let (start, refused) = (sent("a", "1"), end("1", "not-sent"));
    let own_word = with(line("a"), json!({ "outcome": "not-sent" }));
    for lines in [
        vec![start.clone(), refused.clone()],
        vec![refused.clone(), start.clone()],
        vec![refused.clone()],
        vec![
            start.clone(),
            refused.clone(),
            refused.clone(),
            start.clone(),
        ],
        vec![own_word.clone()],
        vec![with(own_word, json!({ "id": "1" })), refused.clone()],
    ] {
        let told = read(&log_of(&lines), 5);
        assert_eq!(
            (counts(&told), rows(&told).len()),
            ([0, 0, 0], 1),
            "{lines:?}"
        );
        let beside_one_that_left = [lines, vec![line("b")]].concat();
        assert_eq!(counts(&read(&log_of(&beside_one_that_left), 1)), [1, 0, 0]);
    }
    let past = read(&log_of(&[start, line("b"), refused]), 1);
    assert_eq!((counts(&past), hosts(&past)), ([1, 0, 0], vec!["b"]));
}

#[test]
fn an_end_after_a_cut_line_still_reaches_its_request() {
    let log = format!("{}\n{{\"v\":1,\"at\n{}\n", sent("a", "1"), end("1", "ok"));
    let told = read(&log, 5);
    assert_eq!((counts(&told), ends(&told)), ([1, 0, 1], vec![("a", "ok")]));
}

/// A merge in Git can keep a line of both sides.
#[test]
fn an_end_written_twice_says_no_more_than_once() {
    let lines = [
        sent("a", "1"),
        end("1", "denied"),
        sent("b", "2"),
        end("1", "ok"),
        end("1", "denied"),
    ];
    let told = read(&log_of(&lines), 1);
    assert_eq!(counts(&told), [2, 0, 0]);
    let told = read(&log_of(&lines), 5);
    assert_eq!(ends(&told), [("a", "denied"), ("b", "unknown")]);
}

/// Git or a person can take the log away while a request is under way.
#[test]
fn an_end_whose_request_is_not_in_the_file_is_a_request_that_says_what_its_end_knows() {
    let told = read(&log_of(&[line("a"), end("1", "denied"), end("1", "ok")]), 5);
    assert_eq!(counts(&told), [2, 0, 0]);
    assert_eq!(
        rows(&told)[1],
        json!({
            "sentAt": "2026-12-24T07:00:01.000Z",
            "to": "gone.example",
            "purpose": "unknown",
            "what": { "kind": "unknown" },
            "ended": "denied",
        })
    );
    let run_is_no_request = [run("a", "1", "start"), end("1", "ok")];
    let told = read(&log_of(&run_is_no_request), 5);
    assert_eq!(counts(&told), [2, 0, 0]);
    assert_eq!(ends(&told), [("a", "open"), ("gone.example", "ok")]);
}

/// A merge in Git can put the lines of one side before those of the other.
#[test]
fn a_request_is_one_row_whichever_of_its_two_lines_is_above() {
    let (start, end) = (sent("a", "1"), end("1", "denied"));
    let below = read(&log_of(&[start.clone(), end.clone(), line("b")]), 5);
    let above = read(&log_of(&[end.clone(), start.clone(), line("b")]), 5);
    assert_eq!(counts(&above), [2, 0, 0]);
    assert_eq!(above, below);

    let between = read(&log_of(&[end.clone(), line("b"), start.clone()]), 5);
    assert_eq!(ends(&between), [("a", "denied"), ("b", "ok")]);
    let past = read(&log_of(&[end.clone(), line("b"), start.clone()]), 1);
    assert_eq!((counts(&past), hosts(&past)), ([2, 0, 0], vec!["b"]));
    let twice = read(&log_of(&[start.clone(), end.clone(), start, end]), 5);
    assert_eq!(
        (counts(&twice), ends(&twice)),
        ([1, 0, 0], vec![("a", "denied")])
    );
}

#[test]
fn an_end_whose_row_is_past_adds_nothing() {
    let past = read(&log_of(&[sent("a", "1"), line("b"), end("1", "ok")]), 1);
    assert_eq!((counts(&past), hosts(&past)), ([2, 0, 0], vec!["b"]));
}

#[test]
fn an_end_that_names_no_request_or_no_host_of_a_missing_one_is_damage() {
    let nameless = with(end("1", "ok"), json!({ "closes": 1 }));
    assert_eq!(counts(&read(&log_of(&[nameless]), 5)), [0, 0, 1]);
    let no_host = with(end("1", "ok"), json!({ "host": null }));
    assert_eq!(
        counts(&read(&log_of(std::slice::from_ref(&no_host)), 5)),
        [0, 0, 1]
    );
    let told = read(&log_of(&[sent("a", "1"), no_host]), 5);
    assert_eq!((counts(&told), ends(&told)), ([1, 0, 0], vec![("a", "ok")]));
}

#[test]
fn the_last_rows_are_kept_and_the_whole_file_is_counted() {
    let mut lines: Vec<_> = (0..30).map(|index| line(&index.to_string())).collect();
    let told = read(&log_of(&lines), 3);
    assert_eq!(
        (counts(&told), hosts(&told)),
        ([30, 0, 0], vec!["27", "28", "29"])
    );

    // The start is no longer among the rows, and is not counted again.
    lines.insert(0, run("run", "1", "start"));
    lines.push(run("run", "1", "close"));
    let told = read(&log_of(&lines), 3);
    assert_eq!(
        (counts(&told), hosts(&told)),
        ([31, 0, 0], vec!["28", "29", "run"])
    );
}

/// The app writes a line whole before it sends, so one that stays cut is a request whose line was being
/// written again. It must not be missing without a word.
#[test]
fn a_last_line_cut_at_any_byte_is_told_as_cut_and_counted_as_damaged() {
    let whole = line("é").to_string();
    for cut in 1..whole.len() {
        let mut log = format!("{whole}\n").into_bytes();
        log.extend_from_slice(&whole.as_bytes()[..cut]);
        let (told, end) = read_with_its_end(&log, 5);
        assert_eq!(
            (counts(&told), end),
            ([1, 0, 1], LastLine::Cut),
            "cut at {cut}"
        );
    }
    let (told, end) = read_with_its_end(whole.as_bytes(), 5);
    assert_eq!((counts(&told), end), ([1, 0, 0], LastLine::Whole));
}

#[test]
fn a_name_longer_than_any_the_app_sends_is_damage_so_the_answer_stays_small() {
    let longest = "m".repeat(NAME_MAX_BYTES);
    let download = |model: &str| {
        with(
            line("host"),
            json!({ "purpose": "model-download", "model": model }),
        )
    };
    let told = read(&log_of(&[download(&longest), line(&longest)]), 5);
    assert_eq!(counts(&told), [2, 0, 0]);
    let over = longest + "m";
    let told = read(&log_of(&[download(&over), line(&over)]), 5);
    assert_eq!(counts(&told), [0, 0, 2]);
}

#[test]
fn a_log_not_read_to_its_end_in_time_gives_no_count() {
    let pass = SentLog::read(&b"broken\n"[..], 5, || true).expect("reads");
    assert_eq!(pass, Pass::OutOfTime);
}
