//! Which Bash commands only wait or check status (`analysis/waits.rs`). Each test names the rule
//! it holds; the commands are made up and read only here.

use crate::harness_improve::analysis::waits::waits;

fn all_wait(commands: &[&str]) {
    for command in commands {
        assert!(waits(command), "waits: {command}");
    }
}

fn none_wait(commands: &[&str]) {
    for command in commands {
        assert!(!waits(command), "does not wait: {command}");
    }
}

#[test]
fn a_sleep_or_a_wait_waits() {
    all_wait(&["sleep 30", "sleep 5; wait", "cd /tmp && sleep 240"]);
}

#[test]
fn a_run_or_pull_request_status_check_waits_and_other_gh_calls_do_not() {
    all_wait(&[
        "gh run view 123 --json status,conclusion",
        "gh run list --branch feat/x --limit 1",
        "gh run watch 123 --exit-status",
        "gh pr checks 42 --watch",
        "gh pr view 42 --json mergeStateStatus",
        "gh pr status",
    ]);
    none_wait(&[
        "gh pr merge 42",
        "gh pr create --draft --title x",
        "gh event listen",
        "gh run rerun 123",
        "gh",
        "gh run view 123 --log-failed | tail -50",
        "gh pr view 42 --comments",
        "gh pr view 42 -c",
        "gh pr checks 42 -w",
    ]);
}

#[test]
fn work_before_or_after_a_wait_is_not_waiting() {
    none_wait(&[
        "sleep 60 && pnpm test",
        "pnpm build; sleep 5",
        "gh run watch 9 && gh pr merge 42",
        "sleep 5 | xargs rm",
    ]);
}

#[test]
fn shaping_waits_only_beside_a_wait_or_a_status_check() {
    all_wait(&[
        "sleep 30; tail -5 /tmp/build.log",
        "gh run view 1 --json status | jq -r .status",
        "sleep 20 && echo done",
    ]);
    none_wait(&[
        "echo hi",
        "tail -20 /tmp/build.log",
        "cat notes.md | wc -l",
        "",
    ]);
}

#[test]
fn a_redirect_into_a_file_is_a_write() {
    none_wait(&[
        "gh run view 1 --log > run.log",
        "gh pr view 42 >> notes.md",
        "gh run view 1 &> all.log",
        "sleep 1 | tee out.txt",
        "sleep 1 >& build.log",
        "sleep 5; sort -o out.txt in.txt",
        "gh run list --json name | uniq --output=names.txt",
    ]);
    all_wait(&[
        "gh run view 1 2>&1",
        "gh pr checks 42 2>/dev/null",
        "sleep 1 >/dev/null 2>&1",
        "gh run view 1 &>/dev/null",
        "gh run view 1 >&2",
        "sleep 1 | sort -u",
    ]);
}

#[test]
fn a_loop_condition_may_probe_and_its_body_must_wait() {
    all_wait(&[
        "until curl -sf http://localhost:5173; do sleep 1; done",
        "while pgrep -f vitest >/dev/null; do sleep 5; done",
        "while ! gh run view 7 --json status | grep -q completed; do sleep 10; done",
        "for i in $(seq 30); do gh pr checks 42 && break; sleep 20; done",
        "if curl -s localhost:3000; then echo up; fi; sleep 2",
    ]);
    none_wait(&[
        "curl -sf http://localhost:5173 && sleep 1",
        "while true; do pnpm test; sleep 5; done",
        "until [ -f done ]; do sleep 1; done; pnpm build",
        "until [ -f done ]; do curl -X POST localhost/deploy; sleep 1; done",
        "until curl -sf -X POST http://localhost:8080/deploy; do sleep 5; done",
        "while ! curl -sfo dist.tar.gz https://example.test/x; do sleep 2; done",
        "until curl -s --data-binary @f localhost; do sleep 1; done",
    ]);
}

#[test]
fn quotes_hold_operators_and_substitutions_split() {
    all_wait(&[
        r#"gh run view 1 --jq '.jobs[] | select(.conclusion != "success") | .name'"#,
        "gh run list --json databaseId --jq '.[] | select(.n > 3)'",
        "gh run view $(gh run list -L 1 --json databaseId -q '.[0].databaseId')",
        "# wait for CI\nsleep 30",
        r#"gh run view 1 --jq "\"; rm -rf x""#,
        "{ sleep 5; gh pr checks 42; }",
        "sleep 30; echo \"run $(gh run list -L 1 --json status -q '.[0].status')\"",
    ]);
    none_wait(&[
        "sleep $(rm -rf build)",
        "sleep `make`",
        "echo '; sleep 1'",
        "sleep 60; echo \"$(pnpm test 2>&1 | tail -5)\"",
        "gh pr checks 42; echo \"`git push`\"",
        "sleep 1; echo \"$(echo \"$(echo \"$(echo \"$(echo \"$(sleep 1)\")\")\")\")\"",
    ]);
}

#[test]
fn prefixes_and_shell_scripts_are_read_through() {
    all_wait(&[
        "GH_PAGER= gh pr checks 42",
        "env GH_PAGER=cat gh run view 3",
        "timeout 600 gh run watch 5",
        "timeout -s KILL 60 sleep 30",
        "/bin/sleep 3",
        "timeout 900 bash -c 'until gh run view 1 --json status | grep -q completed; do sleep 10; done'",
    ]);
    none_wait(&[
        "bash -c 'pnpm test'",
        "sh -c 'sleep 1; make'",
        "bash scripts/wait.sh",
        "timeout 60 pnpm test",
        "bash -c \"bash -c 'bash -c sleep'\"",
    ]);
}
