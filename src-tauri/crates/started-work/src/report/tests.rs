use proptest::strategy::Strategy as _;

use super::*;

const TOKEN: &str = "ghp_0123456789abcdefghijABCDEFGHIJ012345";

fn told(message: &str) -> AgentTold {
    KeptWords::of(message).map_or(AgentTold::Nothing, |kept| kept.told())
}

#[track_caller]
fn report(message: &str) -> Report {
    match told(message) {
        AgentTold::Report { report } => report,
        other => panic!("{other:?}"),
    }
}

#[track_caller]
fn is_words(message: &str) {
    let AgentTold::Words { text, .. } = told(message) else {
        panic!("a report was made of {message:?}");
    };
    assert_eq!(text, message.trim());
}

fn texts(section: &Section) -> Vec<&str> {
    match section {
        Section::Told { lines } => lines.iter().map(|line| line.text.as_str()).collect(),
        Section::SaidNone => vec!["(none)"],
        Section::NotSaid => vec!["(not said)"],
    }
}

fn lines_of(message: &str) -> [Vec<String>; 4] {
    let report = report(message);
    [
        &report.did,
        &report.decided,
        &report.left_out,
        &report.not_checked,
    ]
    .map(|section| texts(section).into_iter().map(str::to_owned).collect())
}

#[test]
fn the_request_asks_for_the_headings_that_are_read() {
    for heading in Heading::ALL {
        assert!(REPORT_REQUEST.contains(&format!("`{}:`", heading.word())));
    }
    assert!(!REPORT_REQUEST.contains('\n'));
}

#[test]
fn each_language_is_read_by_the_same_four_headings() {
    for (did, left_out, none) in [
        (
            "Both links open",
            "The footer, for a second pull request",
            "None",
        ),
        (
            "링크 두 개를 고쳤습니다",
            "푸터는 다음 PR로 미뤘습니다",
            "없음",
        ),
        ("リンクを直しました", "フッターは次のPRへ", "なし"),
        ("修好了两个链接", "页脚留到下一个 PR", "无"),
    ] {
        let message = format!(
            "All done!\n\nDid:\n- {did}\n\nDecided:\n- {none}\n\nLeft out:\n- {left_out}\n\nNot checked:\n- {none}.\n"
        );
        let [is_did, decided, is_left_out, not_checked] = lines_of(&message);
        assert_eq!(is_did, [did]);
        assert_eq!(decided, ["(none)"]);
        assert_eq!(is_left_out, [left_out]);
        assert_eq!(not_checked, ["(none)"]);
    }
}

#[test]
fn a_heading_is_read_however_it_is_set_and_with_words_behind_its_colon() {
    for [did, left_out] in [
        ["Did:\n- one", "Left out:\n- two"],
        ["## Did\n\n* one", "## Left out\n\n* two"],
        ["**Did:**\n1. one", "**Left out:**\n1) two"],
        ["**Did**:\none", "__left out__：\ntwo"],
        ["DID: one", "LEFT OUT: two"],
    ] {
        let message = format!("{did}\n\n{left_out}");
        let expected = ["one", "(not said)", "two", "(not said)"];
        assert_eq!(lines_of(&message).concat(), expected, "{message}");
    }
}

#[test]
fn what_does_not_follow_the_form_is_kept_as_it_was_said() {
    for message in [
        "Both links are fixed. I left out the footer.",
        // One heading alone is a word anybody uses.
        "Did:\n- fix the link",
        "I did: this. I decided: that. Not checked: the rest.",
        "Didn't:\n- one\nLeft outside:\n- two",
        "- Did: one\n- Left out: two",
        "했습니다:\n- 링크\n남긴 것:\n- 푸터",
        "The form is\n```\nDid:\n- x\nLeft out:\n- y\n```\nand I did not use it.",
    ] {
        is_words(message);
    }
    assert_eq!(told(" \n"), AgentTold::Nothing);
}

#[test]
fn the_last_report_counts_and_not_one_that_was_told_before_it() {
    let message =
        "Did:\n- old\nLeft out:\n- old\n\nThen I went on.\n\nLeft out:\n- new\nDid:\n- new";
    let [did, _, left_out, _] = lines_of(message);
    assert_eq!([did, left_out].concat(), ["new", "new"]);
}

#[test]
fn an_entry_goes_on_over_lines_and_a_farewell_is_none() {
    let message = "Did:\n- one\n  and more\n\n  and a paragraph of it\n- two\n\nA paragraph of it.\n\n\
                   Not checked:\n- Safari\n\n---\nTell me if you want more.";
    let [did, _, _, not_checked] = lines_of(message);
    assert_eq!(
        did,
        [
            "one and more and a paragraph of it",
            "two",
            "A paragraph of it."
        ]
    );
    assert_eq!(not_checked, ["Safari"]);
    assert_eq!(report(message).whole, Whole::No);
    let message = "Did:\n- one\n## Next steps\n- not a thing done\nLeft out:\n- two";
    assert_eq!(texts(&report(message).did), ["one"]);
    assert_eq!(report(message).whole, Whole::No);
}

#[test]
fn nothing_said_is_no_word_that_there_is_nothing() {
    let read =
        report("Did:\n- one\nDecided:\nLeft out:\n- None of the footer links\nNot checked: none");
    assert_eq!(read.decided, Section::NotSaid);
    assert_eq!(texts(&read.left_out), ["None of the footer links"]);
    assert_eq!(read.not_checked, Section::SaidNone);
}

#[test]
fn a_line_names_its_files_and_concepts_and_nothing_that_only_looks_like_one() {
    let read = report(
        "Did:\n- `src/a.ts:12`, `./package.json#L3` and `src/a.ts` for [[capabilities/refund|Refund]]\n\
         Left out:\n- `pnpm test src/a.ts`, `e.message`, `/etc/hosts`, `../out.ts`, `run()`, \
         `https://a.test/b.ts`, `--fix`, ` ` and `open",
    );
    let Section::Told { lines } = read.did else {
        panic!("nothing told");
    };
    let file = |path: &str| Named::File { path: path.into() };
    let concept = Named::Concept {
        concept: "capabilities/refund".into(),
    };
    assert_eq!(
        lines[0].names,
        [file("src/a.ts"), file("package.json"), concept]
    );
    let Section::Told { lines } = read.left_out else {
        panic!("nothing told");
    };
    assert_eq!(lines[0].names, []);
}

/// The page offers to open each of these.
#[test]
fn a_hidden_file_a_command_and_what_is_no_slug_are_offered_as_nothing() {
    let read = report(
        "Did:\n- `.env`, `.git/config`, `src/.env.ts`, `$HOME/.ssh/id_rsa`, `src/$(id)/x.ts`, \
         `.//etc/passwd`, `src//a.ts`, `src/./a.ts`, `src/`, [[../../etc/passwd]], [[javascript:alert(1)]], \
         [[/etc/passwd]], [[a//b]], [[a b]], [[.env]]\nLeft out:\n- `src/app/[id]/page.tsx`, [[domains/환불-정책]]",
    );
    let Section::Told { lines } = read.did else {
        panic!("nothing told");
    };
    assert_eq!(lines[0].names, []);
    let Section::Told { lines } = read.left_out else {
        panic!("nothing told");
    };
    let path = "src/app/[id]/page.tsx".into();
    let concept = "domains/환불-정책".into();
    assert_eq!(
        lines[0].names,
        [Named::File { path }, Named::Concept { concept }]
    );
}

#[test]
fn an_example_that_is_set_in_by_four_spaces_is_no_report() {
    is_words("The form is\n\n    Did:\n    - x\n    Left out:\n    - y\n\nand I did not use it.");
    is_words("The form is\n\n\tDid:\n\t- x\n\tLeft out:\n\t- y");
}

#[test]
fn a_secret_is_masked_and_costs_its_own_line_alone() {
    let key = "-----BEGIN PRIVATE KEY-----\nMIIabc\ndefgh\n-----END PRIVATE KEY-----";
    let planted = [TOKEN, "hunter2x", "MIIabc", "defgh"];
    let message = format!(
        "Did:\n- set {TOKEN} there\n- password: hunter2x\n- then\n{key}\nLeft out:\n- the footer"
    );
    for message in [&message, &message.replace("Left out:", "Left:")] {
        let kept = KeptWords::of(message).unwrap();
        for secret in planted {
            assert!(!kept.text.contains(secret), "{}", kept.text);
        }
        assert!(kept.text.contains("the footer"), "{}", kept.text);
    }
}

#[test]
fn two_thousand_characters_are_kept_and_what_was_left_out_before_what_was_done() {
    let long = |of: &str| format!("- {of} {}\n", "가".repeat(280)).repeat(6);
    let message = format!(
        "Did:\n{}Decided:\n{}Left out:\n{}Not checked:\n- Safari",
        long("did"),
        long("decided"),
        "- the footer\n".repeat(3)
    );
    let kept = KeptWords::of(&message).unwrap();
    assert!(kept.text.chars().count() <= MOST_KEPT);
    let AgentTold::Report { report } = kept.told() else {
        panic!("no report");
    };
    assert_eq!(texts(&report.left_out), ["the footer"; 3]);
    assert_eq!(texts(&report.not_checked), ["Safari"]);
    assert_eq!(texts(&report.decided).len(), 5);
    assert_eq!(
        texts(&report.did).len(),
        1,
        "what was said is never said to be missing"
    );
    assert_eq!(report.whole, Whole::No);

    let kept = KeptWords::of(&"나 ".repeat(9_000)).unwrap();
    assert!(kept.text.chars().count() <= MOST_KEPT && kept.text.ends_with(CUT));
    assert_eq!((kept.form, kept.whole), (Form::Words, Whole::No));
    let one = KeptWords::of(&format!("Did: {}\nLeft out: b", "x".repeat(400))).unwrap();
    assert_eq!(one.whole, Whole::No);
}

#[test]
fn what_is_kept_reads_as_what_was_said() {
    let message = "Did:\n1. one `a/b`\n2. two\n\nLeft out:\n- none\nDecided: three";
    let kept = KeptWords::of(message).unwrap();
    assert_eq!(
        kept.text,
        "Did:\n1. one `a/b`\n2. two\nLeft out:\n- none\nDecided:\n- three\n"
    );
    let again = KeptWords::of(&kept.text).unwrap();
    assert_eq!(again, kept);
}

#[test]
fn an_answer_with_four_times_nothing_behind_it_is_that_answer() {
    let nothing = "Did:\n- None\n\nDecided:\n- None\n\nLeft out:\n- None\n\nNot checked:\n- None";
    let AgentTold::Words { text, whole } = told(&format!("Hello! What is next?\n\n{nothing}"))
    else {
        panic!("a report was made of nothing");
    };
    assert_eq!((text.as_str(), whole), ("Hello! What is next?", Whole::Yes));
    assert_eq!(told(nothing), AgentTold::Nothing);
    let one = nothing.replacen("None", "Read the links", 1);
    assert_eq!(texts(&report(&one).did), ["Read the links"]);
}

proptest::proptest! {
    #[test]
    fn any_message_is_read_without_a_fault_and_fits(
        parts in proptest::collection::vec(
            proptest::prop_oneof![
                "(Did|Decided|Left out|Not checked|did):?".prop_map(String::from),
                "[-*#`\\[\\]:.0-9 가-힣a-z/]{0,40}",
                "\\PC{0,20}",
            ],
            0..40,
        ),
    ) {
        let kept = KeptWords::of(&parts.join("\n"));
        if let Some(kept) = kept {
            proptest::prop_assert!(kept.text.chars().count() <= MOST_KEPT);
            let is_report = matches!(kept.told(), AgentTold::Report { .. });
            proptest::prop_assert_eq!(is_report, kept.form == Form::Report);
        }
    }
}

/// What [`with_report`] leaves beside the report, and the text of its entries in the order of the headings.
fn apart(answer: &str) -> Option<(String, [Vec<String>; 4])> {
    let told = with_report(answer)?;
    let Report {
        did,
        decided,
        left_out,
        not_checked,
        ..
    } = &told.report;
    let texts = [did, decided, left_out, not_checked]
        .map(|section| texts(section).into_iter().map(str::to_owned).collect());
    Some((told.others, texts))
}

#[test]
fn an_answer_stands_apart_from_its_report_and_loses_nothing() {
    let answer = "The total follows.\n\n```\nlet a = 1;\n```\n\nDid:\n- Wrote `a.rs`\n\nDecided:\n- None\n\nLeft out:\n- None\n\nNot checked:\n- The page\n\nTell me if you want more.\n";
    let (others, texts) = apart(answer).expect("it has a report");
    assert_eq!(
        others,
        "The total follows.\n\n```\nlet a = 1;\n```\n\nTell me if you want more."
    );
    assert_eq!(texts[0], ["Wrote `a.rs`"]);
    assert_eq!(texts[3], ["The page"]);
    for none in [
        "No report here.",
        "Did:\n- one heading is none",
        "Did:\n- a\n\n```\na block under a heading\n```\nNot checked:\n- b",
    ] {
        assert!(with_report(none).is_none(), "{none}");
    }
}

#[test]
fn a_secret_is_masked_on_both_sides_of_the_report() {
    let answer = "TOKEN=abc123\n\nDid:\n- a\n\nNot checked:\n- TOKEN=abc123 works";
    let told = with_report(answer).expect("it has a report");
    assert!(!told.others.contains("abc123"), "{}", told.others);
    assert!(!format!("{:?}", told.report).contains("abc123"));
}

#[test]
fn a_secret_whose_name_stands_in_the_report_is_masked_behind_it() {
    let answer =
        "It works.\n\nDid:\n- a\n\nNot checked:\n- Sign in with the new password:\n\nhunter2x";
    let told = with_report(answer).expect("it has a report");
    assert!(told.others.contains("It works."), "{}", told.others);
    assert!(!told.others.contains("hunter2x"), "{}", told.others);
}
