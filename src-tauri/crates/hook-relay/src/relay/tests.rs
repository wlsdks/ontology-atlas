use std::fs;
use std::time::Instant;

use super::*;

const REFUSAL: &str = r#"{"no":"한"}"#;

/// A folder as a run has it.
struct Run {
    _above: tempfile::TempDir,
    folder: PathBuf,
}

fn a_run() -> Run {
    let above = tempfile::tempdir().unwrap();
    // As short as can be on Unix, where the name of a socket has room for a hundred letters.
    #[cfg(unix)]
    let folder = above.path().to_path_buf();
    #[cfg(windows)]
    let folder = {
        let place = above.path().file_name().unwrap().to_string_lossy();
        let folder = above.path().join(format!("atlas-run-{place}"));
        crate::windows::make_own_folder(&folder).unwrap();
        folder
    };
    Run {
        _above: above,
        folder,
    }
}

fn prints(folder: &Path, words: &[&str], report: &str) -> String {
    let words = words.iter().map(OsString::from);
    let hook = Hook::read(Some(folder.into()), words, |text| Some(text.to_owned()));
    let mut printed = Vec::new();
    let hook = hook.expect("a hook");
    hook.carries(&mut report.as_bytes(), &mut printed);
    String::from_utf8(printed).unwrap()
}

/// One end that answers each report with `says`, and tells what it was told.
#[cfg(unix)]
fn atlas(folder: &Path, says: &'static str) -> Receiver<Vec<u8>> {
    let listener = std::os::unix::net::UnixListener::bind(folder.join(crate::SOCKET)).unwrap();
    let (tell, told) = channel();
    thread::spawn(move || {
        for joined in listener.incoming() {
            let mut joined = joined.unwrap();
            let mut report = Vec::new();
            let mut byte = [0];
            while joined.read(&mut byte).is_ok_and(|read| read == 1) && byte != [0] {
                report.extend(byte);
            }
            let _ = joined.write_all(says.as_bytes());
            let mut read_back = Vec::new();
            let _ = joined.read_to_end(&mut read_back);
            report.extend(read_back);
            if tell.send(report).is_err() {
                return;
            }
        }
    });
    told
}

#[cfg(windows)]
fn atlas(folder: &Path, says: &'static str) -> Receiver<Vec<u8>> {
    use std::sync::Arc;
    let listener = crate::windows::Listener::bind(folder, Arc::new(|| {})).unwrap();
    let (tell, told) = channel();
    thread::spawn(move || {
        loop {
            let Ok(joined) = listener.accept() else {
                thread::sleep(Duration::from_millis(2));
                continue;
            };
            let mut room = [0; 4096];
            let mut report = Vec::new();
            let mut is_answered = false;
            loop {
                match (&joined).read(&mut room) {
                    Ok(0) => break,
                    Ok(read) => report.extend(room.iter().take(read)),
                    Err(_) => thread::sleep(Duration::from_millis(2)),
                }
                if !is_answered && report.last() == Some(&0) {
                    report.pop();
                    is_answered = true;
                    let until = Instant::now() + Duration::from_secs(5);
                    let _ = joined.write_by(until, says.as_bytes());
                }
            }
            if tell.send(report).is_err() {
                return;
            }
        }
    });
    told
}

fn heard(told: &Receiver<Vec<u8>>) -> (String, String) {
    let report = told.recv_timeout(Duration::from_secs(10)).unwrap();
    let report = String::from_utf8(report).unwrap();
    let (head, report) = report.split_once('\n').unwrap();
    let (way, at) = head.split_once(' ').unwrap();
    let (seconds, micros) = at.split_once('.').unwrap();
    assert!(seconds.parse::<u64>().is_ok() && micros.len() == 6, "{at}");
    (way.to_owned(), report.to_owned())
}

#[test]
fn a_report_arrives_whole_and_only_a_question_prints_the_answer() {
    let run = a_run();
    let told = atlas(&run.folder, "{\"yes\":1}\n");
    let long = "\"한\"%&^\n".repeat(50_000);
    assert_eq!(prints(&run.folder, &["says"], &long), "");
    assert_eq!(heard(&told), ("says".into(), long));
    assert_eq!(prints(&run.folder, &["asks"], "one"), "{\"yes\":1}\n");
    assert_eq!(heard(&told), ("asks".into(), "one".into()));
    let of_a_helper = r#"{"agent_id":"a"}"#;
    assert_eq!(prints(&run.folder, &["asks"], of_a_helper), "");
    assert_eq!(heard(&told).0, "says");
}

#[test]
fn a_call_goes_by_what_atlas_answered_and_says_that_it_read_that() {
    for (says, printed) in [
        ("{\"no\":1}\n", "{\"no\":1}\n".to_owned()),
        ("-\n", String::new()),
        ("what\n", format!("{REFUSAL}\n")),
    ] {
        let run = a_run();
        fs::write(run.folder.join(LIMIT), "").unwrap();
        let told = atlas(&run.folder, says);
        let words = ["judges", REFUSAL];
        assert_eq!(prints(&run.folder, &words, "call"), printed, "{says}");
        assert_eq!(heard(&told), ("judges".into(), "call+".into()));
    }
}

#[test]
fn where_atlas_is_gone_a_call_is_held_back_only_by_a_limit_or_where_nobody_is_asked() {
    let run = a_run();
    let words = ["judges", REFUSAL, "asks nobody"];
    let refused = format!("{REFUSAL}\n");
    assert_eq!(prints(&run.folder, &words, "call"), "");
    assert_eq!(prints(&run.folder, &words, "it asks nobody"), refused);
    assert_eq!(prints(&run.folder, &words[..2], "it asks nobody"), "");
    fs::write(run.folder.join(LIMIT), "").unwrap();
    assert_eq!(prints(&run.folder, &words, "call"), refused);
    assert_eq!(prints(&run.folder, &["says"], "call"), "");
    assert_eq!(prints(&run.folder, &["asks"], "call"), "");
    let missed = fs::read_to_string(run.folder.join(NOT_HEARD)).unwrap();
    assert_eq!(missed.lines().count(), 6);
    let nowhere = run.folder.join("nowhere");
    assert_eq!(prints(&nowhere, &words, "call"), refused);
    assert_eq!(prints(&nowhere, &["says"], "call"), "");
}

#[test]
fn only_its_own_two_options_start_it_and_plain_letters_carry_any_text() {
    let run = |words: &[&str]| run(words.iter().map(OsString::from));
    assert_eq!(run(&[]), None);
    assert_eq!(run(&["--relay", "x"]), None);
    assert_eq!(run(&[WITH_ITS_FOLDER, "folder", "other"]), Some(1));
    let text = r#"{"a":"한 %&^' "}"#;
    let plain = in_plain_letters(text);
    assert!(plain.bytes().all(|letter| letter.is_ascii_alphanumeric()));
    assert_eq!(from_plain_letters(&plain).as_deref(), Some(text));
    assert_eq!(from_plain_letters("zz"), None);
}

/// Atlas may hang with its end of the channel open.
#[cfg(unix)]
#[test]
fn an_atlas_that_hangs_holds_an_agent_back_for_seconds_only() {
    let run = a_run();
    let _silent = std::os::unix::net::UnixListener::bind(run.folder.join(crate::SOCKET)).unwrap();
    let began = Instant::now();
    let long = "x".repeat(2_000_000);
    assert_eq!(prints(&run.folder, &["says"], &long), "");
    assert!(began.elapsed() < Duration::from_secs(4));
    fs::write(run.folder.join(LIMIT), "").unwrap();
    let refused = prints(&run.folder, &["judges", REFUSAL], "call");
    assert_eq!(refused, format!("{REFUSAL}\n"));
}
