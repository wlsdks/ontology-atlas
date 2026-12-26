use std::io::{self, BufRead, Write};

use hand_rules::names::{AppCopy, SERVER};
use hand_rules::wire::{Ask, AskOf, Hello, HelperLine, Told, ToldOf, VERSION, Why};
use quiet_hand::never;

/// Says hello and answers each line until there is none. A line that is no ask ends it.
pub(crate) fn answer_all(asks: impl BufRead, mut tells: impl Write) -> io::Result<()> {
    let hello = Hello {
        v: VERSION,
        hello: SERVER.to_owned(),
        build: env!("CARGO_PKG_VERSION").to_owned(),
    };
    tell(&mut tells, &HelperLine::Hello(hello))?;
    for line in asks.lines() {
        let Ask { id, what } = serde_json::from_str(&line?)?;
        let told = Told {
            id,
            what: answer(&what),
        };
        tell(&mut tells, &HelperLine::Told(told))?;
    }
    Ok(())
}

fn tell(tells: &mut impl Write, line: &HelperLine) -> io::Result<()> {
    let mut text = serde_json::to_vec(line)?;
    text.push(b'\n');
    tells.write_all(&text)?;
    tells.flush()
}

/// It reaches no app yet: what may be done at all is refused as failed.
fn answer(what: &AskOf) -> ToldOf {
    match what {
        AskOf::Stop {} => ToldOf::Stopped { sent: None },
        AskOf::Permission { app: None } => ToldOf::Refused { why: Why::Failed },
        AskOf::Permission { app: Some(app) } | AskOf::Look { app } | AskOf::Act { app, .. } => {
            ToldOf::Refused { why: refusal(app) }
        }
    }
}

/// Atlas has asked the same before; the helper does not take its word for it.
fn refusal(app: &AppCopy) -> Why {
    if never(app.id.as_str()) {
        Why::Never
    } else {
        Why::Failed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn told(asks: &str) -> Vec<String> {
        let mut told = Vec::new();
        answer_all(asks.as_bytes(), &mut told).expect("each line is an ask");
        let told = String::from_utf8(told).expect("text");
        told.lines().map(str::to_owned).collect()
    }

    #[test]
    fn each_ask_is_answered_by_its_number_after_a_hello() {
        let lines = told(concat!(
            r#"{"id":1,"ask":"look","app":{"id":"com.apple.Terminal","path":"/x"}}"#,
            "\n",
            r#"{"id":2,"ask":"look","app":{"id":"com.apple.notes","path":"/x"}}"#,
            "\n",
            r#"{"id":3,"ask":"stop"}"#,
            "\n",
        ));
        assert!(lines[0].starts_with(r#"{"v":1,"hello":"atlas-hand","build":""#));
        assert_eq!(
            lines[1..],
            [
                r#"{"id":1,"told":"refused","why":"never"}"#,
                r#"{"id":2,"told":"refused","why":"failed"}"#,
                r#"{"id":3,"told":"stopped","sent":null}"#,
            ]
        );
    }

    #[test]
    fn a_line_that_is_no_ask_ends_the_talk() {
        assert!(answer_all(&b"{}\n"[..], Vec::new()).is_err());
    }
}
