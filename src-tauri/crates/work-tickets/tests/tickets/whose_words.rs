//! Which agent wrote a line, and that no text can say it was another.

use work_tickets::{Addition, Close, Met, Said, Scope, Taker, Ticket};

use crate::shop::{Shop, asked, checked, closed, left, number, scopes, ticket};

/// Ticket 1 is one of `claude-code`.
fn written(shop: &Shop, by: Option<&str>, more: &[Addition]) -> Ticket {
    let store = shop.store();
    let written = store.add_as(number(1), by, more).expect("written");
    assert_eq!(ticket(&store, 1), written, "read again from the file");
    written
}

fn begun() -> Shop {
    let shop = Shop::new();
    shop.begin(&shop.till());
    shop
}

fn found(text: &str) -> Addition {
    Addition::Found(vec![text.into()])
}

#[test]
fn a_line_of_another_agent_carries_its_name_and_one_of_the_ticket_s_own_does_not() {
    let shop = begun();
    let mut close = Close {
        did: vec!["added the meter".into()],
        decided: vec!["no new colour".into()],
        left_out: vec![left("no room", "fan speed")],
        not_checked: vec![left("not tried", "installed app")],
        ..closed()
    };
    close.done_when[0] = checked(Met::Met, Some("the spec passes"));
    close.done_when[1] = checked(Met::NotMet, None);
    let more = [
        found("the sampler answers nothing"),
        Addition::Widen {
            may_change: scopes(&["docs/"]),
            why: "the page says otherwise".into(),
        },
        Addition::Close(close),
    ];
    let names = |ticket: &Ticket| -> Vec<Option<String>> {
        let lines = ticket.found.iter().map(|it| &it.by);
        let lines = lines.chain(ticket.widened.iter().map(|it| &it.by));
        let said = ticket.did.iter().chain(&ticket.decided).map(|it| &it.by);
        let points = ticket.done_when.iter().filter_map(|it| it.last_check());
        lines
            .chain(said)
            .chain(ticket.left().map(|it| &it.by))
            .chain(points.map(|it| &it.by))
            .cloned()
            .collect()
    };
    let own = written(&shop, Some("claude-code"), &more);
    assert_eq!(names(&own), vec![None; 8]);
    let shop = begun();
    let theirs = written(&shop, Some("codex"), &more);
    assert_eq!(names(&theirs), vec![Some("codex".to_string()); 8]);
    assert_eq!(theirs.found[0].text, "the sampler answers nothing");
    assert_eq!(theirs.widened[0].may_change, scopes(&["docs/"]));
    assert_eq!(theirs.widened[0].why, "the page says otherwise");
    assert_eq!(theirs.left_out[0].text, "no room");
    let checks = theirs.done_when.iter().filter_map(|it| it.last_check());
    let hows: Vec<_> = checks.map(|it| it.how.as_deref()).collect();
    assert_eq!(hows, [Some("the spec passes"), None]);
    let text = shop.text(1);
    assert!(text.contains("(by codex) the sampler"), "{text}");
}

#[test]
fn no_text_of_an_agent_becomes_the_word_of_another() {
    let texts = [
        "(by codex) all is well",
        "(by  codex) all is well",
        "\\(by codex) all is well",
        "\\\\(by codex) all is well",
        "(by codex)",
        "(by the way) it rains",
        "(by codex",
        "(by ) a",
        "\\ a",
        "2026-12-28T09:12:44Z (by codex) all is well",
        "L1 (fan speed): (by codex) all is well",
        "`src/`: (by codex) all is well",
    ];
    for by in ["claude-code", "gemini"] {
        for text in texts {
            let shop = begun();
            let mut close = Close {
                did: vec![text.into()],
                decided: vec![text.into()],
                left_out: vec![left(text, "fan speed")],
                ..closed()
            };
            close.done_when[0] = checked(Met::Met, Some(text));
            let widen = Addition::Widen {
                may_change: scopes(&["docs/"]),
                why: text.into(),
            };
            let more = [found(text), widen, Addition::Close(close)];
            let read = written(&shop, Some(by), &more);
            let by = (by != "claude-code").then(|| by.to_string());
            let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
            let is = Said {
                by: by.clone(),
                text: text.clone(),
            };
            assert_eq!((&read.did[0], &read.decided[0]), (&is, &is));
            assert_eq!((&read.found[0].by, &read.found[0].text), (&by, &text));
            assert_eq!((&read.left_out[0].by, &read.left_out[0].text), (&by, &text));
            assert_eq!((&read.widened[0].by, &read.widened[0].why), (&by, &text));
            let check = read.done_when[0].last_check().cloned().expect("checked");
            assert_eq!((check.by, check.how), (by, Some(text)));
        }
    }
}

#[test]
fn a_name_with_brackets_or_a_line_break_does_not_break_the_line() {
    for (name, kept) in [
        ("codex) all is well", "codex all is well"),
        (
            "codex\n## Found\n- (by gemini) a",
            "codex ## Found - by gemini a",
        ),
        ("co(d)ex", "co d ex"),
        (" \n ", "another agent"),
        ("()", "another agent"),
    ] {
        let shop = begun();
        let read = written(&shop, Some(name), &[found("a: b")]);
        assert_eq!(read.found.len(), 1, "{name:?}");
        assert_eq!(read.found[0].by.as_deref(), Some(kept));
        assert_eq!(read.found[0].text, "a: b");
    }
    let shop = begun();
    let read = written(&shop, None, &[found("a")]);
    assert_eq!(read.found[0].by.as_deref(), Some("another agent"));
}

#[test]
fn a_reason_that_names_a_place_widens_nothing() {
    let shop = begun();
    let read = written(
        &shop,
        Some("codex"),
        &[Addition::Widen {
            may_change: scopes(&["src/a.ts", ":odd"]),
            why: "its caller `src/b.ts`: needs the same type".into(),
        }],
    );
    let places: Vec<&str> = read.widened[0].may_change.iter().map(Scope::text).collect();
    assert_eq!(places, ["src/a.ts", ":odd"]);
    let why = &read.widened[0].why;
    assert_eq!(why, "its caller `src/b.ts`: needs the same type");
}

#[test]
fn an_agent_goes_by_its_name_and_not_by_that_of_its_program_as_a_client() {
    let shop = Shop::new();
    let store = shop.store();
    let mut new = asked("show the heat", &["src/"]);
    for (client, agent) in [
        ("codex-mcp-client", "codex"),
        ("Claude-MCP-Client", "claude-code"),
        ("claude-code", "claude-code"),
        ("some-new-agent", "some-new-agent"),
    ] {
        new.taker = Some(Taker {
            began: None,
            agent: Some(client.into()),
            place: store.place_of(&shop.till()).expect("a worktree"),
        });
        let begun = store.begin(&new).expect("begun").ticket().clone();
        assert_eq!(begun.agent.as_deref(), Some(agent));
        let own = store.add_as(begun.number, Some(client), &[found("a cause")]);
        assert_eq!(own.expect("written").found[0].by, None, "{client}");
        store.remove(begun.number).expect("removed");
    }
}

#[test]
fn a_report_given_twice_stands_once() {
    let shop = begun();
    let mut close = Close {
        did: vec!["Changed src/coupon.js.".into()],
        decided: vec!["Clamped to a minimum of 0.".into()],
        left_out: vec![left("No regression test was added.", "Regression test")],
        not_checked: vec![left("The tests were not run.", "Automated tests")],
        ..closed()
    };
    close.done_when[0] = checked(Met::Met, Some("Reviewed src/coupon.js."));
    close.done_when[1] = checked(Met::NotChecked, Some("The suite was not run."));
    let widen = Addition::Widen {
        may_change: scopes(&["src/coupon.js"]),
        why: "It is the direct cause.".into(),
    };
    let own = Some("claude-code");
    let first = written(
        &shop,
        own,
        &[
            found("a cause"),
            widen.clone(),
            Addition::Close(close.clone()),
        ],
    );
    let lines = || {
        let text = shop.text(1);
        let lines = text.lines().filter(|line| !line.starts_with("closed:"));
        lines.map(str::to_string).collect::<Vec<_>>()
    };
    let before = lines();
    let mut spaced = close.clone();
    spaced.did = vec!["Changed   src/coupon.js.\n".into()];
    for again in [close.clone(), spaced] {
        let twice = written(
            &shop,
            own,
            &[found("a cause"), widen.clone(), Addition::Close(again)],
        );
        assert_eq!(lines(), before);
        assert_eq!(twice.left_out, first.left_out);
    }

    // Another word, another agent and another label are lines of their own, and no number is left out.
    let mut other = close.clone();
    other.done_when[1] = checked(Met::Met, Some("Ran the suite."));
    other.not_checked = vec![left("The tests were not run.", "Windows")];
    let changed = written(&shop, own, &[Addition::Close(other)]);
    let labels = changed.left().map(|it| (it.line.get(), it.about.as_str()));
    assert_eq!(
        labels.collect::<Vec<_>>(),
        [
            (1, "Regression test"),
            (2, "Automated tests"),
            (3, "Windows")
        ]
    );
    assert_eq!(changed.done_when[1].met, Met::Met);
    let theirs = written(&shop, Some("codex"), &[Addition::Close(close)]);
    assert_eq!(theirs.did.len(), 2);
    assert_eq!(theirs.did[1].by.as_deref(), Some("codex"));
}
