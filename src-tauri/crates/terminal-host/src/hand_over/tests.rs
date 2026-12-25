use std::fs;
use std::process::{Command, Stdio};

use super::*;

/// What Claude Code 2.1.358 handed its status line in a throwaway home, shortened.
fn data(limits: &str, answered: bool, talk: &Path) -> String {
    let (milliseconds, talk) = (if answered { 44 } else { 0 }, talk.display());
    format!(
        r#"{{"session_id":"a","transcript_path":"{talk}","session_name":"a \"rate_limits\":{{\"five_hour\":{{\"used_percentage\":99","cost":{{"total_cost_usd":0.1,"total_api_duration_ms":{milliseconds},"total_lines_added":0}}{limits},"thinking":{{"enabled":true}}}}"#
    )
}

const BOTH: &str = r#","rate_limits":{"five_hour":{"used_percentage":43.5,"resets_at":1798172547},"seven_day":{"used_percentage":12,"resets_at":1798465347},"later":{"used_percentage":7}}"#;

struct Drawn {
    folder: TempDir,
    figures: std::path::PathBuf,
}

impl Drawn {
    fn new() -> Self {
        let folder = tempfile::Builder::new().prefix("it's ").tempdir().unwrap();
        let figures = folder.path().join(FIGURES);
        fs::write(folder.path().join("talk"), "").unwrap();
        Self { folder, figures }
    }

    fn data(&self, limits: &str, answered: bool) -> String {
        data(limits, answered, &self.folder.path().join("talk"))
    }

    /// Runs `line` as Claude Code runs one. Its output, and whether it ended well.
    fn run(line: &str, data: &str) -> (String, bool) {
        let mut child = Command::new("/bin/sh")
            .args(["-c", line])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let _ = child.stdin.take().unwrap().write_all(data.as_bytes());
        let output = child.wait_with_output().unwrap();
        let told = [output.stdout, output.stderr].concat();
        (String::from_utf8(told).unwrap(), output.status.success())
    }

    fn draw(&self, own: Option<&str>, data: &str) -> (String, bool) {
        Self::run(&command(&self.figures, own).unwrap(), data)
    }

    fn told(&self) -> Option<Usage> {
        read(&self.figures)
    }
}

fn percents(usage: Option<Usage>) -> (Option<f64>, Option<f64>) {
    let Some(Usage::Figures {
        five_hour, weekly, ..
    }) = usage
    else {
        panic!("{usage:?}")
    };
    (
        five_hour.map(|limit| limit.percent),
        weekly.map(|limit| limit.percent),
    )
}

#[test]
fn a_person_s_line_prints_and_ends_as_it_does_without_atlas() {
    let drawn = Drawn::new();
    let data = drawn.data(BOTH, true);
    for own in [
        "/bin/cat",
        "read -r a; echo \"$a\" | /usr/bin/wc -c; echo é '(' \"$0\" # )",
        "echo reads nothing",
        "echo out; echo err >&2; exit 3",
        "no-such-program --at-all",
        "/bin/cat <<E\nhere\nE",
        "if broken (",
    ] {
        let (mine, alone) = (drawn.draw(Some(own), &data), Drawn::run(own, &data));
        assert_eq!(mine.1, alone.1, "{own}");
        // A shell names the place of an error in the text it read.
        if own != "if broken (" && !own.starts_with("no-such") {
            assert_eq!(mine.0, alone.0, "{own}");
        }
        assert_eq!(percents(drawn.told()), (Some(43.5), Some(12.0)), "{own}");
        fs::remove_file(&drawn.figures).unwrap();
    }
    assert_eq!(drawn.draw(None, &data), (String::new(), true));
}

#[test]
fn a_person_s_line_that_never_ends_still_leaves_the_figures() {
    let drawn = Drawn::new();
    let line = command(&drawn.figures, Some("exec /bin/sleep 30")).unwrap();
    let mut child = Command::new("/bin/sh")
        .args(["-c", &line])
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    let data = drawn.data(BOTH, true);
    let _ = child.stdin.take().unwrap().write_all(data.as_bytes());
    let limit = Instant::now() + Duration::from_secs(20);
    while drawn.told().is_none() {
        assert!(Instant::now() < limit);
        std::thread::sleep(Duration::from_millis(5));
    }
    assert!(child.try_wait().unwrap().is_none());
    child.kill().unwrap();
    child.wait().unwrap();
}

#[test]
fn only_the_four_figures_are_written_down() {
    let drawn = Drawn::new();
    let written = |limits: &str, answered| {
        let _ = fs::remove_file(&drawn.figures);
        drawn.draw(None, &drawn.data(limits, answered));
        fs::read_to_string(&drawn.figures).unwrap()
    };
    assert_eq!(
        written(BOTH, true),
        "figures 43.5 1798172547 12 1798465347\n"
    );
    let week = r#","rate_limits":{"seven_day":{"resets_at":1798465347,"used_percentage":0}}"#;
    assert_eq!(written(week, true), "figures - - 0 1798465347\n");
    assert_eq!(written("", false), "waiting\n");
    assert_eq!(written("", true), "none\n");
}

#[test]
fn a_line_drawn_again_without_an_answer_makes_no_figure_newer() {
    let drawn = Drawn::new();
    let talk = drawn.folder.path().join("talk");
    let at = |file: &Path, seconds| {
        let file = OpenOptions::new().write(true).open(file).unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_secs(seconds))
            .unwrap();
    };
    let is_old = || {
        let modified = fs::metadata(&drawn.figures).unwrap().modified().unwrap();
        modified == UNIX_EPOCH + Duration::from_secs(2000)
    };
    let data = drawn.data(BOTH, true);
    drawn.draw(None, &data);
    at(&talk, 1000);
    at(&drawn.figures, 2000);
    drawn.draw(None, &data);
    assert!(is_old());
    drawn.draw(None, &data.replace("43.5", "44"));
    assert!(!is_old(), "another figure is told at once");
    at(&drawn.figures, 2000);
    at(&talk, 3000);
    drawn.draw(None, &data.replace("43.5", "44"));
    assert!(!is_old(), "the same figure after an answer is a new one");
}

#[test]
fn what_no_plan_can_say_is_not_told() {
    let read_at = UNIX_EPOCH + Duration::from_hours(499_491);
    let of = |text| usage(text, read_at);
    assert_eq!(of("figures 43 17981"), None, "cut off");
    for odd in ["", "figure 1 2 3 4\n", "\n"] {
        assert_eq!(of(odd), None, "{odd:?}");
    }
    for odd in [
        "figures\n",
        "figures 1.2.3 1798172547 - -\n",
        "figures 5000 1798172547 - -\n",
        "figures 43 99999999999999999999 43 9798172547\n",
    ] {
        assert_eq!(of(odd), Some(Usage::NotGiven), "{odd:?}");
    }
}
