//! What a test program itself printed of how many tests passed and failed, by the lines of the common ones.

/// The sums stand at the end, and a whole log may be long.
const READ_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct TestCounts {
    pub(crate) passed: u64,
    pub(crate) failed: u64,
    /// A failure would stand in these same lines. Playwright and Mocha print theirs on a line of its own, and
    /// Vitest and Jest that a file did not load, which a filter behind the command may have dropped.
    pub(crate) tells_failures: bool,
    /// One of the sums is of no test at all, as where a filter skipped each.
    pub(crate) has_an_empty_sum: bool,
}

/// Whose sums are read where a command runs the tests of both.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SumsOf {
    Every,
    Cargo,
    Others,
}

impl SumsOf {
    fn takes(self, line: &str) -> bool {
        let is_of_cargo = || line.starts_with("test result:") || line.starts_with("error: ");
        match self {
            Self::Every => true,
            Self::Cargo => is_of_cargo(),
            Self::Others => !is_of_cargo(),
        }
    }
}

/// `None` where no line is a sum of a test program. Several sums, as of each crate, are added up.
pub(crate) fn counted(printed: &str, of: SumsOf) -> Option<TestCounts> {
    let from = printed.len().saturating_sub(READ_BYTES);
    let end = printed.get(printed.ceil_char_boundary(from)..)?;
    let plain = without_colour(end);
    let lines = || plain.lines().map(str::trim).filter(|line| of.takes(line));
    let node_told_failures = lines().any(|line| is_of_node(line, "fail"));
    let told_of_files = lines().any(|line| of_files(line).is_some());
    let sums = lines().filter_map(|line| {
        let mut sum = sum_of(line)?;
        sum.tells_failures |= node_told_failures && is_of_node(line, "pass");
        sum.tells_failures &= told_of_files || !line.starts_with("Tests");
        sum.has_an_empty_sum = sum.passed == 0 && sum.failed == 0 && !is_of_node(line, "fail");
        Some(sum)
    });
    sums.reduce(|all, one| TestCounts {
        passed: all.passed.saturating_add(one.passed),
        failed: all.failed.saturating_add(one.failed),
        tells_failures: all.tells_failures && one.tells_failures,
        has_an_empty_sum: all.has_an_empty_sum || one.has_an_empty_sum,
    })
}

/// `# pass 20` or `ℹ fail 0`
fn is_of_node(line: &str, word: &str) -> bool {
    let words = line.strip_prefix(['#', 'ℹ']).map(str::split_whitespace);
    words.is_some_and(|mut words| {
        words.next() == Some(word)
            && words
                .next()
                .is_some_and(|count| count.parse::<u64>().is_ok())
    })
}

/// The sums of files: Vitest's `Test Files  1 failed | 3 passed (4)` and Jest's `Test Suites: 1 failed, 2 total`.
fn of_files(line: &str) -> Option<&str> {
    let sums = ["Test Files ", "Test Suites:"];
    sums.iter().find_map(|name| line.strip_prefix(name))
}

/// Whether the sum of a test program tells of a failure that its sum of tests does not: of a file that did not
/// load, an error outside a test, or a crate that did not build.
pub(crate) fn sums_up_a_failure(printed: &str, of: SumsOf) -> bool {
    let some = |sums: &str, word| number_before(sums, word).is_some_and(|count| count > 0);
    let plain = without_colour(printed);
    let mut lines = plain.lines().map(str::trim).filter(|line| of.takes(line));
    lines.any(|line| {
        of_files(line).is_some_and(|sums| some(sums, "failed"))
            || line
                .strip_prefix("Errors ")
                .is_some_and(|sums| some(sums, "error"))
            || (line.contains(" example") && some(line, "error"))
            || (is_of_node(line, "cancelled") && !line.ends_with(" 0"))
            || line.starts_with("error: could not compile")
            || line.starts_with("error: test failed")
    })
}

/// Whether what a type check printed names an error in the form of a common one.
pub(crate) fn names_an_error_of_types(printed: &str) -> bool {
    let plain = without_colour(printed);
    plain.lines().map(str::trim).any(|line| {
        line.contains(": error TS")
            || line.contains(" - error TS")
            || line.starts_with("error TS")
            || line.starts_with("error[E")
            || line.starts_with("error: could not compile")
            || (line.starts_with("Found ") && line.contains(" error") && line.contains(" in "))
    })
}

/// The same of a lint.
pub(crate) fn names_an_error_of_lint(printed: &str) -> bool {
    let plain = without_colour(printed);
    plain.lines().map(str::trim).any(|line| {
        line.starts_with("error: could not compile")
            || problems_of(line).is_some_and(|errors| errors > 0)
    })
}

/// Whether the command could not begin, so that nothing was checked. A long output is the one of a program
/// that ran.
pub(crate) fn could_not_begin(printed: &str) -> bool {
    const SHORT: usize = 2_000;
    let says = [
        "command not found",
        "Missing script",
        "ERR_PNPM_NO_SCRIPT",
        "could not determine executable to run",
        "No module named pytest",
        "cd: no such file or directory",
        // As zsh says it.
        ": no such file or directory: ",
        ": No such file or directory",
    ];
    printed.len() < SHORT && says.iter().any(|words| printed.contains(words))
}

/// Whether all that passed for Node.js were files: it counts each file of which a filter left no test as one that
/// passed.
pub(crate) fn only_files_passed(printed: &str) -> bool {
    const ENDS: [&str; 8] = [".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx"];
    let plain = without_colour(printed);
    let passed: Vec<&str> = plain
        .lines()
        .map(str::trim)
        .filter_map(passed_of_node)
        .collect();
    !passed.is_empty()
        && passed
            .iter()
            .all(|name| ENDS.iter().any(|end| name.ends_with(end)))
}

/// What passed by `✔ adds two (1.2ms)`, or in TAP by `ok 3 - adds two`.
fn passed_of_node(line: &str) -> Option<&str> {
    if let Some(name) = line.strip_prefix("✔ ") {
        return Some(name.rsplit_once(" (").map_or(name, |(name, _)| name));
    }
    let (number, name) = line.strip_prefix("ok ")?.split_once(" - ")?;
    number.parse::<u64>().ok().map(|_| name)
}

/// Whether a test program said that it found no test to run, which some end as a failure.
pub(crate) fn found_no_test(printed: &str) -> bool {
    let plain = without_colour(printed);
    let says = [
        "no tests ran",
        "NO TESTS RAN",
        "No test files found",
        "No tests found",
        "No projects matched the filters",
        "None of the selected packages has a",
    ];
    says.iter().any(|words| plain.contains(words))
        || (plain.contains("[no test files]") && !plain.lines().any(|line| line.starts_with("ok")))
}

/// Whether a test program, or what started it, said that its run failed for more than a test, as for too little
/// coverage or by a script behind the tests.
pub(crate) fn names_a_failed_run(printed: &str) -> bool {
    let plain = without_colour(printed);
    plain.lines().map(str::trim).any(|line| {
        line.starts_with("FAIL ")
            || line.starts_with("ERROR")
            || line.contains("coverage threshold")
            || line.contains("ELIFECYCLE")
            || line.starts_with("npm error")
            || line.starts_with("npm ERR!")
            || line.starts_with("error Command failed with exit code")
            || (line.starts_with("error: script ") && line.contains(" exited with code "))
    })
}

/// `✖ 3 problems (1 error, 2 warnings)`
fn problems_of(line: &str) -> Option<u64> {
    let (_, sums) = line.strip_prefix('✖')?.split_once("problem")?;
    number_before(sums, "error")
}

fn sum_of(line: &str) -> Option<TestCounts> {
    // Cargo: `test result: FAILED. 12 passed; 1 failed; 0 ignored`
    if let Some(sums) = line.strip_prefix("test result:") {
        return of_words(sums, "passed", "failed");
    }
    // Vitest: `Tests  1 failed | 20 passed (21)`. Jest: `Tests:       1 failed, 20 passed, 21 total`.
    if let Some(sums) = line.strip_prefix("Tests")
        && sums.starts_with([':', ' '])
    {
        return of_words(sums, "passed", "failed").or_else(|| of_none(sums));
    }
    // Pytest: `=== 1 failed, 20 passed, 1 error in 0.12s ===`, and with `-q` without its frame.
    let unframed = line.trim_matches(['=', ' ']);
    if unframed.starts_with(|first: char| first.is_ascii_digit())
        && let Some((sums, _)) = unframed.split_once(" in ")
        && unframed.ends_with(['s', ')'])
    {
        let found = of_words(sums, "passed", "failed");
        let errors = number_before(sums, "error").unwrap_or_default();
        return match found {
            Some(found) => Some(TestCounts {
                failed: found.failed.saturating_add(errors),
                ..found
            }),
            None if errors == 0 => of_none(sums),
            None => Some(TestCounts {
                failed: errors,
                tells_failures: true,
                ..TestCounts::default()
            }),
        };
    }
    // RSpec: `12 examples, 0 failures`
    if line.contains(" example") && line.contains(" failure") {
        let all = number_before(line, "example")?;
        let failed = number_before(line, "failure")?;
        return Some(TestCounts {
            passed: all.saturating_sub(failed),
            failed,
            tells_failures: true,
            ..TestCounts::default()
        });
    }
    sum_alone(line)
}

/// A line that holds one sum and nothing else: Playwright's `20 passed (2.0s)` and `1 failed`, Mocha's
/// `20 passing (1s)` and `1 failing`, and Node's `# pass 20` or `ℹ fail 0`.
fn sum_alone(line: &str) -> Option<TestCounts> {
    let words: Vec<&str> = line.split_whitespace().collect();
    let passed = |count| TestCounts {
        passed: count,
        ..TestCounts::default()
    };
    let failed = |count| TestCounts {
        failed: count,
        tells_failures: true,
        ..TestCounts::default()
    };
    if let [count, "passed" | "passing", time] = words.as_slice()
        && time.starts_with('(')
    {
        return count.parse().ok().map(passed);
    }
    match words.as_slice() {
        ["#" | "ℹ", "pass", count] => count.parse().ok().map(passed),
        ["#" | "ℹ", "fail", count] | [count, "failed" | "failing"] => {
            count.parse().ok().map(failed)
        }
        _ => None,
    }
}

fn of_words(sums: &str, passed: &str, failed: &str) -> Option<TestCounts> {
    let (passed, failed) = (number_before(sums, passed), number_before(sums, failed));
    (passed.is_some() || failed.is_some()).then(|| TestCounts {
        passed: passed.unwrap_or_default(),
        failed: failed.unwrap_or_default(),
        tells_failures: true,
        ..TestCounts::default()
    })
}

/// A sum that names only tests that did not run: Vitest's `2 skipped (2)` and Pytest's `3 deselected`.
fn of_none(sums: &str) -> Option<TestCounts> {
    let left_out = ["skipped", "todo", "pending", "deselected"];
    let is_empty = sums.trim_start().starts_with("no tests")
        || left_out
            .iter()
            .any(|word| number_before(sums, word).is_some());
    is_empty.then(|| TestCounts {
        tells_failures: true,
        ..TestCounts::default()
    })
}

/// The number right before the first word that begins with `word`.
fn number_before(sums: &str, word: &str) -> Option<u64> {
    let (before, _) = sums.split_once(word)?;
    let before = before.strip_suffix(' ')?;
    let digits = before.rfind(|letter: char| !letter.is_ascii_digit());
    let from = digits.map_or(0, |at| before.ceil_char_boundary(at + 1));
    before.get(from..)?.parse().ok()
}

/// Without the escape sequences that colour a line.
fn without_colour(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut letters = text.chars();
    while let Some(letter) = letters.next() {
        if letter != '\u{1b}' {
            plain.push(letter);
            continue;
        }
        if letters.next() == Some('[') {
            letters.find(|end| ('@'..='~').contains(end));
        }
    }
    plain
}

#[cfg(test)]
mod tests {
    use super::*;

    #[track_caller]
    fn counts(printed: &str, passed: u64, failed: u64) {
        let found = counted(printed, SumsOf::Every).map(|sum| (sum.passed, sum.failed));
        assert_eq!(found, Some((passed, failed)), "{printed}");
    }

    #[test]
    fn a_sum_whose_failures_stand_on_another_line_does_not_tell_that_there_are_none() {
        let tells = |printed| counted(printed, SumsOf::Every).map(|sum| sum.tells_failures);
        for printed in [
            "  20 passed (2.0s)",
            "  20 passing (1s)",
            "# pass 19",
            "Tests  20 passed (20)",
            "Tests:       20 passed, 20 total",
        ] {
            assert_eq!(tells(printed), Some(false), "{printed}");
        }
        for printed in [
            "# pass 19\n# fail 0",
            "Test Files  2 passed (2)\nTests  20 passed (20)",
            "20 passed in 3.01s",
        ] {
            assert_eq!(tells(printed), Some(true), "{printed}");
        }
        assert_eq!(tells("20 passed in 3.01s\n  4 passed (2.0s)"), Some(false));
    }

    #[test]
    fn the_sums_of_the_common_test_programs_are_read() {
        counts(
            "\u{1b}[2m Test Files \u{1b}[22m 1 failed | 3 passed (4)\n\u{1b}[2m      Tests \u{1b}[22m \u{1b}[1m\u{1b}[31m1 failed\u{1b}[39m\u{1b}[22m | 20 passed (21)",
            20,
            1,
        );
        counts(
            "Test Suites: 2 passed, 2 total\nTests:       20 passed, 20 total",
            20,
            0,
        );
        counts(
            "test result: ok. 12 passed; 0 failed; 0 ignored\n\ntest result: FAILED. 3 passed; 2 failed; 1 ignored",
            15,
            2,
        );
        counts("===== 1 failed, 20 passed, 1 error in 0.12s =====", 20, 2);
        counts("20 passed in 3.01s", 20, 0);
        counts(
            "  1 failed\n    cart.spec.ts:3:1 › adds\n  20 passed (2.0s)",
            20,
            1,
        );
        counts("  20 passing (1s)\n  2 failing", 20, 2);
        counts("# tests 20\n# pass 19\n# fail 1", 19, 1);
        counts("12 examples, 2 failures", 10, 2);
        counts(
            "test result: ok. 0 passed; 0 failed; 0 ignored; 120 filtered out",
            0,
            0,
        );
    }

    #[test]
    fn a_sum_of_tests_that_were_all_left_out_is_one_of_none() {
        for printed in [
            " Test Files  1 skipped (1)\n      Tests  2 skipped (2)",
            "Tests:       2 skipped, 2 total",
            "===== 3 deselected in 0.02s =====",
            "      Tests  no tests",
        ] {
            counts(printed, 0, 0);
        }
        let has_an_empty_sum =
            |printed| counted(printed, SumsOf::Every).is_some_and(|sum| sum.has_an_empty_sum);
        assert!(has_an_empty_sum("Tests  2 skipped (2)\n  4 passed (2.0s)"));
        assert!(!has_an_empty_sum("# pass 19\n# fail 0"));
    }

    #[test]
    fn a_file_that_passed_without_a_test_is_told_from_a_test() {
        for printed in [
            "✔ test/cart.test.js (48.5ms)\nℹ pass 1\nℹ fail 0",
            "# Subtest: /shop/test/cart.test.mjs\nok 1 - /shop/test/cart.test.mjs\n# pass 1",
        ] {
            assert!(only_files_passed(printed), "{printed}");
        }
        for printed in [
            "",
            "✔ test/cart.test.js (48.5ms)\n✔ adds two (1.2ms)",
            "ok 1 - adds two\n# pass 1",
            "ok\tshop/cart\t0.01s",
        ] {
            assert!(!only_files_passed(printed), "{printed}");
        }
    }

    #[test]
    fn a_line_that_only_speaks_of_tests_is_no_sum() {
        for printed in [
            "",
            "all tests passed",
            "Tests are important",
            "2 passed away in 1999",
            "the 3 failed logins of the user",
            "retry 1 failed, 2 passed so far",
            "Tests: see 20 files",
        ] {
            assert_eq!(counted(printed, SumsOf::Every), None, "{printed}");
        }
    }

    #[test]
    fn a_run_that_failed_for_more_than_a_test_is_known() {
        for printed in [
            "FAIL Required test coverage of 100.0% not reached. Total coverage: 41%",
            "ERROR: Coverage for lines (41%) does not meet global threshold (80%)",
            "Jest: \"global\" coverage threshold for lines (80%) not met: 41%",
            "ERROR tests/test_cart.py",
        ] {
            assert!(names_a_failed_run(printed), "{printed}");
        }
        for printed in [
            "\u{1b}[41m ELIFECYCLE \u{1b}[0m  Test failed. See above for more details.",
            "npm error code 1",
            "error Command failed with exit code 1.",
            "error: script \"test\" exited with code 1",
        ] {
            assert!(names_a_failed_run(printed), "{printed}");
        }
        assert!(!names_a_failed_run(
            "tests/test_errors.py::test_ERROR PASSED\n20 passed in 3.01s"
        ));
    }

    #[test]
    fn a_failure_beside_the_sum_of_tests_is_known() {
        for printed in [
            "Test Files  1 failed | 1 passed (2)\n     Tests  2 passed (2)",
            "Test Suites: 1 failed, 2 passed, 3 total\nTests:       20 passed, 20 total",
            " Test Files  2 passed (2)\n      Tests  9 passed (9)\n     Errors  1 error",
            "test result: ok. 3 passed; 0 failed\nerror: could not compile `b` (lib test)",
            "12 examples, 0 failures, 1 error occurred outside of examples",
            "# pass 3\n# fail 0\n# cancelled 1",
        ] {
            assert!(sums_up_a_failure(printed, SumsOf::Every), "{printed}");
        }
        for printed in [
            "Test Files  2 passed (2)\n     Tests  20 passed (20)",
            "# pass 3\n# fail 0\n# cancelled 0",
            "Errors are shown in red",
            "12 examples, 0 failures",
        ] {
            assert!(!sums_up_a_failure(printed, SumsOf::Every), "{printed}");
        }
    }

    #[test]
    fn of_two_test_programs_each_sum_is_its_own() {
        let printed = "Test Files  1 passed (1)\nTests  20 passed (20)\ntest result: FAILED. 3 passed; 1 failed";
        let of = |of| counted(printed, of).map(|sum| (sum.passed, sum.failed));
        assert_eq!(of(SumsOf::Others), Some((20, 0)));
        assert_eq!(of(SumsOf::Cargo), Some((3, 1)));
    }

    #[test]
    fn a_command_that_could_not_begin_is_known() {
        for printed in [
            "Exit code 127\n(eval):1: command not found: pytest",
            "npm error Missing script: \"test\"",
            "(eval):cd:1: no such file or directory: web",
            "bash: line 1: cd: web: No such file or directory",
        ] {
            assert!(could_not_begin(printed), "{printed}");
        }
        assert!(!could_not_begin("AssertionError: 3 != 4"));
        assert!(!could_not_begin(&format!(
            "command not found{}",
            ".".repeat(3_000)
        )));
    }

    #[test]
    fn an_error_of_a_type_check_or_a_lint_is_known() {
        for printed in [
            "src/cart.ts(3,1): error TS2322: Type",
            "src/cart.ts:3:1 - error TS2322: Type",
            "error[E0308]: mismatched types",
            "Found 3 errors in 1 file (checked 4 source files)",
        ] {
            assert!(names_an_error_of_types(printed), "{printed}");
            assert!(!names_an_error_of_lint(printed), "{printed}");
        }
        assert!(names_an_error_of_lint("✖ 3 problems (1 error, 2 warnings)"));
        for printed in [
            "",
            "✖ 2 problems (0 errors, 2 warnings)",
            "no error TS here",
        ] {
            assert!(!names_an_error_of_types(printed), "{printed}");
            assert!(!names_an_error_of_lint(printed), "{printed}");
        }
    }
}
