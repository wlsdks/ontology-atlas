use super::http_output;
use super::local_endpoint::{is_loopback_url, keep_on_this_computer};
use crate::coded_error::coded;
use std::process::Command;

/// No secret on argv; URL, headers and body go via stdin.
pub(crate) fn curl_argv_with_timeout(timeout_seconds: &'static str) -> [&'static str; 9] {
    [
        // Only as the first argument does curl skip ~/.curlrc, whose entries could add
        // redirects or proxies that move the key.
        "--disable",
        "--silent",
        "--show-error",
        "--max-time",
        timeout_seconds,
        "--write-out",
        "\n%{http_code}",
        "--config",
        "-",
    ]
}

pub(super) fn curl_argv() -> [&'static str; 9] {
    curl_argv_with_timeout("20")
}

fn curl_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            _ => out.push(ch),
        }
    }
    out.push('"');
    out
}

/// Keys and vault excerpts travel only here, never argv or temp files.
pub(crate) fn curl_config_for(
    url: &str,
    headers: &[(String, String)],
    body: Option<&str>,
) -> String {
    let mut config = format!("url = {}\n", curl_quote(url));
    for (name, value) in headers {
        config.push_str(&format!(
            "header = {}\n",
            curl_quote(&format!("{name}: {value}"))
        ));
    }
    if let Some(body) = body {
        config.push_str("request = \"POST\"\n");
        config.push_str(&format!("data = {}\n", curl_quote(body)));
    }
    config
}

pub(super) const TIMED_OUT_PREFIX: &str = "timed-out:";

fn curl_failure_message(code: Option<i32>, stderr: &str) -> String {
    match code {
        Some(6) => coded("host-not-found", ""),
        Some(7) => coded("connection-refused", ""),
        // Written out because the screen matches `timed-out:` by prefix and needs the colon.
        Some(28) => format!("{TIMED_OUT_PREFIX} curl exit 28"),
        Some(35) | Some(60) => coded("tls-failed", ""),
        _ if stderr.is_empty() => coded("no-response", ""),
        _ => coded("no-response", stderr),
    }
}

/// The one way a request to `url` starts curl: a loopback `url` never goes through a proxy,
/// and any other host keeps the environment the person set up for it.
pub(crate) fn curl_command(argv: [&'static str; 9], url: &str) -> Command {
    let mut command = Command::new("curl");
    crate::child_process::no_console::hide_console(&mut command);
    command.args(argv);
    if is_loopback_url(url) {
        keep_on_this_computer(&mut command);
    }
    command
}

/// `url` must be the one `config` names; it decides the proxy rule.
pub(crate) fn run_curl(
    argv: [&'static str; 9],
    url: &str,
    config: &str,
) -> Result<(u16, String), String> {
    run_curl_until(argv, url, config, None, None)
}

/// `run_curl` that kills curl and answers `cancelled` once `cancel` is set, or `timed-out:` once
/// `deadline` passes.
pub(crate) fn run_curl_until(
    argv: [&'static str; 9],
    url: &str,
    config: &str,
    cancel: Option<&std::sync::atomic::AtomicBool>,
    deadline: Option<std::time::Instant>,
) -> Result<(u16, String), String> {
    let command = curl_command(argv, url);
    let ends = http_output::Ends { cancel, deadline };
    let captured = http_output::capture_until(command, config.as_bytes(), ends);
    let output = captured.map_err(|err| match err {
        http_output::CaptureError::Request(err) => coded("request-failed", err),
        http_output::CaptureError::Response(err) => coded("no-response", err),
        http_output::CaptureError::Cancelled => coded("cancelled", ""),
        http_output::CaptureError::TimedOut => format!("{TIMED_OUT_PREFIX} deadline"),
    })?;
    interpret_curl_output(
        output.status.code(),
        output.status.success(),
        &String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr).trim(),
    )
}

/// Checks the exit code first: curl prints `000` on connection failure, which would
/// read as a fabricated HTTP 0.
pub(super) fn interpret_curl_output(
    exit_code: Option<i32>,
    success: bool,
    stdout: &str,
    stderr: &str,
) -> Result<(u16, String), String> {
    if !success {
        return Err(curl_failure_message(exit_code, stderr));
    }
    let (body, status_text) = match stdout.rsplit_once('\n') {
        Some(parts) => parts,
        None => ("", stdout),
    };
    let status: u16 = status_text
        .trim()
        .parse()
        .map_err(|_| curl_failure_message(exit_code, stderr))?;
    Ok((status, body.to_string()))
}

#[cfg(test)]
mod tests;
