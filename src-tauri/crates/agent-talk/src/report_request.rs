//! What Atlas adds behind the first message of a task: the request for a report. The conversation tells it
//! apart from the person's own words by this text, in a session file as well, so both read it here.

const FIRST_WORDS: &str = "When the work is over, end your last message with these four headings";

/// As the box shows it before Start.
pub const REPORT_REQUEST: &str = "When the work is over, end your last message with these four \
headings, in English exactly as here: `Did:`, `Decided:`, `Left out:`, `Not checked:`. Under each write a \
short list in the language of this message: what you did, what you decided for me, what I asked for that \
you left out and why, and what you did not check. Write `- None` where there is nothing. Put the name of a \
file in backticks. Leave all four headings out of an answer to a greeting or a question, and wherever all \
four would say None.";

/// Between the person's words and the request.
pub const BEFORE_REQUEST: &str = "\n\n";

/// The request a message ends with. An older Atlas may have worded it otherwise after its first words.
#[must_use]
pub fn request_in(message: &str) -> Option<&str> {
    let (own, last) = message.trim_end().rsplit_once(BEFORE_REQUEST)?;
    (!own.trim().is_empty() && last.starts_with(FIRST_WORDS) && !last.contains('\n'))
        .then_some(last)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_is_what_atlas_put_behind_the_words() {
        let sent = format!("fix login\n\nand logout{BEFORE_REQUEST}{REPORT_REQUEST}");
        assert_eq!(request_in(&sent), Some(REPORT_REQUEST));
        let older = format!("fix login\n\n{FIRST_WORDS}: `Did:`.");
        assert_eq!(
            request_in(&older),
            Some(older.strip_prefix("fix login\n\n").unwrap())
        );
    }

    #[test]
    fn words_of_the_person_are_no_request() {
        for own in [
            "fix login".to_owned(),
            REPORT_REQUEST.to_owned(),
            format!("{BEFORE_REQUEST}{REPORT_REQUEST}"),
            format!("why does it say{BEFORE_REQUEST}{REPORT_REQUEST}{BEFORE_REQUEST}each time?"),
        ] {
            assert_eq!(request_in(&own), None);
        }
    }
}
