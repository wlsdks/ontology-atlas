use std::path::PathBuf;
use std::time::{Duration, Instant};

use super::claude_sessions;
use super::held_list::ListRead;
use super::pace::{CHANGE_GAP, Pace, RECORDS_GAP, RecordsPace, STEADY_GAP};
use super::parse::{SessionState, parse_sessions, session_state};
use agents_at_work::agent_processes::AgentProcess;
use agents_at_work::plain_text::{CODE_POINTS_PER_CHAR, NAME_MAX_CHARS, SessionName};
use agents_at_work::switch::Switch;
use machine_facts::AgentTool;

const PLANTED: &str = "ATLAS_PLANTED_7f3c";

fn entry(fields: &str) -> String {
    format!(
        r#"{{"pid":41,"cwd":"/repo","kind":"interactive","startedAt":1700000005000,"name":"{PLANTED}","sessionId":"{PLANTED}",{fields}}}"#
    )
}

fn only_state(fields: &str) -> Option<SessionState> {
    let listed = parse_sessions(&format!("[{}]", entry(fields)), true)?;
    listed.first().map(|session| session.state)
}

#[test]
fn each_known_value_gives_its_room_state() {
    let cases = [
        (
            r#""status":"waiting","waitingFor":"permission prompt""#,
            SessionState::WaitingApproval,
        ),
        (
            r#""status":"waiting","waitingFor":"sandbox request""#,
            SessionState::WaitingApproval,
        ),
        (
            r#""status":"waiting","waitingFor":"input needed""#,
            SessionState::WaitingAnswer,
        ),
        (
            r#""status":"waiting","waitingFor":"dialog open""#,
            SessionState::WaitingAnswer,
        ),
        (
            r#""status":"waiting","waitingFor":"worker request""#,
            SessionState::WaitingAnswer,
        ),
        (
            r#""status":"idle","state":"blocked","id":"a1""#,
            SessionState::WaitingAnswer,
        ),
        (r#""status":"busy""#, SessionState::Working),
        (r#""state":"working","id":"a1""#, SessionState::Working),
        (r#""status":"idle""#, SessionState::Replied),
        (r#""state":"done","id":"a1""#, SessionState::Replied),
        (r#""state":"failed","id":"a1""#, SessionState::Failed),
    ];
    for (fields, expected) in cases {
        assert_eq!(only_state(fields), Some(expected), "{fields}");
    }
}

#[test]
fn a_value_outside_its_list_means_unknown() {
    for fields in [
        r#""status":"paused""#,
        r#""status":"waiting","waitingFor":"a new reason""#,
        r#""status":"waiting""#,
        r#""status":"busy","state":"exploded""#,
        r#""state":"stopped""#,
        r#""status":"busy","mood":"fine""#,
        r#""status":7"#,
    ] {
        assert_eq!(only_state(fields), None, "{fields}");
    }
    assert_eq!(session_state(None, None, None), None);
    let other_kind = entry(r#""status":"busy""#).replace("interactive", "remote");
    assert_eq!(
        parse_sessions(&format!("[{other_kind}]"), true),
        Some(vec![])
    );
}

#[test]
fn one_unknown_entry_leaves_the_others() {
    let text = format!(
        "[{},{},17,{}]",
        entry(r#""status":"busy""#),
        entry(r#""status":"busy","extra":true"#),
        entry(r#""status":"idle""#).replace(r#""pid":41"#, r#""pid":42"#),
    );
    let listed = parse_sessions(&text, true).expect("a list");
    let pids: Vec<u32> = listed.iter().map(|session| session.pid).collect();
    assert_eq!(pids, [41, 42]);
}

#[test]
fn output_that_is_not_a_list_is_unreadable() {
    let whole = format!("[{}]", entry(r#""status":"busy""#));
    assert_eq!(parse_sessions(&whole[..whole.len() - 9], true), None);
    assert_eq!(parse_sessions(r#"{"error":"not signed in"}"#, true), None);
    assert_eq!(parse_sessions("", true), None);
}

#[test]
fn only_claude_code_programs_are_sessions() {
    let process = |pid, tool, folder: &str| AgentProcess {
        pid,
        tool,
        started_at: Some(5),
        folder: PathBuf::from(folder),
        stands_here: true,
        terminal: None,
    };
    let sessions = claude_sessions(&[
        process(9, AgentTool::ClaudeCode, "/repo/b"),
        process(3, AgentTool::Codex, "/repo"),
        process(9, AgentTool::ClaudeCode, "/repo/a"),
        process(4, AgentTool::ClaudeCode, "/repo"),
    ]);
    assert_eq!(sessions, [(4, Some(5)), (9, Some(5))]);
}

/// A name as the list could print it: the planted marker, 500 more characters, a line break and a
/// direction override.
fn planted_name() -> String {
    format!("{PLANTED}{}\nsecond line\u{202E}", "x".repeat(500))
}

#[test]
fn a_name_is_one_line_of_at_most_sixty_characters_with_no_control_or_override() {
    let name = SessionName::name(&planted_name()).expect("a name");
    let text = name.text();
    assert_eq!(text.chars().count(), NAME_MAX_CHARS);
    assert!(text.starts_with(PLANTED));
    assert!(!text.contains('\n') && !text.contains("second line"));

    let overridden = SessionName::name("\u{202E}abc\u{2066}def\u{2069}\u{7}\t").expect("a name");
    assert_eq!(overridden.text(), "abcdef");
    assert!(!format!("{name:?}").contains(PLANTED));
}

#[test]
fn a_name_keeps_hangul_emoji_and_right_to_left_text_and_never_splits_a_syllable() {
    let hangul = "가".repeat(70);
    let cut = SessionName::name(&hangul).expect("a name");
    assert_eq!(cut.text(), "가".repeat(NAME_MAX_CHARS));
    assert_eq!(
        SessionName::name("작업 🚀 שלום").expect("a name").text(),
        "작업 🚀 שלום"
    );
    // A syllable written as three letters, and a family emoji of five code points, each count as
    // one character at the cut and are kept whole.
    let letters = format!(
        "{}\u{1100}\u{1161}\u{11A8}z",
        "a".repeat(NAME_MAX_CHARS - 1)
    );
    assert_eq!(
        SessionName::name(&letters).expect("a name").text(),
        format!("{}\u{1100}\u{1161}\u{11A8}", "a".repeat(NAME_MAX_CHARS - 1))
    );
    let family = "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}";
    let emoji = format!("{}{family}z", "a".repeat(NAME_MAX_CHARS - 1));
    assert_eq!(
        SessionName::name(&emoji).expect("a name").text(),
        format!("{}{family}", "a".repeat(NAME_MAX_CHARS - 1))
    );
}

/// One character of 200,000 combining marks, or of 100,000 leading Hangul letters, is one
/// grapheme cluster: only the code-point ceiling keeps it short.
#[test]
fn a_name_of_one_enormous_character_stays_short() {
    let marks = format!("a{}", "\u{0301}".repeat(200_000));
    let jamo = "\u{1100}".repeat(100_000);
    for raw in [marks, jamo] {
        let name = SessionName::name(&raw).expect("a name");
        assert!(name.text().chars().count() <= NAME_MAX_CHARS * CODE_POINTS_PER_CHAR);
    }
}

#[test]
fn nothing_usable_is_no_name() {
    for raw in [
        "",
        "   ",
        "\u{202E}\u{7}",
        "\nafter a break",
        "\u{200B}\u{2060}\u{FEFF} \u{200B}",
    ] {
        assert!(SessionName::name(raw).is_none(), "{:?}", raw.len());
    }
    for fields in [
        r#""name":7"#,
        r#""name":null"#,
        r#""name":["a"]"#,
        r#""name":"""#,
    ] {
        let text = format!(
            "[{}]",
            entry(&format!(r#""status":"busy",{fields}"#))
                .replace(&format!(r#""name":"{PLANTED}","#), "")
        );
        let listed = parse_sessions(&text, true).expect("a list");
        assert_eq!(listed.len(), 1, "{fields}");
        assert!(
            listed.iter().all(|session| session.name.is_none()),
            "{fields}"
        );
    }
}

/// One visible hour, asked once a second: at least as often as the page asks.
fn reads_in_an_hour(
    pace: &mut Pace,
    start: Instant,
    sessions_at: impl Fn(u64) -> Vec<(u32, Option<i64>)>,
) -> Vec<u64> {
    (0..3600)
        .filter(|second| {
            pace.take_turn(start + Duration::from_secs(*second), &sessions_at(*second))
        })
        .collect()
}

#[test]
fn a_steady_hour_reads_at_most_once_in_ten_seconds() {
    let start = Instant::now();
    let reads = reads_in_an_hour(&mut Pace::default(), start, |_| vec![(41, Some(1))]);
    assert_eq!(reads.len(), 360);
    assert!(
        reads
            .windows(2)
            .all(|pair| pair[1] - pair[0] >= STEADY_GAP.as_secs())
    );
}

/// The page asks every 2 s; the files are read on their own 5 s pace, apart from the list's 10 s,
/// so a step's record reaches the page within 6 s of being written.
#[test]
fn the_session_files_are_read_every_five_seconds_apart_from_the_list() {
    let start = Instant::now();
    let mut pace = RecordsPace::default();
    let mut reads = vec![];
    for second in (0..3600).step_by(2) {
        let now = start + Duration::from_secs(second);
        if pace.due(now) {
            pace.read_at(now);
            reads.push(second);
        }
    }
    assert_eq!(
        reads.len(),
        600,
        "one read in six seconds of two-second asks"
    );
    assert!(
        reads
            .windows(2)
            .all(|pair| pair[1] - pair[0] >= RECORDS_GAP.as_secs())
    );
    assert!(
        reads.windows(2).all(|pair| pair[1] - pair[0] <= 6),
        "lags at most 6 s"
    );
    pace.forget();
    assert!(
        pace.due(start + Duration::from_secs(3600)),
        "switched on: read at the next ask"
    );
}

#[test]
fn an_hour_with_no_session_reads_nothing() {
    let reads = reads_in_an_hour(&mut Pace::default(), Instant::now(), |_| vec![]);
    assert_eq!(reads, Vec::<u64>::new());
}

#[test]
fn a_new_session_is_read_within_two_seconds() {
    let start = Instant::now();
    let reads = reads_in_an_hour(&mut Pace::default(), start, |second| {
        if second < 23 {
            vec![(41, Some(1))]
        } else {
            vec![(41, Some(1)), (77, Some(20))]
        }
    });
    assert_eq!(&reads[..4], [0, 10, 20, 23]);
    assert!(CHANGE_GAP <= Duration::from_secs(2));
    // The change is spent: the next read waits the steady gap again.
    assert_eq!(reads[4], 33);
}

#[test]
fn the_status_reaches_the_page_in_its_own_words() {
    use super::ReadStatus::*;
    let words: Vec<String> = [
        Pending,
        NoSession,
        Read,
        NotFound,
        TimedOut,
        Failed,
        UnknownForm,
        Refused,
        Unsupported,
    ]
    .iter()
    .map(|status| serde_json::to_string(status).expect("a word"))
    .collect();
    assert_eq!(
        words,
        [
            r#""pending""#,
            r#""noSession""#,
            r#""read""#,
            r#""notFound""#,
            r#""timedOut""#,
            r#""failed""#,
            r#""unknownForm""#,
            r#""refused""#,
            r#""unsupported""#
        ]
    );
}

/// The page says "on" each time Workshop mounts; only a real change drops what the read holds.
#[test]
fn switching_the_read_on_while_on_keeps_the_list_held() {
    let held = || {
        super::READER
            .lock()
            .ok()
            .and_then(|reader| reader.as_ref().map(|reader| reader.held.sessions().len()))
    };
    super::set_reading(true);
    if let Ok(mut reader) = super::READER.lock() {
        let listed = parse_sessions(&format!("[{}]", entry(r#""status":"busy""#)), false);
        if let Some(reader) = reader.as_mut() {
            reader.take(ListRead::of_one_home(listed.expect("a list")));
        }
    }
    super::set_reading(true);
    assert_eq!(held(), Some(1));
    super::set_reading(false);
    assert_eq!(held(), Some(0));
    super::set_reading(true);
}

#[test]
fn switching_names_off_drops_every_name_held() {
    let text = format!("[{}]", entry(r#""status":"busy""#));
    let listed = parse_sessions(&text, true).expect("a list");
    super::set_names(true);
    let held = || {
        let reader = super::READER.lock().expect("the reader");
        let reader = reader.as_ref().expect("a reader");
        let named = reader
            .held
            .sessions()
            .into_iter()
            .map(|session| session.name.is_some());
        (named.collect::<Vec<_>>(), reader.serial)
    };
    if let Some(reader) = super::READER.lock().expect("the reader").as_mut() {
        reader.take(ListRead::of_one_home(listed));
    }
    let (named, before) = held();
    assert_eq!(named, [true]);
    super::set_names(false);
    let (named, after) = held();
    assert_eq!(named, [false]);
    assert!(after > before, "an ask holding the old rows gets new ones");
    super::set_names(true);
}

/// Where the list is never run, a refused process listing changes nothing about that.
#[test]
fn processes_the_system_refused_are_said_apart_from_a_list_that_is_never_run() {
    let folder = std::env::temp_dir();
    super::set_reading(true);
    let ask = || super::sessions_read(&super::Folders::default(), None, &folder, Some(7), false);
    let answer = serde_json::to_value(ask().expect("an answer")).expect("it serializes");
    if cfg!(target_os = "macos") {
        assert_eq!(
            answer,
            serde_json::json!({ "status": "refused", "readSerial": 7 })
        );
        super::set_reading(false);
        assert!(ask().is_none(), "a read switched off says nothing");
        super::set_reading(true);
    } else {
        assert_eq!(answer["status"], "unsupported");
    }
}

/// Work status and For you each switch the read on as they mount; neither switch nor time runs
/// `claude agents`, only an ask does. Any read moves the status off pending, so a pending status
/// after the switches and a wait past the change gap means nothing ran.
#[test]
fn no_ask_runs_no_program() {
    let status = || {
        super::READER
            .lock()
            .ok()
            .and_then(|reader| reader.as_ref().map(|reader| reader.status))
    };
    super::set_reading(false);
    super::set_reading(true);
    super::set_names(false);
    super::set_names(true);
    std::thread::sleep(CHANGE_GAP + Duration::from_millis(200));
    assert_eq!(status(), Some(super::ReadStatus::Pending));
}

#[test]
fn the_next_read_counts_from_the_end_of_a_long_read() {
    let start = Instant::now();
    let sessions = [(41, Some(1))];
    let mut pace = Pace::default();
    assert!(pace.take_turn(start, &sessions));
    pace.read_ended(start + Duration::from_secs(8));
    assert!(!pace.take_turn(start + STEADY_GAP, &sessions));
    assert!(pace.take_turn(start + Duration::from_secs(8) + STEADY_GAP, &sessions));
}

#[test]
fn a_read_switched_back_on_waits_out_the_change_gap() {
    let start = Instant::now();
    let mut pace = Pace::default();
    let sessions = [(41, Some(5))];
    assert!(pace.take_turn(start, &sessions));
    pace.expect_change();
    assert!(!pace.take_turn(start + CHANGE_GAP / 2, &sessions));
    assert!(pace.take_turn(start + CHANGE_GAP, &sessions));
}

/// The join and the rows are built on macOS alone, so these speak in POSIX paths.
#[cfg(target_os = "macos")]
mod with_posix_paths {
    use std::path::PathBuf;

    use serde_json::json;

    use super::super::held_list::{HomeRead, ListRead};
    use super::super::parse::{ListedSession, SessionState, parse_sessions};
    use super::super::session_files::Follower;
    use agents_at_work::running::{TaskHeld, folders_of_open};

    use super::super::{AllFolders, ReadStatus, Reader, joined, now_ms, rows, worktree_folders};
    use super::super::{SeenSession, SessionRow};
    use super::{PLANTED, entry};

    fn join(
        listed: &[ListedSession],
        sessions: &[SeenSession],
        worktrees: &[(PathBuf, String)],
    ) -> Vec<SessionRow> {
        rows(
            &joined(listed, sessions, worktrees),
            &Follower::default(),
            |session| Some(session.state),
        )
    }

    #[test]
    fn a_session_id_never_reaches_a_value_and_a_name_only_while_names_are_on() {
        let text = format!(
            "[{}]",
            entry(r#""status":"busy","id":"ATLAS_PLANTED_7f3c""#)
        );
        let sessions = [(41, Some(1_700_000_000))];
        let worktrees = [(PathBuf::from("/repo"), "main".to_string())];

        let named = parse_sessions(&text, true).expect("a list");
        let rows = join(&named, &sessions, &worktrees);
        assert_eq!(
            serde_json::to_string(&rows).expect("rows serialize"),
            format!(r#"[{{"worktreeId":"main","pid":41,"state":"working","name":"{PLANTED}"}}]"#)
        );
        // The name reaches the page and nothing else: no `Debug` form, so no log or error text.
        assert!(!format!("{named:?} {rows:?}").contains(PLANTED));

        let unnamed = parse_sessions(&text, false).expect("a list");
        assert_eq!(unnamed.len(), 1);
        assert!(!format!("{unnamed:?}").contains(PLANTED));
        assert_eq!(
            serde_json::to_string(&join(&unnamed, &sessions, &worktrees)).expect("rows serialize"),
            r#"[{"worktreeId":"main","pid":41,"state":"working"}]"#
        );
    }

    fn listed(pid: u32, started_at_ms: i64, folder: &str) -> ListedSession {
        ListedSession {
            pid,
            started_at_ms,
            folder: PathBuf::from(folder),
            state: SessionState::WaitingApproval,
            name: None,
            key: None,
        }
    }

    #[test]
    fn an_entry_counts_only_for_a_shown_session_in_a_listed_worktree() {
        let worktrees = [
            (PathBuf::from("/repo"), "main".to_string()),
            (PathBuf::from("/repo/.worktrees/fix"), "fix".to_string()),
        ];
        let sessions = [
            (41, Some(1_700_000_000)),
            (42, Some(1_700_000_100)),
            (43, None),
        ];
        let list = [
            // The session began 37 s after its process: still that process.
            listed(41, 1_700_000_037_000, "/repo/.worktrees/fix/src"),
            // The process with this pid started after the session did: another program took the pid.
            listed(42, 1_700_000_090_000, "/repo"),
            // A process whose start is unknown proves nothing.
            listed(43, 1_700_000_000_000, "/repo"),
            // No process Atlas shows.
            listed(44, 1_700_000_000_000, "/repo"),
            // A folder outside every worktree.
            listed(41, 1_700_000_037_000, "/elsewhere"),
        ];
        let rows = join(&list, &sessions, &worktrees);
        assert_eq!(
            serde_json::to_string(&rows).expect("rows serialize"),
            r#"[{"worktreeId":"fix","pid":41,"state":"waitingApproval"}]"#
        );
    }

    /// The page may only learn of a session outside the repository when Atlas started its task and
    /// holds a terminal of it open: none beside the task's folder, and none whose path only begins
    /// like it.
    #[test]
    fn outside_the_repository_a_session_counts_only_in_the_folder_of_an_open_task() {
        let worktree = |folder: &str, id: &str| (PathBuf::from(folder), id.to_string());
        let task = |folder: &str, id: &str, terminals_run: &[bool]| TaskHeld {
            folder: folder.into(),
            id: id.into(),
            terminals_run: terminals_run.to_vec(),
        };
        let folders = AllFolders::of(
            vec![
                worktree("/repo", "main"),
                worktree("/repo/.worktrees/fix", "fix"),
            ],
            &folders_of_open([
                task("/other/.worktrees/send", "task-1", &[false, true]),
                // The repository lists this folder itself.
                task("/repo/.worktrees/fix", "task-2", &[true]),
                task("/other/.worktrees/over", "task-3", &[false]),
                task("/other/.worktrees/kept", "task-4", &[]),
            ]),
        );
        let places = [
            "/repo",
            "/repo/.worktrees/fix",
            "/other/.worktrees/send",
            "/other/.worktrees/send/src",
            "/other",
            "/other/.worktrees",
            "/other/.worktrees/other",
            "/other/.worktrees/send-again",
            "/other/.worktrees/over",
            "/other/.worktrees/kept",
            "/elsewhere",
        ];
        let sessions: Vec<SeenSession> = (41..52).map(|pid| (pid, Some(1_700_000_000))).collect();
        let list = (41..).zip(places);
        let list = list.map(|(pid, folder)| listed(pid, 1_700_000_037_000, folder));
        let mut reader = Reader::switched_on();
        reader.take(ListRead::of_one_home(list.collect()));
        let read = reader.answer(&sessions, &folders, None, true);
        let told = |rows: Option<Vec<SessionRow>>| -> Vec<(u32, String)> {
            let rows = rows.into_iter().flatten();
            rows.map(|row| (row.pid, row.worktree_id)).collect()
        };
        let place = |pid: u32, id: &str| (pid, id.to_string());
        assert_eq!(told(read.rows), [place(41, "main"), place(42, "fix")]);
        assert_eq!(
            told(read.in_tasks),
            [place(43, "task-1"), place(44, "task-1")]
        );
    }

    /// A project's folder is no task's: another app's session may stand there, which the person sees
    /// only with that project in front.
    #[test]
    fn in_another_projects_folder_a_session_counts_only_in_a_terminal_of_atlas() {
        let folders = AllFolders {
            in_terminals: vec![
                (41, "tab-1".into()),
                (43, "tab-1".into()),
                (99, "tab-2".into()),
            ],
            ..AllFolders::of(vec![(PathBuf::from("/repo"), "main".to_string())], &[])
        };
        let places = ["/repo", "/other", "/other"];
        let sessions: Vec<SeenSession> = (41..44).map(|pid| (pid, Some(1_700_000_000))).collect();
        let list = (41..).zip(places);
        let list = list.map(|(pid, folder)| listed(pid, 1_700_000_037_000, folder));
        let mut reader = Reader::switched_on();
        reader.take(ListRead::of_one_home(list.collect()));
        let read = reader.answer(&sessions, &folders, None, true);
        let told = |rows: Option<Vec<SessionRow>>| -> Vec<(u32, String)> {
            let rows = rows.into_iter().flatten();
            rows.map(|row| (row.pid, row.worktree_id)).collect()
        };
        assert_eq!(told(read.rows), [(41, "main".to_string())]);
        assert_eq!(told(read.in_tasks), [(43, "tab-1".to_string())]);
    }

    /// The page sends back the serial it holds; while nothing changed it gets no rows, so none is
    /// cloned or serialized.
    #[test]
    fn an_unchanged_answer_carries_its_serial_and_no_rows() {
        let worktrees = AllFolders::of(vec![(PathBuf::from("/repo"), "main".to_string())], &[]);
        let sessions = [(41, Some(1_700_000_000))];
        let waiting = || vec![listed(41, 1_700_000_037_000, "/repo")];
        let mut reader = Reader::switched_on();
        reader.take(ListRead::of_one_home(waiting()));
        let first = reader.answer(&sessions, &worktrees, None, true);
        assert_eq!(first.rows.as_ref().map(Vec::len), Some(1));
        let held = first.read_serial;

        let same = reader.answer(&sessions, &worktrees, Some(held), true);
        assert_eq!(
            serde_json::to_value(&same).expect("an answer serializes"),
            json!({"status": "read", "readSerial": held})
        );
        assert!(
            reader
                .answer(&sessions, &worktrees, Some(held - 1), true)
                .rows
                .is_some()
        );
        assert!(
            reader
                .answer(&sessions, &worktrees, None, true)
                .rows
                .is_some()
        );

        reader.take(ListRead::of_one_home(waiting()));
        assert_eq!(
            reader.answer(&sessions, &worktrees, Some(held), true).rows,
            None
        );

        let mut working = waiting();
        working[0].state = SessionState::Working;
        reader.take(ListRead::of_one_home(working));
        let changed = reader.answer(&sessions, &worktrees, Some(held), true);
        assert!(changed.read_serial > held && changed.rows.is_some());

        let held = changed.read_serial;
        let gone = reader.answer(&[], &worktrees, Some(held), true);
        assert!(gone.read_serial > held);
        assert_eq!(gone.rows, Some(vec![]));

        let held = gone.read_serial;
        reader.take(ListRead::of_nobody(ReadStatus::TimedOut));
        assert!(reader.answer(&[], &worktrees, Some(held), true).read_serial > held);
    }

    #[test]
    fn a_failed_read_leaves_who_waits_waiting_and_its_page_hears_when_that_word_is_over() {
        let worktrees = AllFolders::of(vec![(PathBuf::from("/repo"), "main".to_string())], &[]);
        let sessions = [(41, Some(1_700_000_000))];
        let waiting = || ListRead::of_one_home(vec![listed(41, 1_700_000_037_000, "/repo")]);
        let failed = || {
            ListRead::across(vec![HomeRead {
                home: "/home".into(),
                sessions: Err(ReadStatus::TimedOut),
            }])
        };
        let mut reader = Reader::switched_on();
        let ten_minutes_ago = now_ms() - 10 * 60_000;
        reader.held.take(waiting().homes, ten_minutes_ago + 60_000);
        reader.take(failed());
        let late = reader.answer(&sessions, &worktrees, None, true);
        assert_eq!(
            serde_json::to_value(&late).expect("an answer serializes"),
            json!({
                "status": "timedOut", "readSerial": late.read_serial,
                "rows": [{"worktreeId": "main", "pid": 41, "state": "waitingApproval"}],
            })
        );

        reader.held.take(waiting().homes, ten_minutes_ago);
        reader.held.take(failed().homes, now_ms());
        let over = reader.answer(&sessions, &worktrees, Some(late.read_serial), true);
        let rows = serde_json::to_value(over.rows.expect("rows")).expect("rows serialize");
        assert_eq!(rows[0]["state"], serde_json::Value::Null);

        reader.status = ReadStatus::Read;
        reader.take(waiting());
        let again = reader.answer(&sessions, &worktrees, Some(over.read_serial), true);
        assert!(
            again.rows.is_some(),
            "the same list, whose word stands again"
        );
    }

    /// A repository whose Git folder records three linked worktrees: one under it, one elsewhere that
    /// names the record in its own `.git` file, and one elsewhere that does not.
    #[test]
    fn a_stray_worktree_record_brings_no_folder_in() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-session-worktrees");
        let write = |path: PathBuf, text: String| {
            std::fs::create_dir_all(path.parent().expect("a parent")).expect("folder");
            std::fs::write(path, text).expect("file");
        };
        let repo = base.join("repo");
        let records = repo.join(".git/worktrees");
        write(repo.join(".git/HEAD"), "ref: refs/heads/main\n".to_string());
        std::fs::create_dir_all(repo.join(".git/objects")).expect("objects");
        std::fs::create_dir_all(repo.join(".git/refs")).expect("refs");
        for (id, folder, points_back) in [
            ("inside", repo.join("trees/inside"), false),
            ("away", base.join("away"), true),
            ("stray", base.join("stray"), false),
        ] {
            std::fs::create_dir_all(&folder).expect("worktree folder");
            write(
                records.join(id).join("gitdir"),
                format!("{}\n", folder.join(".git").display()),
            );
            if points_back {
                write(
                    folder.join(".git"),
                    format!("gitdir: {}\n", records.join(id).display()),
                );
            }
        }

        let mut ids: Vec<String> = worktree_folders(&repo)
            .into_iter()
            .map(|(_, id)| id)
            .collect();
        ids.sort();
        assert_eq!(ids, ["away", "inside", "main"]);
    }

    #[test]
    fn a_bare_repository_brings_in_its_worktrees_and_not_the_folder_it_lies_in() {
        let base = crate::test_folder::TestFolder::canonical("bare-worktrees");
        let repository = base.join("project.git");
        let worktree = base.join("project-a");
        let record = repository.join("worktrees/project-a");
        for folder in [
            &repository.join("objects"),
            &repository.join("refs"),
            &record,
            &worktree,
        ] {
            std::fs::create_dir_all(folder).expect("folder");
        }
        let write = |path: PathBuf, text: String| std::fs::write(path, text).expect("file");
        write(repository.join("HEAD"), "ref: refs/heads/main\n".into());
        write(record.join("commondir"), "../..\n".into());
        write(
            record.join("gitdir"),
            format!("{}\n", worktree.join(".git").display()),
        );
        write(
            worktree.join(".git"),
            format!("gitdir: {}\n", record.display()),
        );
        let ids: Vec<String> = worktree_folders(&worktree)
            .into_iter()
            .map(|(_, id)| id)
            .collect();
        assert_eq!(ids, ["project-a"]);
    }
}

#[cfg(target_os = "macos")]
mod the_call {
    use std::ffi::OsStr;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{Duration, Instant};

    use super::super::call::{
        CallFailure, OUTPUT_CAP_BYTES, TIME_LIMIT, installed_program, list_command, run_capped,
    };
    use super::super::parse::parse_sessions;

    struct Scratch(crate::test_folder::TestFolder);

    impl Scratch {
        fn new(name: &str) -> Self {
            Self(crate::test_folder::TestFolder::canonical(&format!(
                "agent-sessions-{name}"
            )))
        }

        /// A stand-in `claude` that runs `script` whatever its arguments.
        fn program(&self, script: &str) -> PathBuf {
            let path = self.0.join("claude");
            crate::test_program::write_stand_in(&path, script);
            path
        }
    }

    #[test]
    fn each_way_a_read_goes_has_its_own_status() {
        use super::super::{ReadStatus, listed_from};
        let list = br#"[{"pid":41,"cwd":"/repo","kind":"interactive","startedAt":1700000005000,"status":"busy"}]"#;
        assert_eq!(
            listed_from(Ok(list.to_vec()), true).map(|listed| listed.len()),
            Ok(1)
        );
        assert_eq!(
            listed_from(Ok(b"[]".to_vec()), true).map(|listed| listed.len()),
            Ok(0)
        );
        assert_eq!(
            listed_from(Ok(b"Usage: claude".to_vec()), true),
            Err(ReadStatus::UnknownForm)
        );
        assert_eq!(
            listed_from(Ok(vec![0xff, 0xfe]), true),
            Err(ReadStatus::UnknownForm)
        );
        assert_eq!(
            listed_from(Err(CallFailure::TimedOut), true),
            Err(ReadStatus::TimedOut)
        );
        assert_eq!(
            listed_from(Err(CallFailure::Failed), true),
            Err(ReadStatus::Failed)
        );
    }

    /// A hand probe of this Mac's own Claude Code: `cargo test real_session_list -- --ignored --nocapture`.
    #[test]
    #[ignore = "runs the installed Claude Code"]
    fn real_session_list_is_read_and_understood() {
        let home = PathBuf::from(std::env::var_os("HOME").expect("a home folder"));
        let program = installed_program(&home).expect("Claude Code is installed");
        let scratch = Scratch::new("real");
        let started = Instant::now();
        let output = run_capped(
            list_command(&program, &home, None, &scratch.0),
            TIME_LIMIT,
            OUTPUT_CAP_BYTES,
        )
        .expect("the list is printed");
        let raw: Vec<serde_json::Value> = serde_json::from_slice(&output).expect("a JSON list");
        let listed =
            parse_sessions(std::str::from_utf8(&output).expect("text"), true).expect("a list");
        let states: Vec<_> = listed.iter().map(|session| session.state).collect();
        println!(
            "{} entries, {} understood, in {:?}: {states:?}",
            raw.len(),
            listed.len(),
            started.elapsed()
        );
        assert_eq!(listed.len(), raw.len());
    }

    #[test]
    fn the_call_is_fixed_and_carries_two_variables() {
        let command = list_command(
            Path::new("/Users/someone/.local/bin/claude"),
            Path::new("/Users/someone"),
            None,
            Path::new("/data"),
        );
        assert_eq!(command.get_program(), "/usr/bin/sandbox-exec");
        let arguments: Vec<&OsStr> = command.get_args().collect();
        assert_eq!(
            arguments,
            [
                "-p",
                "(version 1)(allow default)(deny network*)",
                "/Users/someone/.local/bin/claude",
                "agents",
                "--json"
            ]
        );
        let mut variables: Vec<(&OsStr, Option<&OsStr>)> = command.get_envs().collect();
        variables.sort();
        assert_eq!(
            variables,
            [
                (
                    OsStr::new("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"),
                    Some(OsStr::new("1"))
                ),
                (OsStr::new("HOME"), Some(OsStr::new("/Users/someone"))),
            ]
        );
        assert_eq!(command.get_current_dir(), Some(Path::new("/data")));
        assert_eq!(TIME_LIMIT, Duration::from_secs(5));
        assert_eq!(OUTPUT_CAP_BYTES, 1024 * 1024);
    }

    #[test]
    fn the_program_comes_from_the_home_install_never_the_search_path() {
        let scratch = Scratch::new("install");
        let home = scratch.0.join("home");
        fs::create_dir_all(home.join(".local/bin")).expect("install folder");
        let installed = home.join(".local/bin/claude");
        fs::write(&installed, "").expect("installed program");
        assert_eq!(installed_program(&home), Some(installed));

        // With no install in the home folder only the two system paths can answer: this process's
        // own search path, which names a `claude` wherever Claude Code is installed, is not asked.
        let bare_home = scratch.0.join("bare");
        fs::create_dir_all(&bare_home).expect("bare home");
        let system = ["/opt/homebrew/bin/claude", "/usr/local/bin/claude"].map(PathBuf::from);
        assert!(installed_program(&bare_home).is_none_or(|found| system.contains(&found)));

        // The program is named whole and given its own environment, so nothing inherited reaches it.
        let real = scratch.0.join("real");
        crate::test_program::write_stand_in(&real, "env");
        let command = list_command(&real, &home, None, &scratch.0);
        let printed = run_capped(command, TIME_LIMIT, OUTPUT_CAP_BYTES).expect("the program ran");
        let printed = String::from_utf8_lossy(&printed);
        assert!(printed.contains("HOME="));
        // Cargo's own variables are in this process's environment; none reaches the program.
        assert!(std::env::vars().any(|(name, _)| name.starts_with("CARGO")));
        assert!(!printed.contains("CARGO"));
    }

    #[test]
    fn a_recorded_list_is_read_through_the_call() {
        let scratch = Scratch::new("recorded");
        let program = scratch.program(
            r#"printf '%s' '[{"pid":41,"cwd":"/repo","kind":"interactive","startedAt":1700000005000,"sessionId":"s","name":"n","status":"waiting","waitingFor":"permission prompt"}]'"#,
        );
        let output = run_capped(
            list_command(&program, &scratch.0, None, &scratch.0),
            TIME_LIMIT,
            OUTPUT_CAP_BYTES,
        )
        .expect("the stub prints a list");
        let listed =
            parse_sessions(std::str::from_utf8(&output).expect("text"), true).expect("a list");
        assert_eq!(listed.len(), 1);
    }

    #[test]
    fn two_mebibytes_of_output_are_refused() {
        let scratch = Scratch::new("large");
        let program = scratch.program("head -c 2097152 /dev/zero");
        let started = Instant::now();
        let output = run_capped(
            list_command(&program, &scratch.0, None, &scratch.0),
            TIME_LIMIT,
            OUTPUT_CAP_BYTES,
        );
        assert_eq!(output, Err(CallFailure::Failed));
        assert!(started.elapsed() < TIME_LIMIT);
    }

    #[test]
    fn a_program_that_fails_gives_nothing() {
        let scratch = Scratch::new("failing");
        let program = scratch.program("printf '[]'; exit 3");
        let output = run_capped(
            list_command(&program, &scratch.0, None, &scratch.0),
            TIME_LIMIT,
            OUTPUT_CAP_BYTES,
        );
        assert_eq!(output, Err(CallFailure::Failed));
    }

    /// A limit the stub outlasts, yet many times what the sandbox needs to start it on a busy
    /// machine (2 s was once too short under the whole suite), so its child is always written.
    const SHORT_LIMIT: Duration = Duration::from_secs(10);

    /// The pid the stub wrote for the child it left running.
    fn left_child(scratch: &Scratch) -> libc::pid_t {
        let text = fs::read_to_string(scratch.0.join("child")).expect("the stub wrote its child");
        text.trim().parse().expect("a pid")
    }

    /// Waits for the process to be gone; a process still there after ten seconds was never killed.
    fn assert_ended(pid: libc::pid_t) {
        let hang = Instant::now() + Duration::from_secs(10);
        // Signal 0 sends nothing; it only asks whether the pid names a process.
        while machine_calls::signal::process_is_signallable(pid.cast_unsigned()) {
            assert!(Instant::now() < hang, "process {pid} is still running");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn a_sleeper_is_killed_with_what_it_started() {
        let scratch = Scratch::new("sleeper");
        let program = scratch.program("sleep 30 >/dev/null &\necho $! > child\nsleep 30");
        let output = run_capped(
            list_command(&program, &scratch.0, None, &scratch.0),
            SHORT_LIMIT,
            OUTPUT_CAP_BYTES,
        );
        assert_eq!(output, Err(CallFailure::TimedOut));
        assert_ended(left_child(&scratch));
    }

    #[test]
    fn a_child_holding_the_output_open_ends_the_call_at_its_limit() {
        let scratch = Scratch::new("holder");
        let program = scratch.program("sleep 30 &\necho $! > child\nprintf '[]'");
        let output = run_capped(
            list_command(&program, &scratch.0, None, &scratch.0),
            SHORT_LIMIT,
            OUTPUT_CAP_BYTES,
        );
        assert_eq!(output, Err(CallFailure::TimedOut));
        assert_ended(left_child(&scratch));
    }

    #[test]
    fn a_child_left_behind_ends_with_a_call_that_went_well() {
        let scratch = Scratch::new("left-behind");
        let program = scratch.program("sleep 30 >/dev/null 2>&1 &\necho $! > child\nprintf '[]'");
        let output = run_capped(
            list_command(&program, &scratch.0, None, &scratch.0),
            TIME_LIMIT,
            OUTPUT_CAP_BYTES,
        );
        assert_eq!(output.as_deref(), Ok(&b"[]"[..]));
        assert_ended(left_child(&scratch));
    }

    #[test]
    fn the_program_cannot_open_a_connection() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a local port");
        listener.set_nonblocking(true).expect("non-blocking accept");
        let port = listener.local_addr().expect("the port").port();
        let scratch = Scratch::new("network");
        let program = scratch.program(&format!(
            "/usr/bin/nc -z -w 2 127.0.0.1 {port} && printf reached || printf refused"
        ));

        // Outside the sandbox the same stub reaches the listener, so the refusal below is the
        // sandbox's and not a closed port.
        let outside = std::process::Command::new(&program)
            .output()
            .expect("the stub runs");
        assert_eq!(String::from_utf8_lossy(&outside.stdout), "reached");
        assert!(listener.accept().is_ok());

        let output = run_capped(
            list_command(&program, &scratch.0, None, &scratch.0),
            TIME_LIMIT,
            OUTPUT_CAP_BYTES,
        )
        .expect("the stub ends");
        assert_eq!(String::from_utf8_lossy(&output), "refused");
        assert!(listener.accept().is_err());
    }
}

#[cfg(target_os = "macos")]
mod each_config_home {
    use std::cell::Cell;
    use std::ffi::OsStr;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{Duration, Instant};

    use super::super::call::{CallFailure, TIME_LIMIT, installed_program, list_command};
    use super::super::held_list::{HeldList, ListRead};
    use super::super::{
        HOMES_CAP, ListedSession, READ_DEADLINE, ReadBounds, ReadStatus, listed_across, read_homes,
    };

    fn scratch(name: &str) -> crate::test_folder::TestFolder {
        crate::test_folder::TestFolder::canonical(&format!("agent-sessions-homes-{name}"))
    }

    /// A config home under `root` whose `sessions/` folder holds one session file.
    fn home_with_sessions(root: &Path, name: &str) -> PathBuf {
        let home = root.join(name);
        fs::create_dir_all(home.join("sessions")).expect("sessions folder");
        fs::write(home.join("sessions/41.json"), "{}").expect("session file");
        home
    }

    fn never() -> bool {
        false
    }

    /// Bounds no test reaches: a minute away, never switched off.
    fn open_bounds() -> ReadBounds<'static> {
        ReadBounds {
            deadline: Instant::now() + Duration::from_secs(60),
            switched_off: &never,
        }
    }

    fn list(entries: &[(u32, i64, &str)]) -> Vec<u8> {
        let entries: Vec<String> = entries
            .iter()
            .map(|(pid, started, id)| {
                format!(
                    r#"{{"pid":{pid},"cwd":"/repo","kind":"interactive","startedAt":{started},"sessionId":"{id}","status":"busy"}}"#
                )
            })
            .collect();
        format!("[{}]", entries.join(",")).into_bytes()
    }

    fn pids(listed: &[ListedSession]) -> Vec<u32> {
        listed.iter().map(|session| session.pid).collect()
    }

    /// The status and merged sessions of a first read.
    fn told(read: ListRead) -> (ReadStatus, Vec<ListedSession>) {
        let (status, mut held) = (read.status, HeldList::default());
        held.take(read.homes, 0);
        (status, held.sessions().into_iter().cloned().collect())
    }

    fn told_by(
        homes: &[PathBuf],
        keep_names: bool,
        bounds: &ReadBounds<'_>,
        call: impl FnMut(&Path, Duration) -> Result<Vec<u8>, CallFailure>,
    ) -> (ReadStatus, Vec<ListedSession>) {
        told(listed_across(homes, keep_names, bounds, call))
    }

    fn variables(command: &std::process::Command) -> Vec<(&OsStr, Option<&OsStr>)> {
        let mut variables: Vec<_> = command.get_envs().collect();
        variables.sort();
        variables
    }

    #[test]
    fn a_profile_home_is_named_to_the_call_and_the_default_home_is_not() {
        let (program, home, folder) = (
            Path::new("/Users/someone/.local/bin/claude"),
            Path::new("/Users/someone"),
            Path::new("/data"),
        );
        let quiet = (
            OsStr::new("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"),
            Some(OsStr::new("1")),
        );
        let home_variable = (OsStr::new("HOME"), Some(OsStr::new("/Users/someone")));
        let profile = Path::new("/Users/someone/profiles/a/home");
        assert_eq!(
            variables(&list_command(program, home, Some(profile), folder)),
            [
                quiet,
                (OsStr::new("CLAUDE_CONFIG_DIR"), Some(profile.as_os_str())),
                home_variable,
            ]
        );
        assert_eq!(
            variables(&list_command(program, home, None, folder)),
            [quiet, home_variable]
        );
    }

    #[test]
    fn two_homes_merge_into_one_row_per_process_start() {
        let root = scratch("merge");
        let homes = [
            home_with_sessions(&root, "first"),
            home_with_sessions(&root, "second"),
        ];
        let (status, listed) = told_by(&homes, true, &open_bounds(), |config_home, _| {
            Ok(if config_home == homes[0] {
                list(&[(41, 1_000, "a"), (42, 2_000, "b")])
            } else {
                // 42 again, the same process start; 43 new.
                list(&[(42, 2_000, "b"), (43, 3_000, "c")])
            })
        });
        assert_eq!(
            (status, pids(&listed)),
            (ReadStatus::Read, vec![41, 42, 43])
        );
    }

    #[test]
    fn two_runs_sharing_a_session_id_are_both_kept() {
        let root = scratch("continued");
        let homes = [home_with_sessions(&root, "only")];
        // Two `claude -c` runs of one conversation: one session id, two processes.
        let (_, listed) = told_by(&homes, true, &open_bounds(), |_, _| {
            Ok(list(&[(41, 1_000, "a"), (44, 4_000, "a")]))
        });
        assert_eq!(pids(&listed), [41, 44]);
    }

    #[test]
    fn one_home_read_well_is_read_and_only_every_home_failing_is_a_failure() {
        let root = scratch("failing");
        let homes = [
            home_with_sessions(&root, "first"),
            home_with_sessions(&root, "second"),
        ];
        let (status, listed) = told_by(&homes, true, &open_bounds(), |config_home, _| {
            if config_home == homes[0] {
                Ok(list(&[(41, 1_000, "a")]))
            } else {
                Err(CallFailure::Failed)
            }
        });
        assert_eq!((status, pids(&listed)), (ReadStatus::Read, vec![41]));

        // Every call failing tells the first home's reason.
        let (status, listed) = told_by(&homes, true, &open_bounds(), |config_home, _| {
            Err(if config_home == homes[0] {
                CallFailure::TimedOut
            } else {
                CallFailure::Failed
            })
        });
        assert_eq!((status, listed.len()), (ReadStatus::TimedOut, 0));
    }

    #[test]
    fn a_home_with_no_session_file_runs_nothing_and_takes_no_place() {
        let root = scratch("empty");
        let no_folder = root.join("no-folder");
        fs::create_dir_all(&no_folder).expect("home");
        let key_only = root.join("key-only");
        fs::create_dir_all(key_only.join("sessions")).expect("sessions folder");
        fs::write(key_only.join("sessions/41.abc.key"), "").expect("key file");
        let mut calls = 0;
        let (status, listed) = told_by(
            &[no_folder, key_only.clone()],
            true,
            &open_bounds(),
            |_, _| {
                calls += 1;
                Ok(list(&[(41, 1_000, "a")]))
            },
        );
        assert_eq!((status, listed.len(), calls), (ReadStatus::Read, 0, 0));

        // Homes with no session file ahead of one that holds a session do not use up the cap.
        let mut homes = vec![key_only; HOMES_CAP + 2];
        homes.push(home_with_sessions(&root, "last"));
        let mut asked = 0;
        let _ = listed_across(&homes, true, &open_bounds(), |_, _| {
            asked += 1;
            Ok(b"[]".to_vec())
        });
        assert_eq!(asked, 1);

        let many: Vec<PathBuf> = (0..HOMES_CAP + 2)
            .map(|index| home_with_sessions(&root, &format!("home-{index}")))
            .collect();
        let mut asked = 0;
        let _ = listed_across(&many, true, &open_bounds(), |_, _| {
            asked += 1;
            Ok(b"[]".to_vec())
        });
        assert_eq!(asked, HOMES_CAP);
    }

    #[test]
    fn a_read_switched_off_asks_no_further_home() {
        let root = scratch("switched-off");
        let homes = [
            home_with_sessions(&root, "first"),
            home_with_sessions(&root, "second"),
        ];
        let asked = Cell::new(0);
        let off_after_one = || asked.get() >= 1;
        let bounds = ReadBounds {
            deadline: Instant::now() + Duration::from_secs(60),
            switched_off: &off_after_one,
        };
        let _ = listed_across(&homes, true, &bounds, |_, _| {
            asked.set(asked.get() + 1);
            Ok(b"[]".to_vec())
        });
        assert_eq!(asked.get(), 1);
    }

    #[test]
    fn the_read_ends_at_its_deadline_and_no_call_outlasts_it() {
        let root = scratch("deadline");
        let homes = [
            home_with_sessions(&root, "first"),
            home_with_sessions(&root, "second"),
        ];
        assert_eq!(READ_DEADLINE, Duration::from_secs(10));
        // Far from the deadline a call gets its own limit.
        let mut limits = vec![];
        let _ = listed_across(&homes[..1], true, &open_bounds(), |_, limit| {
            limits.push(limit);
            Ok(b"[]".to_vec())
        });
        assert_eq!(limits, [TIME_LIMIT]);

        // Near it, a call gets only what is left, and a home asked past it is a time-out.
        let left = Duration::from_millis(200);
        let bounds = ReadBounds {
            deadline: Instant::now() + left,
            switched_off: &never,
        };
        let mut limits = vec![];
        let (status, listed) = told_by(&homes, true, &bounds, |_, limit| {
            limits.push(limit);
            std::thread::sleep(left + Duration::from_millis(50));
            Ok(list(&[(41, 1_000, "a")]))
        });
        assert_eq!(limits.len(), 1);
        assert!(limits[0] <= left);
        assert_eq!((status, pids(&listed)), (ReadStatus::Read, vec![41]));

        // A deadline already passed asks no home, and the read timed out.
        let bounds = ReadBounds {
            deadline: Instant::now(),
            switched_off: &never,
        };
        let (status, _) = told_by(&homes, true, &bounds, |_, _| Ok(b"[]".to_vec()));
        assert_eq!(status, ReadStatus::TimedOut);
    }

    #[test]
    fn each_home_is_read_through_the_call_with_its_own_folder() {
        let root = scratch("through");
        let home = root.join("home");
        let default_home = home_with_sessions(&home, ".claude");
        let profile = home_with_sessions(&root, "profile");
        let program = root.join("claude");
        let script = format!(
            "case \"${{CLAUDE_CONFIG_DIR-unset}}\" in\n\
             unset) printf '%s' '{default}' ;;\n\
             '{profile}') printf '%s' '{named}' ;;\n\
             *) exit 3 ;;\nesac",
            default = String::from_utf8(list(&[(41, 1_000, "a")])).expect("text"),
            named = String::from_utf8(list(&[(42, 2_000, "b")])).expect("text"),
            profile = profile.display(),
        );
        crate::test_program::write_stand_in(&program, &script);
        let deadline = Instant::now() + READ_DEADLINE;
        let (status, listed) = told(read_homes(
            &program,
            &home,
            &[default_home, profile],
            &root,
            true,
            deadline,
            &never,
        ));
        assert_eq!((status, pids(&listed)), (ReadStatus::Read, vec![41, 42]));
    }

    /// A hand probe of every config home on this Mac:
    /// `cargo test real_sessions_of_every_home -- --ignored --nocapture`.
    #[test]
    #[ignore = "runs the installed Claude Code"]
    fn real_sessions_of_every_home_are_read() {
        let home = PathBuf::from(std::env::var_os("HOME").expect("a home folder"));
        let program = installed_program(&home).expect("Claude Code is installed");
        let homes = super::super::config_homes();
        let root = scratch("real");
        let deadline = Instant::now() + READ_DEADLINE;
        let (status, listed) = told(read_homes(
            &program, &home, &homes, &root, false, deadline, &never,
        ));
        println!("{} config homes, {status:?}", homes.len());
        for session in &listed {
            println!("{} {:?}", session.folder.display(), session.state);
        }
    }
}

#[test]
fn the_five_second_pace_holds_for_steps_asks_only() {
    let reads_with = |with_steps: bool| {
        let start = Instant::now();
        let mut pace = RecordsPace::default();
        let mut reads = 0;
        for second in (0..3600).step_by(2) {
            let now = start + Duration::from_secs(second);
            if super::files_due(second % 10 == 0, false, with_steps, pace.due(now)) {
                pace.read_at(now);
                reads += 1;
            }
        }
        reads
    };
    assert_eq!(reads_with(false), 360, "only with each 10 s list read");
    assert!(reads_with(true) >= 600, "{}", reads_with(true));
    assert!(
        super::files_due(false, true, false, false),
        "a change reads at once"
    );
}

/// Three screens ask in the same two seconds for an hour, then Git goes on alone.
#[test]
fn one_read_in_ten_seconds_serves_monitor_needs_you_and_git() {
    let start = Instant::now();
    let sessions = [(41, Some(1))];
    let mut reader = super::Reader::switched_on();
    let mut reads: Vec<(u64, bool)> = vec![];
    let mut ask = |second: u64, shows_names: bool| {
        let now = start + Duration::from_secs(second);
        reader.list_for_ask(now, &sessions, shows_names, |keep_names| {
            reads.push((second, keep_names));
            ListRead::of_one_home(vec![])
        })
    };
    let asks = (0..3600).step_by(2);
    let git_first = |second: u64| [false, true, true].map(|shows| (second, shows));
    for (second, shows_names) in asks.flat_map(git_first) {
        assert!(ask(second, shows_names).is_some());
    }
    for second in (3600..3660).step_by(2) {
        assert!(ask(second, false).is_some());
    }
    assert_eq!(reads.len(), 366, "one read in ten seconds for all three");
    assert!(
        reads
            .windows(2)
            .all(|pair| pair[1].0 - pair[0].0 >= STEADY_GAP.as_secs())
    );
    // Not before any screen that shows names asked, nor ten seconds after the last one did, at 3598.
    for (second, keeps_names) in reads {
        assert_eq!(keeps_names, second > 0 && second < 3608, "at {second}");
    }
}

/// Names the person switched off are off for every ask, and a screen that says they are on is
/// heard by a Git ask that overtakes its own first one.
#[test]
fn a_git_ask_reads_names_only_beside_a_screen_that_shows_them() {
    let sessions = [(41, Some(1))];
    let names_read = |reader: &mut super::Reader, shows_names: bool| {
        let mut kept = None;
        reader.pace = Pace::default();
        let asked = reader.list_for_ask(Instant::now(), &sessions, shows_names, |keep_names| {
            kept = Some(keep_names);
            ListRead::of_one_home(vec![])
        });
        assert_eq!(asked, Some(true));
        kept
    };
    let mut reader = super::Reader::switched_on();
    assert_eq!(names_read(&mut reader, false), Some(false));
    reader.names_asked = Some(Instant::now());
    assert_eq!(names_read(&mut reader, false), Some(true));
    for unread in [Switch::Unread, Switch::Off] {
        reader.names_switch = unread;
        assert_eq!(names_read(&mut reader, true), Some(false), "{unread:?}");
    }
}

#[test]
fn a_read_switched_off_answers_git_nothing_and_reads_nothing() {
    for unread in [Switch::Unread, Switch::Off] {
        let mut reader = super::Reader {
            list_switch: unread,
            ..super::Reader::switched_on()
        };
        let asked = reader.list_for_ask(Instant::now(), &[(41, Some(1))], false, |_| {
            panic!("a read whose switch is {unread:?} ran")
        });
        assert_eq!(asked, None);
    }

    let nowhere = std::path::Path::new("/nowhere");
    assert_eq!(
        super::for_git::agents_here(nowhere, &[], nowhere, None),
        None
    );
    super::set_reading(false);
    assert_eq!(
        super::for_git::agents_here(nowhere, &[], nowhere, None),
        None
    );
    super::set_reading(true);
    assert!(super::for_git::agents_here(nowhere, &[], nowhere, None).is_some());
}

/// What Git's page gets, from sessions planted in a real repository with a linked worktree inside
/// it: the rows are built on macOS alone.
#[cfg(target_os = "macos")]
mod for_git {
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    use serde_json::{Value, json};

    use super::super::for_git::cut;
    use super::super::held_list::{HomeRead, ListRead};
    use super::super::parse::parse_sessions;
    use super::super::{AllFolders, ReadStatus, Reader, joined, now_ms, targets, worktree_folders};
    use super::PLANTED;
    use crate::test_folder::TestFolder;
    use agents_at_work::worktrees_listed::{open_worktree, worktree_at};

    const STARTED_S: i64 = 1_700_000_000;

    struct Planted {
        base: TestFolder,
        repo: PathBuf,
        /// A worktree of the same repository, inside the main one as agents make them.
        inner: PathBuf,
        reader: Reader,
        sessions: Vec<super::super::SeenSession>,
    }

    impl Planted {
        fn new(label: &str) -> Self {
            let base = TestFolder::canonical(&format!("agents-here-{label}"));
            let repo = base.join("shop");
            let inner = repo.join(".worktrees/fix");
            fs::create_dir_all(repo.join("map/domains")).expect("the open folder");
            fs::write(repo.join("map/domains/order.md"), "# Order\n").expect("a document");
            let planted = Self {
                base,
                repo,
                inner,
                reader: Reader::switched_on(),
                sessions: vec![],
            };
            test_git_settings::repository(&planted.repo, &[]);
            planted.git(&["add", "map"]);
            planted.git(&["commit", "-q", "-m", "first"]);
            planted.git(&["worktree", "add", "-q", "-b", "fix", ".worktrees/fix"]);
            planted
        }

        fn git(&self, args: &[&str]) {
            let output = Command::new("git")
                .args(args)
                .current_dir(&self.repo)
                .env("HOME", &*self.base)
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .env("GIT_AUTHOR_NAME", "Kim")
                .env("GIT_AUTHOR_EMAIL", "kim@example.com")
                .env("GIT_COMMITTER_NAME", "Kim")
                .env("GIT_COMMITTER_EMAIL", "kim@example.com")
                .output()
                .expect("git runs");
            assert!(output.status.success(), "git {args:?}");
        }

        /// The list says these sessions, each named and with an id of its own.
        fn listed(&mut self, sessions: &[(&Path, Value)]) {
            let mut entries = vec![];
            self.sessions.clear();
            for (pid, (folder, says)) in (41..).zip(sessions) {
                let mut entry = json!({
                    "pid": pid, "cwd": folder, "kind": "interactive", "name": PLANTED,
                    "startedAt": STARTED_S * 1000, "sessionId": format!("{PLANTED}-{pid}"),
                });
                let says = says.as_object().expect("a state").clone();
                entry.as_object_mut().expect("an entry").extend(says);
                entries.push(entry);
                self.sessions.push((pid, Some(STARTED_S)));
            }
            let listed = parse_sessions(&json!(entries).to_string(), true).expect("a list");
            assert_eq!(listed.len(), sessions.len(), "an entry is unknown");
            self.reader.take(ListRead::of_one_home(listed));
        }

        fn answer(&mut self, top: &Path, held: Option<u64>) -> Value {
            let worktrees = worktree_folders(top);
            let read = self.reader.answer(
                &self.sessions,
                &AllFolders::of(worktrees.clone(), &[]),
                held,
                false,
            );
            let worktree = worktree_at(top, &worktrees);
            serde_json::to_value(cut(read, worktree)).expect("an answer")
        }

        /// The first session listed uses a tool in `repo` now, and its files are read.
        fn uses_a_tool_now(&mut self, repo: &Path) -> Vec<(PathBuf, String)> {
            let folder_name: String = repo
                .to_string_lossy()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                .collect();
            let home = self.base.join(".claude");
            let project = home.join("projects").join(folder_name);
            fs::create_dir_all(&project).expect("the session's folder");
            let stamp = rfc3339_time::Timestamp::from_unix_seconds(now_ms() / 1000)
                .expect("a time")
                .to_text();
            let record = format!(
                r#"{{"type":"assistant","cwd":{},"timestamp":"{stamp}","message":{{"model":"{PLANTED}","role":"assistant","content":[{{"type":"tool_use","id":"toolu_1","name":"Bash","input":{{"command":"echo {PLANTED}"}}}}],"usage":{{"input_tokens":3}}}}}}"#,
                json!(repo),
            );
            fs::write(project.join(format!("{PLANTED}-41.jsonl")), record + "\n")
                .expect("a session");
            let worktrees = worktree_folders(repo);
            self.reader.follower.set_steps(true);
            let followed = joined(self.reader.held.sessions(), &self.sessions, &worktrees);
            self.reader
                .follower
                .read(&targets(&followed), &[home], &worktrees, now_ms());
            worktrees
        }

        fn states(&mut self, top: &Path) -> Value {
            self.answer(top, None)["sessions"].clone()
        }
    }

    fn working() -> Value {
        json!({ "status": "busy" })
    }

    fn asking() -> Value {
        json!({ "status": "waiting", "waitingFor": "permission prompt" })
    }

    fn replied() -> Value {
        json!({ "status": "idle" })
    }

    /// Every shape of the answer, as the page's tests serve it. `ATLAS_WRITE_GIT_SCREEN=1`
    /// rewrites the record.
    #[test]
    fn each_state_reaches_git_as_its_own_word() {
        let mut planted = Planted::new("states");
        let repo = planted.repo.clone();
        let input = json!({ "status": "waiting", "waitingFor": "input needed" });
        let failed = json!({ "state": "failed" });
        let cases: [(&str, Vec<Value>); 7] = [
            ("working", vec![working()]),
            ("waiting", vec![asking()]),
            ("waiting for an answer", vec![input]),
            ("replied", vec![replied()]),
            ("failed", vec![failed]),
            ("several", vec![replied(), working(), asking()]),
            ("ended", vec![]),
        ];
        let inner = planted.inner.clone();
        let mut calls = vec![];
        for (case, says) in cases {
            let sessions: Vec<(&Path, Value)> = says
                .into_iter()
                .map(|says| (repo.as_path(), says))
                .collect();
            planted.listed(&sessions);
            calls.push(json!({
                "case": case, "args": { "readSerial": null }, "answer": planted.answer(&repo, None),
            }));
        }
        let held = calls[6]["answer"]["readSerial"].as_u64();
        calls.push(json!({
            "case": "unchanged", "args": { "readSerial": held }, "answer": planted.answer(&repo, held),
        }));
        planted.listed(&[(&repo, replied()), (&inner, asking()), (&inner, working())]);
        calls.push(json!({
            "case": "in another worktree too", "args": { "readSerial": null }, "answer": planted.answer(&repo, None),
        }));
        // What `None` is on the page, which `a_read_switched_off_answers_git_nothing` makes.
        calls.push(json!({
            "case": "switched off, or another read runs", "args": { "readSerial": null }, "answer": null,
        }));
        let text = serde_json::to_string_pretty(&calls).expect("the record") + "\n";
        let file = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../tests/fixtures/git-screen/git_agents_here.json");
        if std::env::var_os("ATLAS_WRITE_GIT_SCREEN").is_some() {
            fs::write(&file, &text).expect("the record is written");
        }
        assert!(
            fs::read_to_string(&file).unwrap_or_default() == text,
            "{} is not what Rust answers: \
             run ATLAS_WRITE_GIT_SCREEN=1 cargo test --manifest-path src-tauri/Cargo.toml -p session-reading --lib agent_sessions",
            file.display()
        );
    }

    #[test]
    fn a_session_is_told_with_the_worktree_its_folder_lies_in() {
        let mut planted = Planted::new("folders");
        let (repo, inner) = (planted.repo.clone(), planted.inner.clone());
        let [below, below_inner, beside] = [
            repo.join("map/domains"),
            inner.join("map"),
            planted.base.join("shop-two"),
        ];
        fs::create_dir_all(&beside).expect("a neighbour whose name starts alike");
        planted.listed(&[
            (&below, working()),
            (&below_inner, asking()),
            (&beside, replied()),
        ]);
        let both = json!([
            { "state": "working", "worktreeId": "main" },
            { "state": "waiting", "worktreeId": "fix" },
        ]);
        for (top, own) in [(&repo, "main"), (&inner, "fix")] {
            let answer = planted.answer(top, None);
            assert_eq!(answer["sessions"], both, "the neighbour is left out");
            assert_eq!(answer["openWorktreeId"], own);
        }
        // The top of no listed worktree is told nothing of the one around it.
        assert_eq!(planted.states(&repo.join("map")), json!([]));
    }

    #[test]
    fn a_detached_worktree_and_two_sessions_in_one_are_told_each() {
        let mut planted = Planted::new("detached");
        let repo = planted.repo.clone();
        let detached = planted.base.join("shop-detached");
        let to = detached.to_string_lossy().into_owned();
        planted.git(&["worktree", "add", "-q", "--detach", &to]);
        planted.listed(&[(&detached, working()), (&detached, asking())]);
        let answer = planted.answer(&repo, None);
        assert_eq!(answer["openWorktreeId"], "main");
        assert_eq!(
            answer["sessions"],
            json!([
                { "state": "working", "worktreeId": "shop-detached" },
                { "state": "waiting", "worktreeId": "shop-detached" },
            ])
        );
    }

    #[test]
    fn an_agent_in_a_worktree_called_main_is_not_one_of_the_open_folder() {
        let mut planted = Planted::new("called-main");
        let (repo, other) = (planted.repo.clone(), planted.base.join("main"));
        let to = other.to_string_lossy().into_owned();
        planted.git(&["worktree", "add", "-q", "-b", "topic", &to]);
        planted.listed(&[(&other, working())]);
        for (top, own) in [(&repo, "main"), (&other, "main/")] {
            let answer = planted.answer(top, None);
            assert_eq!(answer["openWorktreeId"], own);
            assert_eq!(
                answer["sessions"],
                json!([{ "state": "working", "worktreeId": "main/" }])
            );
        }
    }

    #[test]
    fn a_record_that_is_a_link_brings_no_other_repositorys_session() {
        let mut planted = Planted::new("linked-record");
        let repo = planted.repo.clone();
        let (other, private) = (planted.base.join("other"), planted.base.join("private"));
        test_git_settings::repository(&other, &[]);
        let (at, to) = (other.to_string_lossy(), private.to_string_lossy());
        planted.git(&["-C", &at, "commit", "-q", "--allow-empty", "-m", "first"]);
        planted.git(&["-C", &at, "worktree", "add", "-q", "--detach", &to]);
        let record = Path::new("worktrees").join("private");
        let link = repo.join(".git").join(&record);
        std::os::unix::fs::symlink(other.join(".git").join(&record), link).expect("a link");
        planted.listed(&[(&private, working())]);
        assert_eq!(planted.states(&repo), json!([]));
    }

    /// Its folder lay inside the main worktree, so by its path alone it would count for that one.
    #[test]
    fn an_agent_whose_worktree_was_removed_counts_for_no_other() {
        let mut planted = Planted::new("removed");
        let (repo, inner) = (planted.repo.clone(), planted.inner.clone());
        planted.listed(&[(&inner, working())]);
        let before = planted.answer(&repo, None);
        assert_eq!(before["sessions"][0]["worktreeId"], "fix");
        let held = before["readSerial"].as_u64();
        fs::remove_dir_all(&inner).expect("the folder goes first");
        assert_eq!(planted.answer(&repo, held)["sessions"], json!([]));
        planted.git(&["worktree", "prune"]);
        assert_eq!(planted.states(&repo), json!([]));
    }

    #[test]
    fn the_open_folder_leads_to_the_top_of_its_own_worktree() {
        let planted = Planted::new("top");
        let granted = granted_vault::EnforcedScope::granting(std::slice::from_ref(&*planted.base));
        let git = |folder: &Path| git_calls::repo::find_repo_root(folder).expect("git answers");
        for folder in [
            planted.repo.clone(),
            planted.repo.join("map"),
            planted.inner.join("map/domains"),
        ] {
            let found = open_worktree(&folder.to_string_lossy());
            assert!(found.is_some());
            assert_eq!(found, git(&folder), "{}", folder.display());
        }
        let outside = planted.base.join("notes");
        fs::create_dir_all(&outside).expect("a folder outside");
        assert_eq!(open_worktree(&outside.to_string_lossy()), None);
        drop(granted);
        let _none = granted_vault::EnforcedScope::granting(&[]);
        assert_eq!(open_worktree(&planted.repo.to_string_lossy()), None);
    }

    #[test]
    fn a_failed_read_keeps_who_waits_for_git_until_the_agent_uses_a_tool() {
        let mut planted = Planted::new("held");
        let repo = planted.repo.clone();
        planted.listed(&[(&repo, asking())]);
        let state = |planted: &mut Planted| planted.states(&repo)[0]["state"].clone();
        let session = planted.reader.held.sessions()[0].clone();
        let a_minute_ago = ListRead::of_one_home(vec![session]);
        planted
            .reader
            .held
            .take(a_minute_ago.homes, now_ms() - 60_000);
        let failed = HomeRead {
            home: "/home".into(),
            sessions: Err(ReadStatus::Failed),
        };
        planted.reader.take(ListRead::across(vec![failed]));
        assert_eq!(state(&mut planted), "waiting");
        planted.uses_a_tool_now(&repo);
        assert_eq!(state(&mut planted), "open");
    }

    /// The row holds a name, a model and a step; Git's payload is written out whole.
    #[test]
    fn nothing_but_a_state_and_a_worktree_reaches_git() {
        let mut planted = Planted::new("payload");
        let repo = planted.repo.clone();
        let inner = planted.inner.clone();
        planted.listed(&[(&repo, working()), (&inner, asking())]);
        let worktrees = planted.uses_a_tool_now(&repo);

        let monitors = planted.reader.answer(
            &planted.sessions,
            &AllFolders::of(worktrees, &[]),
            None,
            true,
        );
        let row = serde_json::to_value(monitors.rows).expect("rows")[0].clone();
        assert_eq!(row["name"], PLANTED);
        assert_eq!(row["model"], PLANTED);
        assert!(row["steps"].to_string().contains(PLANTED), "{row}");

        let answer = planted.answer(&repo, None);
        assert_eq!(
            answer,
            json!({
                "readSerial": answer["readSerial"],
                "openWorktreeId": "main",
                "sessions": [
                    { "state": "working", "worktreeId": "main" },
                    { "state": "waiting", "worktreeId": "fix" },
                ],
            })
        );
    }
}
