//! A read of a connected source, as Git prints it.

use std::path::Path;
use std::time::Duration;

/// A source on a volume that stops answering, or one holding millions of untracked files, would
/// otherwise hold a blocking worker for good; the bound is the hardened reader's own.
const SOURCE_GIT_DEADLINE: Duration = Duration::from_secs(120);
/// Past the continuity file count (16,000) a listing is refused anyway; this only keeps a runaway
/// listing from being held whole first.
const SOURCE_GIT_MAX_OUTPUT: usize = 64 * 1024 * 1024;

pub fn run_source_git(root: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    run_source_git_within(root, args, SOURCE_GIT_DEADLINE)
}

/// A connected project source is untrusted repo content; the hardened runner refuses an embedded
/// bare repo, disables fsmonitor and hooks, and neutralises the source's own filters before git
/// reads it. It starts from the process environment, as the receipt probe of the same folder does.
fn run_source_git_within(
    root: &Path,
    args: &[&str],
    deadline: Duration,
) -> Result<Vec<u8>, String> {
    let owned: Vec<String> = args
        .iter()
        .map(|argument| (*argument).to_string())
        .collect();
    let mut invocation = hardened_git::GitInvocation::new(root, &owned);
    invocation.max_output = SOURCE_GIT_MAX_OUTPUT;
    invocation.timeout = deadline;
    let output = hardened_git::run_git(invocation)
        .map_err(|err| format!("git source inspection failed: {err}"))?;
    if !output.success() {
        let detail = output
            .stderr_text()
            .lines()
            .find(|line| !line.trim().is_empty())
            .unwrap_or("unknown git error")
            .trim()
            .to_string();
        return Err(format!("git source inspection failed: {detail}"));
    }
    Ok(output.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::Scratch;

    #[test]
    fn a_source_git_run_past_its_deadline_is_stopped_and_said() {
        let scratch = Scratch::new("source-run");
        let error = run_source_git_within(&scratch.work, &["status"], Duration::ZERO)
            .expect_err("a zero deadline ends the run");
        assert_eq!(
            error,
            "git source inspection failed: git did not finish in time"
        );
    }
}
