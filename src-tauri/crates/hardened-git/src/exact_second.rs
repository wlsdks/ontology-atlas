/// `second` for `--since`, `--until` and the like. Without the offset Git guesses at a number of fewer
/// than nine digits: `@0` is the first of this month.
pub fn exact_second(second: i64) -> String {
    format!("@{} +0000", second.max(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_reads_each_second_as_it_is() {
        for (second, read) in [
            (-1_i64, 0_i64),
            (0, 0),
            (99_999_999, 99_999_999),
            (253_402_300_799, 253_402_300_799),
        ] {
            let out = std::process::Command::new("git")
                .args(["rev-parse", &format!("--since={}", exact_second(second))])
                .output()
                .unwrap();
            let said = String::from_utf8(out.stdout).unwrap();
            assert_eq!(said.trim(), format!("--max-age={read}"), "{second}");
        }
    }
}
