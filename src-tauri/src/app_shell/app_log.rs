use std::fs;
use std::io::Write;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub(crate) async fn reveal_app_log_dir(app: AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .app_log_dir()
        .map_err(|err| super::reveal_failure(err.to_string()))?;
    crate::blocking::run_blocking(move || reveal_log_dir(dir).map_err(super::reveal_failure)).await
}

fn reveal_log_dir(dir: PathBuf) -> Result<(), String> {
    fs::create_dir_all(&dir).map_err(|err| err.to_string())?;

    #[cfg(target_os = "macos")]
    {
        super::open_folder_in_finder(&dir)
    }

    // Explorer and Linux file managers open the parent with the log folder selected.
    #[cfg(not(target_os = "macos"))]
    {
        super::reveal_in_file_manager(&dir)
    }
}

/// The release binary is stripped, so this line is the only record of where it died.
fn format_panic_report(thread_name: &str, location: &str, message: &str) -> String {
    format!("panic in thread '{thread_name}' at {location}: {message}")
}

/// Where the hook writes a panic's line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PanicSink {
    PanicLog,
    Stderr,
}

/// Whether the message of a panic on the thread named, raised in the file named, may quote the open
/// folder. The root names who knows: the modules that work on the folder stand above this one.
type WithholdsMessage = fn(Option<&str>, Option<&str>) -> bool;

type PanicHook = Box<dyn Fn(&std::panic::PanicHookInfo<'_>) + Send + Sync + 'static>;

/// The app's panic hook: one line of thread, location and message to `panic.log`, then stderr,
/// then `previous`. A layout's panic gets the words "layout panic" for its message and skips
/// `previous`, which would print it: the message can quote a concept id of the open folder.
fn panic_logger(
    previous: PanicHook,
    withholds_message: WithholdsMessage,
    write: impl Fn(PanicSink, &str) + Send + Sync + 'static,
) -> PanicHook {
    Box::new(move |info| {
        let thread = std::thread::current();
        let withheld = withholds_message(
            thread.name(),
            info.location().map(std::panic::Location::file),
        );
        let message = if withheld {
            "layout panic".to_string()
        } else {
            info.payload()
                .downcast_ref::<&str>()
                .map(|text| (*text).to_string())
                .or_else(|| info.payload().downcast_ref::<String>().cloned())
                .unwrap_or_else(|| "unknown panic payload".to_string())
        };
        let location = info.location().map_or_else(
            || "unknown location".to_string(),
            |at| format!("{}:{}:{}", at.file(), at.line(), at.column()),
        );
        let report = format_panic_report(thread.name().unwrap_or("unnamed"), &location, &message);
        write(PanicSink::PanicLog, &report);
        write(PanicSink::Stderr, &report);
        if !withheld {
            previous(info);
        }
    })
}

/// Writes `panic.log` and stderr, then defers to the previous hook. Never touches `log`.
pub(crate) fn install_panic_logger(withholds_message: WithholdsMessage) {
    let previous = std::panic::take_hook();
    std::panic::set_hook(panic_logger(
        previous,
        withholds_message,
        |sink, report| match sink {
            // No `log::error!`: the logger can itself panic, and a panic inside the hook aborts.
            PanicSink::PanicLog => append_panic_report_file(report),
            // `writeln!`, not `eprintln!`, which panics on a closed pipe, a real state for a
            // Finder-launched app; a double panic would lose both reports.
            PanicSink::Stderr => {
                let _ = writeln!(std::io::stderr(), "{report}");
            }
        },
    ));
}

/// fern panics on a failed stderr write, and the parent may close the pipe any time.
pub(crate) struct QuietStderr;

impl Write for QuietStderr {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let _ = std::io::stderr().write_all(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        let _ = std::io::stderr().flush();
        Ok(())
    }
}

/// Same directory as the log plugin on macOS.
#[cfg(target_os = "macos")]
fn panic_report_path() -> Option<PathBuf> {
    Some(
        crate::home::home_folder()?
            .join("Library")
            .join("Logs")
            .join("dev.jinan.ontology-atlas")
            .join("panic.log"),
    )
}

#[cfg(not(target_os = "macos"))]
fn panic_report_path() -> Option<PathBuf> {
    None
}

fn append_panic_report_file(report: &str) {
    let Some(path) = panic_report_path() else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        let _ = writeln!(file, "[unix {stamp}] {report}");
    }
}

/// Puts WebView crashes in the native log, which a shipped app otherwise never shows.
/// Bounded so a runaway page cannot fill it.
#[tauri::command]
pub(crate) async fn log_webview_error(
    message: String,
    source: Option<String>,
    line: Option<u32>,
    column: Option<u32>,
    stack: Option<String>,
    kind: String,
) -> Result<(), String> {
    let report = format_webview_error_report(
        &message,
        source.as_deref(),
        line,
        column,
        stack.as_deref(),
        &kind,
    );
    log::error!("{report}");
    Ok(())
}

fn format_webview_error_report(
    message: &str,
    source: Option<&str>,
    line: Option<u32>,
    column: Option<u32>,
    stack: Option<&str>,
    kind: &str,
) -> String {
    fn clip(text: &str, max: usize) -> String {
        if text.chars().count() <= max {
            return text.to_string();
        }
        let head: String = text.chars().take(max).collect();
        format!("{head}… (clipped)")
    }
    let kind = match kind {
        "error" | "unhandledrejection" | "render" => kind,
        _ => "unknown",
    };
    let mut report = format!("webview {kind}: {}", clip(message, 2_000));
    if let Some(source) = source.filter(|s| !s.is_empty()) {
        report.push_str(&format!(" at {}", clip(source, 512)));
        if let Some(line) = line {
            report.push_str(&format!(":{line}"));
            if let Some(column) = column {
                report.push_str(&format!(":{column}"));
            }
        }
    }
    if let Some(stack) = stack.filter(|s| !s.is_empty()) {
        report.push('\n');
        report.push_str(&clip(stack, 8_000));
    }
    report
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_log_folder_that_cannot_be_made_is_reveal_failed_before_the_shell() {
        let root = tempfile::tempdir().expect("a temporary folder");
        let file = root.path().join("a-file");
        std::fs::write(&file, "not a folder").unwrap();
        let error = super::reveal_log_dir(file.join("logs"))
            .map_err(super::super::reveal_failure)
            .unwrap_err();
        assert!(error.starts_with("reveal-failed: "), "{error}");
    }

    #[test]
    fn reveal_app_log_dir_is_registered_without_arguments() {
        let source = include_str!("../lib.rs");
        let handler = source
            .split("tauri::generate_handler![")
            .nth(1)
            .and_then(|rest| rest.split("])").next())
            .expect("Tauri invoke handler");
        assert!(handler.contains("reveal_app_log_dir,"));
        assert!(
            include_str!("app_log.rs")
                .contains("fn reveal_app_log_dir(app: AppHandle) -> Result<(), String>")
        );
    }
}

#[cfg(test)]
mod webview_error_report_tests {
    use super::format_webview_error_report;

    #[test]
    fn report_names_kind_location_and_stack() {
        let report = format_webview_error_report(
            "boom",
            Some("http://tauri.localhost/app.js"),
            Some(12),
            Some(5),
            Some("Error: boom\n  at f"),
            "render",
        );
        assert_eq!(
            report,
            "webview render: boom at http://tauri.localhost/app.js:12:5\nError: boom\n  at f"
        );
    }

    #[test]
    fn report_clips_runaway_text_and_unknown_kinds() {
        let long = "x".repeat(3_000);
        let report = format_webview_error_report(&long, None, None, None, None, "weird");
        assert!(report.starts_with("webview unknown: "));
        assert!(report.ends_with("… (clipped)"));
        assert!(report.chars().count() < 2_100);
    }
}

#[cfg(test)]
mod panic_report_tests {
    use std::sync::{Arc, Mutex};

    use super::{PanicSink, format_panic_report, panic_logger};

    /// The process has one panic hook, so the tests that set it take turns.
    static PLANTING: Mutex<()> = Mutex::new(());

    /// The lines a planted panic on a thread named `thread` leaves, with each sink, and whether
    /// the previous hook was called for it. The hook is the process's own while set, so only the
    /// planted thread's lines are kept.
    fn planted_panic(
        thread: &'static str,
        marker: &'static str,
    ) -> (Vec<(PanicSink, String)>, bool) {
        let _one_hook_at_a_time = PLANTING
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let written: Arc<Mutex<Vec<(PanicSink, String)>>> = Arc::default();
        let passed_on: Arc<Mutex<Vec<String>>> = Arc::default();
        let (write_to, pass_to) = (Arc::clone(&written), Arc::clone(&passed_on));
        let hook = panic_logger(
            Box::new(move |_| {
                let current = std::thread::current();
                pass_to
                    .lock()
                    .unwrap()
                    .push(current.name().unwrap_or_default().to_string());
            }),
            crate::open_vault::layout::withholds_message,
            move |sink, line| write_to.lock().unwrap().push((sink, line.to_string())),
        );
        let previous = std::panic::take_hook();
        std::panic::set_hook(hook);
        let planted = std::thread::Builder::new()
            .name(thread.into())
            .spawn(move || panic!("{marker}"))
            .unwrap()
            .join();
        std::panic::set_hook(previous);
        assert!(planted.is_err());
        let lines = written
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, line)| line.contains(thread))
            .cloned()
            .collect();
        let passed = passed_on.lock().unwrap().iter().any(|name| name == thread);
        (lines, passed)
    }

    #[test]
    fn a_layout_panic_leaves_its_marker_out_of_the_panic_log_and_stderr() {
        let marker = "concept:planted-marker-7f3a";
        let (lines, passed_on) = planted_panic("open-vault-layout-planted", marker);
        let sinks: Vec<PanicSink> = lines.iter().map(|(sink, _)| *sink).collect();
        assert_eq!(sinks, [PanicSink::PanicLog, PanicSink::Stderr]);
        for (sink, line) in &lines {
            assert!(!line.contains(marker), "{sink:?}: {line}");
            assert!(line.contains(&format!("{}:", file!())), "{sink:?}: {line}");
            assert!(line.ends_with("layout panic"), "{sink:?}: {line}");
        }
        assert!(!passed_on, "the previous hook would print the message");
    }

    #[test]
    fn another_panic_keeps_its_message_and_reaches_the_previous_hook() {
        let marker = "planted-message-c41e";
        let (lines, passed_on) = planted_panic("panic-log-planted", marker);
        assert_eq!(lines.len(), 2);
        assert!(lines.iter().all(|(_, line)| line.ends_with(marker)));
        assert!(passed_on);
    }

    #[test]
    fn panic_report_names_thread_location_and_message() {
        assert_eq!(
            format_panic_report("main", "src/lib.rs:12:5", "index out of bounds"),
            "panic in thread 'main' at src/lib.rs:12:5: index out of bounds"
        );
    }

    #[test]
    fn panic_report_keeps_the_unknown_placeholders_readable() {
        assert_eq!(
            format_panic_report("unnamed", "unknown location", "unknown panic payload"),
            "panic in thread 'unnamed' at unknown location: unknown panic payload"
        );
    }
}
