//! What a test program itself printed of how many tests passed and failed, by the lines of the common ones.

/// The sums stand at the end, and a whole log may be long.
const READ_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct TestCounts {
    pub(crate) passed: u64,
    pub(crate) failed: u64,
    /// A failure would stand in these same lines. Playwright and Mocha print theirs on a line of its own,
    /// which a filter behind the command may have dropped.
    pub(crate) tells_failures: bool,
}

/// `None` where no line is a sum of a test program. Several sums, as of each crate, are added up.
pub(crate) fn counted(printed: &str) -> Option<TestCounts> {
    let from = printed.len().saturating_sub(READ_BYTES);
    let end = printed.get(printed.ceil_char_boundary(from)..)?;
    let plain = without_colour(end);
    let node_told_failures = plain.lines().any(|line| is_of_node(line.trim(), "fail"));
    let sums = plain.lines().map(str::trim).filter_map(|line| {
        let mut sum = sum_of(line)?;
        sum.tells_failures |= node_told_failures && is_of_node(line, "pass");
        Some(sum)
    });
    sums.reduce(|all, one| TestCounts {
        passed: all.passed.saturating_add(one.passed),
        failed: all.failed.saturating_add(one.failed),
        tells_failures: all.tells_failures && one.tells_failures,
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

/// Whether what a type check or a lint printed names an error in the form of a common one.
pub(crate) fn names_an_error(printed: &str) -> bool {
    let plain = without_colour(printed);
    plain.lines().map(str::trim).any(|line| {
        line.contains(": error TS")
            || line.starts_with("error[E")
            || line.starts_with("error: could not compile")
            || problems_of(line).is_some_and(|errors| errors > 0)
    })
}

/// Whether a test program said that it found no test to run, which most end as a failure.
pub(crate) fn found_no_test(printed: &str) -> bool {
    let plain = without_colour(printed);
    let says = ["no tests ran", "No test files found", "No tests found"];
    says.iter().any(|words| plain.contains(words))
}

/// Whether a test program said that its run failed for more than a test, as for too little coverage.
pub(crate) fn names_a_failed_run(printed: &str) -> bool {
    let plain = without_colour(printed);
    plain.lines().map(str::trim).any(|line| {
        line.starts_with("FAIL ")
            || line.starts_with("ERROR")
            || line.contains("coverage threshold")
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
        return of_words(sums, "passed", "failed");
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
            None => (errors > 0).then_some(TestCounts {
                passed: 0,
                failed: errors,
                tells_failures: true,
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
        failed: 0,
        tells_failures: false,
    };
    let failed = |count| TestCounts {
        passed: 0,
        failed: count,
        tells_failures: true,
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
        let found = counted(printed).map(|sum| (sum.passed, sum.failed));
        assert_eq!(found, Some((passed, failed)), "{printed}");
    }

    #[test]
    fn a_sum_whose_failures_stand_on_another_line_does_not_tell_that_there_are_none() {
        let tells = |printed| counted(printed).map(|sum| sum.tells_failures);
        for printed in ["  20 passed (2.0s)", "  20 passing (1s)", "# pass 19"] {
            assert_eq!(tells(printed), Some(false), "{printed}");
        }
        for printed in [
            "# pass 19\n# fail 0",
            "Tests  20 passed (20)",
            "20 passed in 3.01s",
        ] {
            assert_eq!(tells(printed), Some(true), "{printed}");
        }
        assert_eq!(
            tells("Tests  20 passed (20)\n  4 passed (2.0s)"),
            Some(false)
        );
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
            assert_eq!(counted(printed), None, "{printed}");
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
        assert!(!names_a_failed_run(
            "tests/test_errors.py::test_ERROR PASSED\n20 passed in 3.01s"
        ));
    }

    #[test]
    fn an_error_of_a_type_check_or_a_lint_is_known() {
        for printed in [
            "src/cart.ts(3,1): error TS2322: Type",
            "error[E0308]: mismatched types",
            "✖ 3 problems (1 error, 2 warnings)",
        ] {
            assert!(names_an_error(printed), "{printed}");
        }
        for printed in [
            "",
            "✖ 2 problems (0 errors, 2 warnings)",
            "no error TS here",
        ] {
            assert!(!names_an_error(printed), "{printed}");
        }
    }
}
