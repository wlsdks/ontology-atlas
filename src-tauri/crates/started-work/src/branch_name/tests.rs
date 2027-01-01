#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "Git itself judges the names"
)]

use std::process::Command;

use proptest::prelude::*;
use test_git_settings as _;

use super::*;

#[test]
fn a_name_reads_as_the_sentence_or_its_first_noun_phrase() {
    for (message, name) in [
        (
            "작업 현황을 떠나면 에이전트가 켠 서버까지 말없이 끝나.",
            "작업-현황",
        ),
        (
            "서재 화면 테스트가 이름대로 확인하는지 봐 줘.",
            "서재-화면-테스트",
        ),
        (
            "답하지 못한 질문을 폴더에 기록하고, 다음에 읽을 것을 알려 줘.",
            "답하지-못한-질문",
        ),
        ("고양이 사진을 지워", "고양이-사진을-지워"),
        ("/ontology-sync 결제", "ontology-sync-payment"),
        (
            "Fix the flaky login test on Windows please",
            "Fix-the-flaky-login",
        ),
        ("サーバーが黙って終わる", "サーバーが黙って終わる"),
        ("Fix README.md, then stop.", "Fix-README.md-then-stop"),
        ("안녕하세요! 지금 결제 화면 고쳐 줘", "fix-payment-screen"),
        ("네 번째 단계", "네-번째-단계"),
        ("네, 결제 화면 고쳐 줘", "fix-payment-screen"),
        ("[Image #1] 이 화면처럼", "이-화면처럼"),
        ("--help", "help"),
        ("...\n둘째 줄", "둘째-줄"),
        ("rename a.lock", "rename-a-lock"),
        ("don\u{200b}key", "donkey"),
        ("", "work-1"),
        ("안녕", "work-1"),
        ("🙂", "work-1"),
        ("HEAD", "work-1"),
        ("da39a3ee5e6b4b0d3255bfef95601890afd80709", "work-1"),
    ] {
        assert_eq!(proposed(message), name, "{message:?}");
    }
    assert_eq!(proposed(&"a".repeat(5_000)), "work-1");
    assert_eq!(proposed(&"가".repeat(100_000)), "work-1");
    let cut_at_the_limit = format!("{}abcdefgh", "! ".repeat(READ_CHARACTERS / 2 - 2));
    assert_eq!(proposed(&cut_at_the_limit), "work-1", "half a word is none");
    assert_eq!(
        proposed(&format!("fix it. {}", "x ".repeat(50_000))),
        "fix-it"
    );
}

#[test]
fn a_korean_sentence_of_everyday_words_gets_a_short_english_name() {
    for (message, name) in [
        ("결제 화면 고쳐 줘", "fix-payment-screen"),
        ("로그인 버튼 색상을 바꿔줘", "change-login-button"),
        ("장바구니 합계가 틀려. 고쳐 줘", "cart-total"),
        ("README에 설치 방법 추가해줘", "add-README-install-guide"),
        ("다크모드를 추가해 주세요", "add-dark-mode"),
        ("로그인버튼을 지워", "remove-login-button"),
        ("테스트 정리", "clean-up-test"),
        // A word it does not know ends the name, and what was to be done with it goes too.
        ("화면 고양이를 지워", "화면-고양이를-지워"),
        ("로그인 버튼이 안 눌려", "login-button"),
        ("결제 테스트는 삭제하지 마", "payment-test"),
        ("고양이 사진을 지워", "고양이-사진을-지워"),
        ("표시가 이상해", "표시가-이상해"),
        // Nothing of it was turned into English.
        ("A를 .lock", "A를-lock"),
        ("README를 고쳐줘", "fix-README"),
    ] {
        assert_eq!(proposed(message), name, "{message:?}");
    }
}

#[test]
fn what_is_shown_of_a_message_keeps_the_slash_of_its_command() {
    for (message, shown) in [
        ("/ontology-sync 결제", "/ontology-sync 결제"),
        ("  /goal fix the login. Then stop", "/goal fix the login"),
        ("hello, /map", "/map"),
        ("- fix the login", "fix the login"),
    ] {
        assert_eq!(kept_words(message), shown, "{message:?}");
    }
}

#[test]
fn a_name_is_the_same_whichever_way_its_letters_were_composed() {
    let message = "서재 화면 테스트가 이름대로 확인하는지 봐 줘. café";
    let apart = confined_files::decomposed_name(message);
    assert_ne!(apart, message);
    assert_eq!(proposed(&apart), proposed(message));
    assert_eq!(
        typed(&confined_files::decomposed_name("기능/검색 창")).as_deref(),
        Some("기능/검색-창")
    );
}

#[test]
fn a_typed_name_is_kept_or_refused_and_never_replaced() {
    assert_eq!(typed(" feat/a b ").as_deref(), Some("feat/a-b"));
    for name in [
        "", " ", "-a", "a..b", "a.", "a/", "/a", "a//b", ".a", "a/.b", "a.lock", "a:b", "@",
        "a@{1}", "HEAD", "a\\b",
    ] {
        assert_eq!(typed(name), None, "{name:?}");
    }
    assert_eq!(typed(&"가".repeat(67)), None, "too long for a file's name");
}

#[test]
fn two_names_collide_where_one_disk_or_git_can_hold_only_one() {
    assert!(collide("Fix-Login", "fix-login"));
    assert!(collide("검색", &confined_files::decomposed_name("검색")));
    assert!(collide("feat", "feat/a"));
    assert!(collide("feat/a", "Feat"));
    assert!(!collide("feat", "feature"));
    assert_eq!(numbered("work-1", 3), "work-3");
    assert_eq!(numbered("결제", 2), "결제-2");
}

fn is_taken_by_git(name: &str) -> bool {
    let answer = Command::new("git")
        .args(["check-ref-format", "--branch", name])
        .output()
        .expect("git runs");
    answer.status.success()
}

/// Letters of several scripts among what Git refuses and what ends a sentence.
fn message() -> impl Strategy<Value = String> {
    let piece = prop_oneof![
        "[가-힣]{1,9}",
        "[a-zA-Z0-9]{1,30}",
        "[ぁ-んァ-ン一-龥]{1,6}",
        "[ \t.,!?~^:*\\[\\]\\\\@{}'\"`()$/_-]{1,4}",
        Just("를 ".to_string()),
        Just("에서 ".to_string()),
        Just(".lock".to_string()),
        Just("@{".to_string()),
        Just("e\u{301}".to_string()),
        Just("[Image #2]".to_string()),
        any::<String>(),
    ];
    prop::collection::vec(piece, 0..14).prop_map(|pieces| pieces.concat())
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 400, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn a_proposed_name_is_one_git_takes_and_of_whole_words(message in message()) {
        let name = proposed(&message);
        prop_assert!(!name.is_empty());
        prop_assert!(length(&name) <= LONGEST_WORD);
        prop_assert!(is_taken_by_git(&name), "{name:?}");
        prop_assert_eq!(&name, &proposed(&confined_files::decomposed_name(&message)));
        prop_assert_eq!(&name, &composed_name(&name));
        let is_english = first_said(&beginning_of(&message)).is_some_and(|(sentence, _)| in_english::in_english(sentence).is_some());
        if name != NOTHING_LEFT && !is_english {
            // Every word stands whole in the masked message, its particle aside.
            let said = words(&without_secrets(&without_pictures(&message)));
            let parts: Vec<&str> = said.iter().flat_map(|word| [Some(word.as_str()), without_particle(word)]).flatten().flat_map(|word| word.split('-')).collect();
            for word in name.split('-').filter(|word| !word.is_empty()) {
                let is_whole = parts.contains(&word);
                prop_assert!(is_whole, "{word:?} of {name:?} is in no word of {said:?}");
            }
        }
    }

    #[test]
    fn a_typed_name_that_is_kept_is_one_git_takes(text in message()) {
        if let Some(name) = typed(&text) {
            prop_assert!(is_taken_by_git(&name), "{name:?}");
            prop_assert!(is_taken_by_git(&numbered(&name, 2)), "{name:?}");
        }
    }
}

#[test]
fn a_picture_names_no_branch() {
    let file = "[Image 4]: @\"/var/folders/T/atlas-pictures-x/picture-4.png\"";
    let of = |words: &str| proposed(&format!("{words}\n\n{file}"));
    assert_eq!(of("fix the [Image 4] login"), "fix-the-login");
    assert_eq!(of("[Image 4]"), "work-1");
    assert_eq!(proposed("fix [Image of] it"), "fix-Image-of-it");
}
